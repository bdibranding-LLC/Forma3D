// Disposable, local desktop checks. Run after npm run build.
import assert from 'node:assert/strict'
import {hash} from 'node:crypto'
import {mkdtemp,mkdir,readFile,writeFile,rm,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {strFromU8,unzipSync} from 'fflate'
import {createApp} from '../server/app.mjs'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {sheetLayout} from '../src/expressionSheet.js'
import {portableBlob,portableContent} from '../src/portableProject.js'
import {environmentProject} from '../src/environmentModel.js'
import {encodeTile} from '../src/localTiles.js'
import {litSample} from '../src/materialPreview.js'

const browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const dist=process.env.FORMA_TEST_DIST
const uuid=()=>crypto.randomUUID()
const updateCases=['update','update-pending','update-tabs','update-settings','update-picker']

async function checkUpdate(kind,{page,app,origin,workspace,saved,stage}){
 const context=page.context(),settings=kind==='update-settings',tabs=kind==='update-tabs'
 const poll=Promise.withResolvers(),setup=Promise.withResolvers()
 let phase='idle',downloads=0,installs=0
 // All tabs use the same simulated download. No updater request reaches
 // the server, GitHub or setup, even if the restart guard regresses.
 await context.route(origin+'/api/updates**',async route=>{
  const path=new URL(route.request().url()).pathname
  if(path==='/api/updates')return route.fulfill({json:{newer:true,latest:'9.9.9',install:true}})
  if(path==='/api/updates/download'){downloads++;phase='downloading'}
  if(path==='/api/updates/state'&&settings&&phase==='downloading')await poll.promise
  if(path==='/api/updates/install'){
   installs++
   if((settings||tabs)&&installs===1){
    await setup.promise
    return route.fulfill({status:409,json:{error:'Test install refused'}})
   }
   phase='installing'
  }
  return route.fulfill({json:{capable:true,version:'9.9.9',phase,size:2097152,received:1048576}})
 })
 const button=name=>page.getByRole('button',{name,exact:true})
 const notice=page.locator(settings?'.updateCheck':'.updateNotice')
 const restart=notice.getByRole('button',{name:'Update and restart'})
 const closing=notice.getByText(/closing to install/)
 await page.goto(app.access.launchUrl())
 if(kind==='update-picker'){
  await page.getByRole('heading',{name:'Open a project'}).waitFor()
  await restart.click()
  await notice.getByText(/Downloading/).waitFor()
  phase='ready'
  await closing.waitFor()
  assert.deepEqual([downloads,installs],[1,1])
  console.log(kind,'started one install from a clean picker with one click.')
  return
 }
 const editor=tabs?await context.newPage():page
 if(tabs)await editor.goto(app.access.launchUrl())
 if(settings){
  const about=async()=>{await button('Settings').click();await button('About').click()}
  await about()
  await notice.getByRole('button',{name:'Check for updates'}).click()
  // The final poll is already in flight when the user closes Settings.
  const pending=page.waitForRequest(req=>phase==='downloading'&&req.url()===origin+'/api/updates/state')
  try{
   await restart.click()
   await pending
   await button('Close settings').click()
   await notice.waitFor({state:'detached'})
   phase='ready'
  }finally{poll.resolve()}
  await about()
  await notice.getByText(/downloaded and ready/).or(closing).waitFor()
  assert.equal(installs,0,'Closing Settings cancels this restart attempt')
  await button('Auto-save').click()
  await page.getByLabel('Save delay').selectOption('15000')
  await button('About').click()
  await notice.getByText(/Save or discard/).waitFor()
  assert.ok(await restart.isDisabled(),'A settings draft must also block restart')
  await button('Close settings').click()
  await about()
 }else{
  const notes=editor.getByLabel('Review notes')
  await notes.waitFor()
  await restart.click()
  await notice.getByText(/Downloading/).waitFor()
  const pending=kind==='update-pending'
  await editor.route(origin+'/api/workspace',async route=>{
   if(!pending)return route.fulfill({status:500,json:{error:'Test save failed'}})
   await poll.promise
   return route.continue()
  },{times:1})
  const note='Edited while downloading',retry=editor.getByRole('button',{name:'Retry save'})
  try{
   const saving=pending?editor.waitForRequest(origin+'/api/workspace'):retry.waitFor()
   await notes.fill(note)
   await saving
   phase='ready'
   await restart.or(closing).waitFor()
   assert.equal(installs,0,'An unconfirmed save in either tab must stop the restart')
   if(tabs)await notice.getByText(/another Forma3D window/).waitFor()
   else assert.ok(await restart.isDisabled())
   assert.equal(await readFile(workspace,'utf8'),saved)
  }finally{poll.resolve()}
  if(!pending)await retry.click()
  await editor.locator('.saveAnnouncement').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
  assert.equal(JSON.parse(await readFile(workspace,'utf8')).projects[0].notes[stage],note)
  assert.equal(installs,0,'Saving must not restart without a new click')
 }
 // During the final server check even Escape must not expose the editor.
 // A refusal must restore access in every window.
 if(settings||tabs){
  const dialogs=editor.locator('dialog[open]')
  try{
   const request=page.waitForRequest(origin+'/api/updates/install')
   await restart.click()
   await request
   await dialogs.getByText('Preparing the update…',{exact:true}).first().waitFor()
   await editor.keyboard.press('Escape')
   assert.equal(await dialogs.count(),settings?2:1)
  }finally{setup.resolve()}
  await notice.getByText('Test install refused').waitFor()
  await dialogs.nth(settings?1:0).waitFor({state:'detached'})
  assert.equal(await dialogs.count(),settings?1:0)
 }
 await restart.click()
 await closing.waitFor()
 if(tabs)await editor.locator('dialog[open]').getByText(/closing to install/).waitFor()
 assert.equal(installs,settings||tabs?2:1)
 assert.equal(downloads,1)
 console.log(kind,'blocked the first restart and reused the ready download on manual retry.')
}

// Compare material bindings, independent of how the exporter numbers images.
async function portraitMaps(assets,file){
 const data=await readFile(join(assets,file.key))
 const size=data.readUInt32LE(12),json=JSON.parse(data.toString('utf8',20,20+size))
 function png(ref){
  const image=json.images[json.textures[ref.index].source]
  const view=json.bufferViews[image.bufferView],start=28+size+(view.byteOffset||0)
  assert.equal(image.mimeType,'image/png')
  return hash('sha256',data.subarray(start,start+view.byteLength))
 }
 const face=json.materials.find(m=>m.name==='FaceSkin'),pbr=face.pbrMetallicRoughness
 const lips=json.materials.find(m=>m.extras?.formaLipSurface)
 if(file.walkCycle)assert.ok(json.animations?.length&&json.skins?.length)
 const paint=face.extras.formaPaint
 return {color:png(pbr.baseColorTexture),normal:png(face.normalTexture),roughness:png(pbr.metallicRoughnessTexture),
  lips:png(lips.pbrMetallicRoughness.baseColorTexture),layers:paint?.layers,base:paint&&png(paint.base)}
}

async function checkPortraitPaint(page,button,workspace,assets){
 async function click(action){
  await button(action).click()
  if(action==='Rig and walk'){
   const error=page.locator('.genJob [role=alert]')
   await error.or(page.getByRole('link',{name:'Download animated GLB'})).waitFor({timeout:120000})
   if(await error.count())assert.fail(await error.innerText())
  }
 }
 const save=async action=>{
  const [write]=await Promise.all([
   page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST',{timeout:180000}),click(action)
  ])
  assert.ok(write.ok())
  const db=JSON.parse(await readFile(workspace,'utf8'))
  const actor=db.projects.find(p=>p.id===db.current)
  return actor.files.find(f=>f.key===actor.active)
 }
 const original=await save('Add to character')
 assert.equal(original.bodySettings.detail,'portrait')
 const before=await portraitMaps(assets,original)
 await button('Paint in 3D').click()
 const studio=page.locator('dialog.paintStudio')
 await studio.getByLabel('Paint material').selectOption({label:'FaceSkin'})
 await studio.getByLabel('Layer name',{exact:true}).fill('Cheek')
 const canvas=studio.getByLabel('Paint surface'),box=await canvas.boundingBox()
 // The default, front-facing Portrait's cheek in the full-body paint view.
 await canvas.click({position:{x:box.width*.513,y:box.height*.17}})
 await studio.getByText('Cheek · 1',{exact:true}).waitFor()
 const copy=await save('Save painted copy')
 assert.equal(copy.originalKey,original.key)
 const painted=await portraitMaps(assets,copy)
 assert.notEqual(painted.color,before.color)
 assert.equal(painted.base,before.color)
 assert.equal(painted.layers[0].strokes[0].tool,'brush')
 assert.equal(painted.normal,before.normal)
 assert.equal(painted.roughness,before.roughness)
 assert.equal(painted.lips,before.lips)
 await page.reload()
 await button('Rig and walk').waitFor()
 const skeleton=page.getByLabel('Skeleton',{exact:true})
 if(await skeleton.count())await skeleton.selectOption('local')
 const walk=await save('Rig and walk')
 assert.ok(walk.walkCycle)
 assert.notEqual(walk.key,copy.key)
 assert.deepEqual(await portraitMaps(assets,walk),painted)
 await page.getByRole('button',{name:/Body & outfit/}).click()
 await button('Paint in 3D').click()
 await studio.getByLabel('Paint material').selectOption({label:'FaceSkin'})
 await studio.getByText('Cheek · 1',{exact:true}).waitFor()
 await studio.getByRole('button',{name:'Undo stroke'}).click()
 await studio.getByText('Cheek · 0',{exact:true}).waitFor()
 console.log('Reopened a painted Portrait and verified the walking GLB retained face paint, layers and embedded maps.')
}

async function check(kind){
 const base=await mkdtemp(join(tmpdir(),'forma-editing-test-'))
 let app,page,context
 try{
  const assets=join(base,'assets'),workspace=join(base,'workspace.json')
  await mkdir(assets)
  await writeFile(join(base,'settings.json'),JSON.stringify({revision:uuid(),preferences:{
   localOnly:true,libraryPath:base,updateCheck:updateCases.includes(kind),
   startup:['startup','materials','picker','scans','update-picker'].includes(kind)?'choose':'last'
  }}))
  const person=character('Studio'),prop=objectProject('Workshop'),scene=sceneProject('Test row')
  person.stage=3
  for(const name of ['Lamp.obj','Chair.obj','Hidden lamp.obj']){
   const key=uuid()+'.obj'
   await writeFile(join(assets,key),'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
   prop.files.push({key,name,type:'obj',stage:4,kind:'Prop',enabled:!name.startsWith('Hidden'),
    size:name.startsWith('Hidden')?128:135*1024**2,position:[0,0,0],rotation:[0,0,0],scale:1})
  }
  let sample
  if(kind==='paint'||kind==='bodypaint'){
   const {Mesh,MeshStandardMaterial,BoxGeometry}=await import('three')
   const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
   globalThis.FileReader??=class{async readAsArrayBuffer(b){this.result=await b.arrayBuffer();this.onloadend()}}
   const geo=new BoxGeometry()
   if(kind==='bodypaint')geo.deleteAttribute('uv')
   const mesh=new Mesh(geo,new MeshStandardMaterial({name:'Sample',color:0x336699}))
   const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true}),key=uuid()+'.glb'
   await writeFile(join(assets,key),new Uint8Array(bytes))
   const file={...prop.files[0],key,name:'Paint.glb',type:'glb',size:bytes.byteLength}
   if(kind==='paint')prop.files=[file]
   else{person.files=[{...file,kind:'Body',stage:3}];person.active=key}
  }
  if(kind==='inspection'||kind==='portable'){
   sample=await readFile(new URL('../examples/Scout.glb',import.meta.url))
   const key=uuid()+'.glb'
   await writeFile(join(assets,key),sample)
   prop.files=[{...prop.files[0],key,name:'Scout.glb',type:'glb',size:sample.length}]
  }
  prop.active=prop.files[0].key
  for(let i=0;i<4;i++)Object.assign(scene,addInstance(scene,prop,[i,0,0],prop.active))
  const p=['environment','forest'].includes(kind)?environmentProject('Meadow','terrain'):kind==='plan'?environmentProject('Workshop room','room'):['film','scene','ai'].includes(kind)?scene:
   ['inspection','portable','size','paint','rock'].includes(kind)?prop:person
  const saved=JSON.stringify({version:1,revision:uuid(),current:p.id,
   projects:p.mode==='environment'?[p]:p===scene?[prop,scene]:[person,prop]})
  if(kind==='recovery'){
   const revisions=join(base,'revisions')
   await mkdir(revisions)
   await writeFile(join(revisions,Date.now()+'-'+uuid()+'.json'),saved)
   await writeFile(join(revisions,(Date.now()+1)+'-'+uuid()+'.json'),'{')
  }
  await writeFile(workspace,kind==='recovery'?'{':saved)
  app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+app.address().port
  context=await browser.newContext({viewport:{width:1430,height:960}})
  context.setDefaultTimeout(20000)
  page=await context.newPage()
  const errors=[],requests=[],workspaceMethods=[]
  page.on('request',req=>{
   const path=new URL(req.url()).pathname
   requests.push(path)
   if(path==='/api/workspace')workspaceMethods.push(req.method())
  })
  context.on('weberror',event=>errors.push(event.error().message))
  page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text())})
  // Let the test server stream large model responses and imports directly.
  // Base64 transfer through a Playwright route can exceed the CDP frame limit.
  const intercept=kind==='scans'||kind==='complexion'?new RegExp('^'+origin.replaceAll('.','\\.')+'/(?:[?].*|assets/[^/]+\\.(?:js|css|woff2|jpg))?$'):'**/*'
  // The two-person package can exceed the browser protocol's string
  // limit if request interception serializes the entire multipart upload.
  if(kind!=='scans'||dist)await context.route(intercept,route=>{
   const url=new URL(route.request().url())
   if(url.origin!==origin&&url.protocol!=='blob:')return route.abort()
   if(dist&&(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname)))
    return route.fulfill({path:join(dist,url.pathname==='/'?'index.html':url.pathname.slice(1))})
   return route.continue()
  })
  const button=name=>page.getByRole('button',{name,exact:true})
  if(updateCases.includes(kind)){
   await checkUpdate(kind,{page,app,origin,workspace,saved,stage:person.stage})
   assert.deepEqual(errors,[])
   return
  }
  await page.goto(app.access.launchUrl())
  if(['startup','materials','picker','scans'].includes(kind)){
   await page.getByRole('heading',{name:'Open a project'}).waitFor()
   assert.ok(requests.includes('/api/workspace/summary'))
   assert.ok(!requests.includes('/api/workspace'),'The picker should not download full projects')
  }
  if(kind==='startup'){
   const open=page.getByRole('button',{name:/Workshop/})
   await open.waitFor()
   const scripts=requests.filter(path=>path.endsWith('.js'))
   assert.equal(scripts.filter(path=>/\/(Scene|EyeFit)-/.test(path)).length,0)
   assert.ok(!requests.some(path=>path.startsWith('/api/assets/')))
   const size=await page.evaluate(()=>performance.getEntriesByType('resource')
    .filter(e=>e.name.endsWith('.js')).reduce((sum,e)=>sum+e.decodedBodySize,0))
   await open.click()
   const model=page.locator('canvas[aria-label^="3D model."]')
   await model.waitFor()
   assert.equal(workspaceMethods.filter(method=>method==='GET').length,1)
   assert.ok(requests.some(path=>path.includes('/Scene-')))
   console.log('Picker loaded',size,'bytes of JS. The 3D scene loaded only after opening a model.')
   await page.waitForLoadState('networkidle')
   const buffer=await model.evaluate(canvas=>({width:canvas.width,view:canvas.clientWidth}))
   assert.ok(Math.abs(buffer.width/buffer.view-1.65)<.02)
   const box=await model.boundingBox()
   const x=box.x+.5*box.width,y=box.y+.5*box.height
   await page.mouse.move(x,y)
   await page.mouse.down()
   await page.mouse.move(x+50,y+5,{steps:5})
   await page.waitForFunction(width=>document.querySelector('canvas[aria-label^="3D model."]').width===width,buffer.view)
   await page.mouse.up()
   await page.waitForFunction(width=>document.querySelector('canvas[aria-label^="3D model."]').width===width,buffer.width)
   console.log('Orbit reduced the model drawing buffer and restored its original pixel width.')
   const workers=[]
   page.on('worker',worker=>workers.push(new URL(worker.url()).pathname))
   await button('Export').click()
   await page.locator('dialog select:has(option[value=zip])').selectOption('zip')
   const blocked=Promise.withResolvers(),release=Promise.withResolvers()
   await page.route('**/api/assets/**',async route=>{
    blocked.resolve()
    await release.promise
    await route.abort()
   },{times:1})
   try{
    await button('Download ZIP').click()
    await Promise.race([blocked.promise,page.locator('dialog [role=alert]').waitFor().then(()=>{throw Error('Worker failed')})])
    await button('Cancel').click()
    assert.ok(await button('Download ZIP').isEnabled())
   }finally{release.resolve()}
   const [download]=await Promise.all([page.waitForEvent('download'),button('Download ZIP').click()])
   const zip=unzipSync(await readFile(await download.path()))
   assert.equal(JSON.parse(strFromU8(zip['project.json'])).name,prop.name)
   for(const f of prop.files)assert.deepEqual(Buffer.from(zip['assets/'+f.key]),await readFile(join(assets,f.key)))
   assert.ok(workers.some(path=>path.includes('workflowWorker')))
   assert.equal(workers.length,2)
   console.log('Cancelled and restarted a worker ZIP, then verified every asset, including hidden parts.')
  }else if(kind==='picker'){
   const search=page.getByRole('searchbox')
   await search.fill('Workshop')
   assert.ok(!requests.includes('/api/workspace'))
   const changed=JSON.parse(saved)
   changed.revision=uuid()
   changed.projects[1].name='Workshop updated'
   const later=JSON.stringify(changed)
   await writeFile(workspace,later)
   await page.getByRole('button',{name:/Workshop/}).click()
   await page.getByText(/Projects changed/).waitFor()
   await page.getByRole('button',{name:/Workshop updated/}).waitFor()
   assert.equal(await readFile(workspace,'utf8'),later)
   await button('Open .forma3d').click()
   await page.getByRole('dialog').waitFor()
   assert.equal(await readFile(workspace,'utf8'),later)
   console.log('Summary search avoided project reads. A newer save refreshed the picker without overwriting the workspace.')
  }else if(kind==='paint'||kind==='bodypaint'){
   await button('Paint in 3D').click()
   const canvas=page.getByLabel('Paint surface',{exact:true})
   await button('Add layer').click()
   await page.getByLabel('Layer name',{exact:true}).fill('Emblem')
   await canvas.click()
   await page.getByText('Emblem · 1',{exact:true}).waitFor()
   await button('Undo stroke').click()
   await button('Airbrush').click()
   await canvas.click()
   await page.locator('dialog.paintStudio input[type=file]').setInputFiles(new URL('../examples/Scout.png',import.meta.url).pathname.replace(/^\/(?=[a-z]:)/i,''))
   await button('Stamp decal').waitFor()
   await canvas.click()
   await page.getByText('Emblem · 2',{exact:true}).waitFor()
   const saved=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
   await button('Save painted copy').click()
   await canvas.waitFor({state:'hidden'})
   assert.ok((await saved).ok())
   const edited=JSON.parse(await readFile(workspace,'utf8')).projects.find(c=>c.id===p.id)
   const key=edited.files.find(f=>f.enabled).key
   assert.notEqual(key,p.files[0].key)
   const bytes=await readFile(join(assets,key))
   const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)).toString())
   assert.ok(gltf.meshes[0].primitives[0].attributes.TEXCOORD_0!=null)
   assert.equal(gltf.images.at(-1).mimeType,'image/png')
   assert.equal(gltf.materials[0].extras.formaPaint.layers[1].strokes[0].tool,'airbrush')
   assert.equal(gltf.materials[0].extras.formaPaint.layers[1].strokes[1].tool,'decal')
   await page.reload()
   await button('Paint in 3D').click()
   await page.getByText('Emblem · 2',{exact:true}).waitFor()
   console.log('Painted, undid and reopened a two-layer '+kind+' GLB with a baked PNG and retained original.')
  }else if(kind==='plan'){
   await page.getByText('Draw floor plan',{exact:true}).click()
   const editor=page.getByRole('application',{name:'Floor plan'})
   const save=()=>page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
   await Promise.all([save(),button('Enclose room').click()])
   await editor.scrollIntoViewIfNeeded()
   const box=await editor.boundingBox()
   await page.locator('.brushTools button').filter({hasText:'Door'}).click()
   const saved=save()
   await page.mouse.move(box.x+box.width*.5,box.y+box.height*.01)
   await page.mouse.down()
   await page.mouse.move(box.x+box.width*.5,box.y+box.height*.99,{steps:8})
   await page.mouse.up()
   await saved
   const walls=JSON.parse(await readFile(workspace,'utf8')).projects[0].environment.walls
   assert.equal(walls.length,5)
   assert.deepEqual(walls.at(-1),[6,0,6,12,1])
   console.log('Saved a drawn interior wall with a door and four connected perimeter walls.')
  }else if(kind==='forest'){
   const canvas=page.locator('canvas[aria-label^="3D scene."]')
   await canvas.waitFor()
   await Promise.all([page.waitForResponse(r=>r.url().includes('/forest_floor_rough_')),page.getByLabel('Film set detail').check()])
   const [d]=await Promise.all([page.waitForEvent('download'),button('Download GLB').click()])
   const bytes=await readFile(await d.path())
   const gltf=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
   assert.equal(gltf.images.length,4)
   assert.ok(gltf.nodes.some(n=>n.name==='Fern leaves'))
   assert.ok(JSON.parse(await readFile(workspace,'utf8')).projects[0].environment.filmSet)
   if(process.env.FORMA_TEST_OUTPUT)await canvas.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'forest.png')})
   console.log('Forest details, full 2K PBR texture maps and GLB verified.',bytes.length)
  }else if(kind==='rock'){
   await page.getByText('Scanned objects',{exact:true}).click()
   await button('Add Rock 07').click()
   await page.getByText('Rock-07.glb',{exact:true}).first().waitFor()
   console.log('Bundled rock imported.')
  }else if(kind==='environment'){
   const canvas=page.locator('canvas[aria-label^="3D scene."]')
   await canvas.waitFor()
   const field=page.getByLabel('Foliage',{exact:true})
   const original=await field.inputValue()
   const savedEdit=()=>page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
   await Promise.all([savedEdit(),field.fill('#ee1188')])
   assert.equal(JSON.parse(await readFile(workspace,'utf8')).projects[0].environment.treeColor.toLowerCase(),'#ee1188')
   await Promise.all([savedEdit(),button('Undo').click()])
   assert.equal(await field.inputValue(),original)
   console.log('Foliage color editing, save and undo preserved the terrain recipe.')
   await page.getByText('Sculpt terrain',{exact:true}).click()
   const map=page.getByRole('application',{name:'Terrain brush'})
   await Promise.all([savedEdit(),map.click()])
   await page.locator('.brushTools button').filter({hasText:/^Trees$/}).click()
   await Promise.all([savedEdit(),map.click()])
   const land=JSON.parse(await readFile(workspace,'utf8')).projects[0].environment
   assert.equal(land.grove.length,1)
   assert.ok(land.heights.some(v=>v>0))
   console.log('Saved terrain elevation and painted tree placement.')
  }else if(kind==='materials'){
   const workers=[]
   page.on('worker',worker=>workers.push(new URL(worker.url()).pathname))
   await button('Settings').click()
   await button('Game Development').click()
   await page.locator('summary').filter({hasText:'Local PBR materials'}).click()
   const upload=page.locator('input[type=file][accept=".tile"]')
   const wood={kind:'wood',name:'Oak',size:2,scale:.25,
    color:Uint8Array.of(146,102,71,150,104,81,128,96,67,160,113,94),
    normal:Uint8Array.of(128,128,255,124,128,255,128,132,255,128,128,255)}
   const next={...wood,name:'Cherry',scale:.5,color:new Uint8Array(12).fill(119)}
   const load=tile=>upload.setInputFiles({name:tile.name+'.tile',mimeType:'application/octet-stream',buffer:Buffer.from(encodeTile(tile))})
   await load(wood)
   await button('Remove Oak').waitFor()
   await load(next)
   const ready=page.locator('.swatchPair[aria-busy=false][data-error=false]')
   await ready.waitFor()
   assert.ok(workers.some(path=>path.includes('materialSampleWorker')))
   const side=page.getByRole('combobox',{name:/Side light/})
   await side.selectOption('below')
   await page.getByRole('combobox',{name:/Sample width/}).selectOption('1')
   await ready.waitFor()
   const colorSamples=await ready.locator('canvas').evaluateAll(nodes=>nodes.map(c=>{
    const ctx=c.getContext('2d')
    return [[0,0],[151,104],[285,197]].map(([x,y])=>Array.from(ctx.getImageData(x,y,1,1).data))
   }))
   for(const [index,tile] of [wood,next].entries()){
    const pixels=litSample(tile,288,216,1,true)
    for(const [i,[x,y]] of [[0,0],[151,104],[285,197]].entries()){
     const k=4*(y*288+x)
     assert.deepEqual(colorSamples[index][i],Array.from(pixels.slice(k,k+4)))
    }
   }
   await button('Keep current').click()
   await button('Remove Oak').waitFor()
   await page.locator('summary').filter({hasText:'Scanned surfaces'}).click()
   await button('Use Aged leather').click()
   await button('Remove Aged leather').waitFor()
   assert.ok((await readFile(join(base,'materials','leather.tile'))).length>32*1024**2)
   await button('Close settings').click()
   assert.ok(!requests.includes('/api/workspace'))
   console.log('The material worker matched both lit samples after light and scale changes. Cancel preserved the original tile.')
  }else if(kind==='scans'&&process.env.FORMA_TEST_DUET){
   page.setDefaultTimeout(120000)
   await button('Open .forma3d').click()
   const walkTogether=process.env.FORMA_TEST_DUET==='walk'
   const exchange=process.env.FORMA_TEST_DUET==='conversation'
   if(process.env.FORMA_TEST_DUET==='picker'||walkTogether||exchange){
    await button('Scanned people').click()
    await button('Juniper and Slate together').click()
    await page.locator('.scanPair[aria-pressed="true"]').waitFor()
    assert.equal(await page.locator('.portable .scanInputs').count(),0)
    assert.equal(await button('Meet on trail').getAttribute('aria-pressed'),'true')
    if(walkTogether)await button('Walk together').click()
    if(exchange)await page.getByLabel('Take turns speaking (silent)').check()
    assert.equal(await button('Walk together').getAttribute('aria-pressed'),String(walkTogether))
    if(process.env.FORMA_TEST_OUTPUT)await page.locator('dialog[open]').screenshot({path:join(process.env.FORMA_TEST_OUTPUT,walkTogether?'pair-walk-picker.png':'pair-picker.png')})
   }else await page.getByLabel('Portable project',{exact:true}).setInputFiles(process.env.FORMA_TEST_DUET)
   await button('Import as new copy').click()
   await page.locator('.portable').waitFor({state:'hidden'})
   const db=JSON.parse(await readFile(workspace,'utf8'))
   assert.deepEqual(db.projects.slice(0,2),JSON.parse(saved).projects)
   const scene=db.projects.find(p=>p.id===db.current)
   assert.equal(scene.mode,'scene')
   const cast=['Juniper','Slate'].map(name=>scene.instances.find(i=>i.name===name))
   assert.equal(cast[0].performance.behavior.targetId,cast[1].id)
   assert.equal(cast[1].performance.behavior.targetId,cast[0].id)
   assert.notEqual(cast[0].project.files[0].key,cast[1].project.files[0].key)
   assert(cast.every(i=>i.project.files[0].scanMotion?.blink&&i.project.files[0].scanMotion?.breathe))
   if(exchange)assert(cast.every(i=>i.project.files[0].scanMotion.mouth==='conversation'))
   if(walkTogether){
    assert(cast.every(i=>i.performance.drive?.length===241))
    await button('Clear movement').waitFor()
    assert.equal(await page.locator('.scanRecorded').textContent(),'Recorded movement')
    await page.getByLabel('Body motion after clearing').waitFor()
    await page.getByRole('link',{name:'Download character loop (.glb)'}).waitFor()
   }
   await page.locator('.sceneMount.framedCamera').waitFor()
   await page.locator('.sceneLoading').waitFor({state:'hidden'})
   const camera=page.getByLabel('Model view',{exact:true})
   assert.equal(await camera.inputValue(),'Director')
   const time=page.getByLabel('Scene time',{exact:true})
   assert.equal(await time.getAttribute('max'),'8')
   async function frame(t,name){
    await time.fill(String(t))
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    assert.equal(await page.locator('.problem').count(),0)
    if(process.env.FORMA_TEST_OUTPUT)await page.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'pair-'+name+'.png')})
   }
   await frame(.5,'start')
   await frame(2.875,'reply')
   await frame(4.5,'stance')
   await frame(6.25,'turn')
   await camera.selectOption('Face close-up')
   for(const [name,t] of [['Slate',1.46],['Juniper',.92]]){
    await page.locator('.instanceRow').getByRole('button',{name,exact:true}).click()
    await page.locator('.scanEditor a[download="'+name+'-idle.glb"]').waitFor()
    assert.equal(await camera.inputValue(),'Face close-up')
    await frame(t,name)
    if(exchange){
     await button('Dialogue to animation').click()
     const dialog=page.getByRole('dialog',{name:'Dialogue to animation'})
     await dialog.getByRole('button',{name:'Choose dialogue audio'}).waitFor()
     assert.equal(await dialog.getByRole('alert').count(),0)
     await dialog.getByRole('button',{name:'Full body'}).waitFor()
     if(process.env.FORMA_TEST_OUTPUT)await dialog.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'voice-'+name+'.png')})
     await dialog.getByRole('button',{name:'Close dialog'}).click()
     await dialog.waitFor({state:'hidden'})
    }
   }
   if(walkTogether){
    const panel=page.locator('.scanEditor')
    await panel.getByLabel('Expression').selectOption('smile')
    await panel.getByLabel('Blinking').uncheck()
    const hand=panel.locator('.slateArms')
    await hand.locator('summary').first().click()
    await hand.getByLabel('Gesture').selectOption('point')
    await hand.getByLabel('Gesture').selectOption('custom')
    await hand.getByRole('combobox',{name:'Control',exact:true}).selectOption('hand')
    await hand.getByLabel('Right · Wrist tilt').fill('12')
    await hand.getByLabel('Right · Thumb').fill('27')
    await Promise.all([
     page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'&&r.ok()),
     button('Apply performance').click()
    ])
    const fresh=JSON.parse(await readFile(workspace,'utf8'))
    const reopened=fresh.projects.find(p=>p.id===scene.id)
    const june=reopened.instances.find(i=>i.id===cast[0].id)
    assert.deepEqual(june.performance,cast[0].performance)
    const {hands,...motion}=june.project.files[0].scanMotion
    assert.deepEqual(motion,{body:'idle',expression:'smile',blink:false,breathe:true,mouth:'natural'})
    assert.equal(june.project.files[0].fingerRig,true)
    assert.equal(hands.Right.part,'hand')
    assert.equal(hands.Right.tilt,12)
    assert.equal(hands.Right.thumb,27)
    assert.equal(hands.Left,undefined)
    assert.deepEqual(reopened.instances.find(i=>i.id===cast[1].id),cast[1])
    assert.deepEqual(reopened.cameraViews,scene.cameraViews)
    assert.deepEqual(reopened.director,scene.director)
    assert.equal(fresh.projects.find(p=>p.id===june.sourceId).files[0].key,cast[0].project.files[0].key)
    await page.reload()
    await page.getByRole('heading',{name:'Open a project'}).waitFor()
    await page.getByRole('button',{name:/Juniper and Slate on the trail/}).click()
    await button('Clear movement').waitFor()
    await page.locator('.sceneLoading').waitFor({state:'hidden'})
    assert.equal(await panel.getByLabel('Expression').inputValue(),'smile')
    assert.equal(await panel.getByLabel('Blinking').isChecked(),false)
    await hand.locator('summary').first().click()
    assert.equal(await hand.getByLabel('Right · Thumb').inputValue(),'27')
    assert.equal(await hand.getByLabel('Right · Wrist tilt').inputValue(),'12')
    await camera.selectOption('Director')
    await frame(7.65,'reopened')
    await page.locator('.instanceRow').getByRole('button',{name:'Slate',exact:true}).click()
    assert.equal(await panel.getByLabel('Expression').inputValue(),'natural')
    assert.equal(await panel.getByLabel('Blinking').isChecked(),true)
    await button('Clear movement').waitFor()
    await button('Clear movement').click()
    await panel.getByRole('combobox',{name:'Body motion',exact:true}).waitFor()
    assert.equal(await panel.locator('.scanRecorded').count(),0)
    assert.equal(await panel.getByLabel('Expression').inputValue(),'natural')
    console.log('Reopened a facial edit with both recordings, original actor and camera track intact.')
   }
   console.log('Verified shared scene import, actor links, '+(walkTogether?'two recorded walks':'four angles')+' and switching face tracking between the two rigs.')
  }else if(kind==='scans'){
   page.setDefaultTimeout(90000)
   const select=button('Import as new copy')
   const models=()=>requests.filter(path=>/\/HSR[\w-]+\.glb$/.test(path))
   const openScans=async()=>{
    await button('Open .forma3d').click()
    await button('Scanned people').click()
    await page.getByRole('dialog',{name:'Open .forma3d'}).getByRole('button',{name:'Juniper',exact:true}).waitFor()
    assert.ok(await select.isDisabled())
   }
   assert.ok(!requests.some(path=>/\/(ScannedPeople|Juniper|Slate)-/.test(path)))
   await openScans()
   await page.waitForFunction(()=>document.querySelectorAll('.scanPortraits img').length===2&&
    Array.from(document.querySelectorAll('.scanPortraits img')).every(image=>image.naturalWidth>0))
   await button('Slate').click()
   await button('Character only').click()
   await button('Project file').click()
   assert.ok(await select.isDisabled())
   await button('Scanned people').click()
   await button('Juniper').click()
   await button('Juniper and Slate together').click()
   await page.locator('.scanPair[aria-pressed="true"]').waitFor()
   await button('Juniper').click()
   assert.equal(await button('Portrait scene').getAttribute('aria-pressed'),'true')
   assert.deepEqual(models(),[])
   assert.equal(await readFile(workspace,'utf8'),saved)
   if(process.env.FORMA_TEST_OUTPUT)await page.locator('dialog[open]').screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'scans.png')})
   async function importSelected(){
    await select.click()
    await page.locator('.portable').waitFor({state:'hidden'})
    const db=JSON.parse(await readFile(workspace,'utf8'))
    assert.deepEqual(db.projects.slice(0,2),JSON.parse(saved).projects)
    return db.projects.find(project=>project.id===db.current)
   }
   const portrait=await importSelected()
   assert.equal(portrait.mode,'scene')
   assert.ok(portrait.instances.some(item=>item.project.name==='Juniper'))
   const person=portrait.instances.find(item=>item.project.name==='Juniper')
   const original=person.project.files[0]
   assert.ok(original.walkCycle)
   assert.equal(original.fingerRig,true)
   assert.deepEqual(original.scanMotion,{body:'idle',expression:'natural',blink:true,breathe:true,mouth:'natural'})
   assert.equal(portrait.active,person.id)
   assert.ok(portrait.cameraViews.length>=2&&portrait.director.shots.length>=2)
   assert.equal(models().length,1)
   assert.match(models()[0],/HSR0015-Body-023/)
   await page.locator('canvas[aria-label^="3D scene."]').waitFor()
   await page.locator('.sceneLoading').waitFor({state:'hidden'})
   assert.equal(await page.locator('.problem').count(),0)
   const camera=page.getByLabel('Model view',{exact:true})
   assert.equal(await camera.inputValue(),'Director')
   await page.locator('.sceneMount.framedCamera').waitFor()
   if(process.env.FORMA_TEST_OUTPUT)await page.locator('.sceneMount canvas').screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'scan-preview.png')})
   const sceneTime=page.getByLabel('Scene time',{exact:true})
   const frame=async (el,time,title)=>{
    assert.equal(await el.getAttribute('max'),'8')
    await el.fill(String(time))
    await page.waitForFunction(([label,t])=>Number(document.querySelector('input[aria-label="'+label+'"]').value)===t,
     [await el.getAttribute('aria-label'),time])
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    if(process.env.FORMA_TEST_OUTPUT)await page.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,title+'.png')})
   }
   await frame(sceneTime,.917,'scan-blink')
   await frame(sceneTime,4.38,'scan-stance')
   const editor=page.locator('.scanEditor')
   const savedProject=()=>page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'&&r.ok())
   await editor.getByLabel('Mouth motion').selectOption('laugh')
   await frame(sceneTime,1.79,'juniper-mouth-draft')
   await editor.getByRole('button',{name:'Discard changes'}).click()
   assert.equal(await editor.getByLabel('Mouth motion').inputValue(),'natural')
   const june=editor.locator('.slateArms')
   await june.locator('summary').first().click()
   await june.getByLabel('Gesture').selectOption('point')
   await june.getByRole('button',{name:/Left/}).click()
   await june.getByLabel('Gesture').selectOption('custom')
   await june.getByRole('combobox',{name:'Control',exact:true}).selectOption('fingers')
   await june.getByLabel('Left · Thumb').fill('62')
   await june.locator('.slateKeys summary').click()
   await june.getByRole('button',{name:'Add at playhead'}).click()
   await june.getByLabel('Left · Little').fill('82')
   await frame(sceneTime,1.783,'juniper-hands-draft')
   await editor.getByLabel('Body motion').selectOption('walk')
   await editor.getByLabel('Expression').selectOption('attentive')
   await editor.getByLabel('Breathing').uncheck()
   await Promise.all([savedProject(),editor.getByRole('button',{name:'Apply performance'}).click()])
   await editor.locator('a[download="Juniper-walk.glb"]').waitFor()
   await page.locator('.sceneLoading').waitFor({state:'hidden'})
   await frame(sceneTime,4.625,'scan-walk')
   const edited=JSON.parse(await readFile(workspace,'utf8'))
   const changed=edited.projects.find(p=>p.id===portrait.id).instances.find(i=>i.id===person.id)
   assert.notEqual(changed.project.files[0].key,original.key)
   assert.equal(edited.projects.find(p=>p.id===person.sourceId).files[0].key,original.key)
   const {hands:juniperHands,...juniperState}=changed.project.files[0].scanMotion
   assert.deepEqual(juniperState,{body:'walk',expression:'attentive',blink:true,breathe:false,mouth:'natural'})
   assert.equal(juniperHands.Right.gesture,'point')
   assert.equal(juniperHands.Left.part,'fingers')
   assert.equal(juniperHands.Left.thumb,62)
   assert.equal(juniperHands.Left.keys[0].pinky,82)
   assert.equal(juniperHands.Left.keys[0].frame,107)
   assert.equal(changed.performance.path.at(-1).time,8)
   await camera.selectOption('Face close-up')
   await frame(sceneTime,.917,'scan-portrait-detail')
   await frame(sceneTime,6.5,'scan-portrait-late')
   await camera.selectOption('Follow body')
   await frame(sceneTime,2.25,'scan-body-follow')
   // The live controller and the saved movement must keep the scan rig
   // and face active. Undo must also recover the authored trail.
   await button('Play as character').click()
   const waitForDrive=time=>page.waitForFunction(t=>parseFloat(document.querySelector('.driveHUD output')?.textContent)>=t,time)
   await waitForDrive(.1)
   await page.keyboard.down('w')
   await waitForDrive(.65)
   await page.keyboard.down('Shift')
   await waitForDrive(1)
   await page.keyboard.up('Shift')
   await page.keyboard.up('w')
   await page.keyboard.down('c')
   await waitForDrive(1.35)
   if(process.env.FORMA_TEST_OUTPUT)await page.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'scan-drive.png')})
   await page.keyboard.up('c')
   await Promise.all([savedProject(),button('Keep movement').click()])
   await button('Clear movement').waitFor()
   const driveDB=JSON.parse(await readFile(workspace,'utf8'))
   const drive=driveDB.projects.find(p=>p.id===portrait.id).instances.find(i=>i.id===person.id)
   assert.equal(drive.project.files[0].key,changed.project.files[0].key)
   assert.ok(drive.performance.drive.some(s=>s.phase>.14&&s.pace>.4))
   assert.ok(drive.performance.drive.some(s=>s.crouch>.15))
   assert.equal(await camera.inputValue(),'Follow body')
   await frame(sceneTime,.5,'scan-replay')
   await Promise.all([savedProject(),button('Undo').click()])
   await button('Clear movement').waitFor({state:'hidden'})
   const undoDB=JSON.parse(await readFile(workspace,'utf8'))
   assert.deepEqual(undoDB.projects.find(p=>p.id===portrait.id).instances.find(i=>i.id===person.id).performance.path,changed.performance.path)
   const prior=models().length
   await page.locator('header .selectName').click()
   await openScans()
   await button('Slate').click()
   await button('Character only').click()
   await page.locator('.portable').getByLabel('Body motion').selectOption('walk')
   const actor=await importSelected()
   assert.equal(actor.name,'Slate')
   assert.equal(actor.files.length,1)
   assert.equal(actor.files[0].kind,'Body')
   assert.equal(actor.files[0].scanMotion.body,'walk')
   assert.equal(models().length,prior+1)
   assert.match(models().at(-1),/HSR0042-Body-018/)
   const clock=page.getByLabel('Motion time',{exact:true})
   await page.locator('input[aria-label="Motion time"][max="8"]').waitFor()
   await button('Pause motion').click()
   await button('Profile').click()
   await frame(clock,1.625,'slate-stride')
   await button('Face').click()
   await frame(clock,1.465,'slate-blink')
   await frame(clock,2.76,'slate-smile')
   await editor.getByLabel('Expression').selectOption('concern')
   await editor.getByLabel('Mouth motion').selectOption('talk')
   await editor.getByLabel('Blinking').uncheck()
   await Promise.all([savedProject(),editor.getByRole('button',{name:'Apply performance'}).click()])
   await editor.locator('a[download="Slate-walk.glb"]').waitFor()
   await page.locator('input[aria-label="Motion time"][max="8"]').waitFor()
   await button('Pause motion').click()
   await button('Face').click()
   await frame(clock,1.465,'slate-concern')
   await frame(clock,1.11,'slate-talk')
   assert.equal(await editor.getByLabel('Mouth motion').inputValue(),'talk')
   async function inspectPart(label,view){
    if(await button(label).isVisible())await button(label).click()
    else await page.locator('.scanAngles select').selectOption(view)
   }
   await inspectPart('Mouth','Mouth')
   await frame(clock,1.1,'slate-mouth')
   await inspectPart('Right hand','RightHand')
   await frame(clock,1.465,'slate-right')
   const originalState=await readFile(workspace,'utf8')
   const controls=editor.locator('.slateArms')
   await controls.locator('summary').click()
   await controls.getByLabel('Gesture').selectOption('fist')
   await frame(clock,1.465,'slate-preview-fist')
   await editor.getByRole('button',{name:'Discard changes'}).click()
   assert.equal(await controls.getByLabel('Gesture').inputValue(),'auto')
   assert.equal(await readFile(workspace,'utf8'),originalState)
   assert.equal(await editor.getByLabel('Blinking').isChecked(),false)
   assert.equal(await page.locator('.problem').count(),0)
   await editor.getByLabel('Body motion').selectOption('static')
   await Promise.all([savedProject(),button('Restore original').click()])
   await button('Animate Slate').waitFor()
   const originalDB=JSON.parse(await readFile(workspace,'utf8'))
   const originalSlate=originalDB.projects.find(p=>p.id===actor.id)
   assert.equal(originalSlate.stage,3)
   assert.equal(originalSlate.files[0].walkCycle,undefined)
   assert.equal(originalSlate.files[0].scanMotion,undefined)
   await editor.getByLabel('Body motion').selectOption('still')
   await editor.getByLabel('Expression').selectOption('neutral')
   await editor.getByLabel('Mouth motion').selectOption('laugh')
   const arms=editor.locator('.slateArms')
   await arms.locator('summary').click()
   await arms.getByLabel('Gesture').selectOption('point')
   await arms.getByRole('button',{name:/Left/}).click()
   await arms.getByLabel('Gesture').selectOption('palm')
   await arms.getByLabel('Gesture').selectOption('custom')
   await arms.getByLabel('Left · Index').fill('64')
   await arms.getByLabel('Left · Thumb').fill('34')
   await arms.getByLabel('Left · Elbow bend').fill('77')
   await arms.getByLabel('Left · Wrist tilt').fill('11')
   await arms.getByRole('button',{name:/Right/}).click()
   assert.equal(await arms.getByLabel('Gesture').inputValue(),'point')
   await arms.getByRole('button',{name:/Left/}).click()
   assert.equal(await arms.getByLabel('Left · Index').inputValue(),'64')
   if(process.env.FORMA_TEST_OUTPUT)await page.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'arm-controls.png')})
   await Promise.all([savedProject(),button('Animate Slate').click()])
   await editor.locator('a[download="Slate-still.glb"]').waitFor()
   await page.locator('input[aria-label="Motion time"][max="8"]').waitFor()
   await button('Pause motion').click()
   await frame(clock,2.305,'slate-hands')
   await button('Face').click()
   await frame(clock,1.46,'slate-still')
   await frame(clock,2.305,'slate-laugh')
   await inspectPart('Left hand','LeftHand')
   await frame(clock,2.305,'slate-left-detail')
   await inspectPart('Right hand','RightHand')
   await frame(clock,2.305,'slate-right-detail')
   const finalDB=JSON.parse(await readFile(workspace,'utf8'))
   const updated=finalDB.projects.find(p=>p.id===actor.id)
   assert.equal(updated.stage,5)
   const {hands,...state}=updated.files[0].scanMotion
   assert.deepEqual(state,{body:'still',expression:'neutral',blink:true,breathe:true,mouth:'laugh'})
   assert.deepEqual(hands.Right,{gesture:'point'})
   assert.deepEqual(hands.Left,{gesture:'custom',reach:14,lift:14,swivel:-19,bend:77,turn:74,wrist:-6,tilt:11,
    spread:36,thumb:34,index:64,middle:12,ring:16,pinky:21})
   await arms.locator('summary').first().click()
   await arms.getByLabel('Gesture').selectOption('custom')
   await arms.getByRole('combobox',{name:'Control',exact:true}).selectOption('fingers')
   await arms.locator('.slateKeys summary').click()
   await arms.getByRole('button',{name:'Add at playhead'}).click()
   await arms.getByLabel('Right · Index').fill('91')
   await arms.getByRole('button',{name:'0.00 s'}).click()
   assert.equal(await clock.inputValue(),'0')
   assert.equal(await arms.getByLabel('Right · Index').inputValue(),'2')
   await arms.getByRole('button',{name:'2.30 s'}).click()
   assert.equal(Number(await clock.inputValue()),2.3)
   assert.equal(await arms.getByLabel('Right · Index').inputValue(),'91')
   await frame(clock,2.3,'slate-finger-key')
   await Promise.all([savedProject(),editor.getByRole('button',{name:'Apply performance'}).click()])
   const keyed=JSON.parse(await readFile(workspace,'utf8')).projects.find(p=>p.id===actor.id)
   const pair=keyed.files[0].scanMotion.hands
   assert.deepEqual(pair.Left,hands.Left)
   assert.equal(pair.Right.part,'fingers')
   assert.equal(pair.Right.keys[0].index,91)
   assert.equal(pair.Right.keys[0].frame,138)
   await page.locator('input[aria-label="Motion time"][max="8"]').waitFor()
   await button('Pause motion').click()
   await inspectPart('Right hand','RightHand')
   await frame(clock,2.3,'slate-finger-export')
   assert.equal(await page.locator('.problem').count(),0)
   console.log('Verified both animated scans, edits, source isolation, timeline, recording, replay, undo, tracking views, expression controls, original and restored motion.')
  }else if(kind==='portable'){
   await button('Export').click()
   await page.locator('dialog select:has(option[value=portable])').selectOption('portable')
   const release=Promise.withResolvers()
   await page.route('**/api/portable/asset',async route=>{
    await release.promise
    await route.abort()
   },{times:1})
   const save=button('Save .forma3d')
   try{
    await Promise.all([page.waitForRequest('**/api/portable/asset'),save.click()])
    await page.locator('.portable').getByRole('button',{name:'Cancel',exact:true}).click()
   }finally{release.resolve()}
   const [download]=await Promise.all([page.waitForEvent('download'),save.click()])
   const bytes=await readFile(await download.path())
   const expected=await portableBlob(portableContent(prop),async()=>sample)
   assert.ok(bytes.equals(Buffer.from(await expected.arrayBuffer())),'Portable project bytes changed')
   assert.equal(requests.filter(path=>path==='/api/portable/asset').length,2)
   console.log('Cancelled and restarted a portable export. The downloaded file matched the original format byte for byte.')
  }else if(kind==='inspection'){
   const hold=Promise.withResolvers(),roles=['lod1','lod2','collision'],metadata=[]
   let broken=false
   page.on('response',r=>{
    if(new URL(r.url()).searchParams.get('part')==='json')metadata.push(r.status())
   })
   await page.route('**/api/handoff?*',route=>route.fulfill({status:201,json:{
    path:'test.glb',inspection:uuid(),companions:roles.map(role=>({role,file:role+'.glb'}))
   }}))
   await page.route('**/api/inspection/**',async route=>{
    const role=new URL(route.request().url()).pathname.split('/').pop()
    if(role==='lod1'){
     if(broken)return route.fulfill({status:404})
     await hold.promise
    }
    return route.fulfill({body:sample,contentType:'model/gltf-binary'})
   })
   await button('Export').click()
   await page.locator('dialog select:has(option[value=game])').selectOption('game')
   await button('Save game asset').click()
   await button('Inspect game files').click()
   const mode=page.getByLabel('View mode',{exact:true})
   try{
    await page.locator('.inspectionCanvas canvas').waitFor()
    assert.equal(await button('LOD 0').getAttribute('aria-pressed'),'true')
    await button('LOD 2').click()
    await mode.selectOption('normal')
    await button('Collision').click()
    assert.ok(await button('LOD 1').isDisabled())
    assert.equal(await page.locator('.inspectPass').count(),0)
    assert.deepEqual(metadata,[200])
   }finally{hold.resolve()}
   await page.getByText(/LOD heights/).waitFor()
   assert.equal(await mode.inputValue(),'normal')
   assert.equal(await button('LOD 2').getAttribute('aria-pressed'),'true')
   assert.equal(await button('Collision').getAttribute('aria-pressed'),'false')
   await button('LOD 1').click()
   await button('Back to export').click()
   broken=true
   await button('Inspect game files').click()
   await page.locator('.assetInspection [role=alert]').filter({hasText:/LOD 1/}).waitFor()
   await button('LOD 2').click()
   assert.equal(await mode.inputValue(),'lit')
   assert.equal(await page.locator('.inspectPass').count(),0)
   await button('Back to export').click()
   console.log('One GLB metadata request. Main, LOD 2 and collision remained usable with a delayed or missing LOD 1.')
  }else if(kind==='recovery'){
   await button('Open a backup').click()
   await page.getByRole('radio').waitFor()
   assert.equal(await page.getByRole('radio').count(),1)
   await button('Cancel').click()
   assert.equal(await readFile(workspace,'utf8'),'{')
   assert.equal((await readdir(base)).filter(f=>f.startsWith('Recovered-')).length,0)
   await button('Open a backup').click()
   await button('Open as a copy').click()
   await button('Studio').waitFor()
   assert.equal(await readFile(workspace,'utf8'),'{')
   const dir=JSON.parse(await readFile(join(base,'settings.json'),'utf8')).preferences.projectPath
   assert.deepEqual(JSON.parse(await readFile(join(dir,'workspace.json'),'utf8')).projects.map(x=>x.name),['Studio','Workshop'])
   console.log('Recovery skipped a damaged revision, cancelled safely and opened both projects in a new folder.')
  }else if(kind==='size'){
   await button('Export').click()
   await page.locator('dialog select:has(option[value=portable])').selectOption('portable')
   await page.getByText(/Over the limit by 14/).waitFor()
   assert.ok(await button('Save .forma3d').isDisabled())
   console.log('Portable export identified 270 MiB before reading the sample files.')
  }else if(kind==='ai'){
   await button('Render movie').click()
   const dialog=page.getByRole('dialog',{name:'Render movie'})
   await dialog.getByRole('combobox',{name:'Size',exact:true}).selectOption('0')
   const end=dialog.getByRole('spinbutton',{name:'End (s)'})
   await end.fill('0.1')
   await end.press('Enter')
   const format=dialog.getByRole('combobox',{name:'Format',exact:true})
   const render=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:100000}),dialog.getByRole('button',{name:/Render and download/}).click()])
    return unzipSync(await readFile(await d.path()))
   }
   await format.selectOption('wan')
   const kit=await render()
   assert.match(strFromU8(kit['Enhance.py']),/WanVideoToVideoPipeline/)
   assert.equal(JSON.parse(strFromU8(kit['Take.json'])).frames,3)
   if(process.env.FORMA_TEST_OUTPUT)for(const [name,data] of Object.entries(kit)){
    assert.match(name,/^[\w.-]+$/)
    await writeFile(join(process.env.FORMA_TEST_OUTPUT,name),data)
   }
   await format.selectOption('png')
   await dialog.getByLabel(/Local AI enhancement/).check()
   const frames=await render(),out=Buffer.from(frames['Frame-000001.png'])
   assert.equal(out.readUInt32BE(16),640)
   assert.equal(out.readUInt32BE(20),360)
   assert.equal(Object.keys(frames).length,3)
   assert.ok(requests.some(name=>name.includes('group1-shard1of1')))
   if(process.env.FORMA_TEST_OUTPUT)await writeFile(join(process.env.FORMA_TEST_OUTPUT,'enhanced.png'),out)
   console.log('Wan guide and local neural 640 × 360 render verified.')
  }else if(kind==='film'){
   const label=name=>page.getByRole(['To next shot','Track','Model view','Samples per frame','Shot camera'].includes(name)?'combobox':name==='Camera name'?'textbox':name==='Simulate motion'?'checkbox':'spinbutton',{name,exact:true})
   const set=async(field,value)=>{
    await field.fill(value)
    await field.press('Enter')
   }
   await page.locator('canvas[aria-label^="3D scene."]').waitFor()
   await page.locator('summary').filter({hasText:'Saved cameras'}).click()
   await label('Camera name').fill('Opening')
   await button('Save view').click()
   await button('Recall Opening').waitFor()
   await label('Model view').selectOption('Three-quarter')
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
   await label('Camera name').fill('Arrival')
   await button('Save view').click()
   await button('Recall Arrival').waitFor()
   await page.locator('summary').filter({hasText:'Camera sequence'}).click()
   await button('Add shot').click()
   await label('Shot camera').selectOption({label:'Arrival'})
   await button('Add shot').click()
   await set(label('Length (s)').first(),'0.4')
   await set(label('Length (s)').last(),'0.1')
   await set(label('Aperture (mm)').first(),'12')
   await label('To next shot').first().selectOption('smooth')
   await label('Track').last().selectOption({index:1})
   await button('Preview cuts').click()
   assert.equal(await label('Model view').inputValue(),'Director')
   await page.locator('summary').filter({hasText:'Hair and cloth'}).click()
   await label('Simulate motion').check()
   await button('Render movie').click()
   const dialog=page.getByRole('dialog',{name:'Render movie'})
   await dialog.getByRole('combobox',{name:'Size',exact:true}).selectOption('0')
   await label('Samples per frame').selectOption('4')
   const go=page.getByRole('button',{name:/Render and download/})
   const save=async()=>{
    const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),go.click()])
    return readFile(await d.path())
   }
   assert.match(await go.textContent(),/12 frames/)
   await go.click()
   await page.waitForFunction(()=>document.querySelector('progress')?.value>0)
   await button('Stop render').click()
   await page.getByText(/Stopped. Render again/).waitFor()
   const data=await save()
   assert.match(await page.locator('.movieStatus').innerText(),/· [1-9]\d* reused/)
   const info=await page.evaluate(async bytes=>{
    const video=document.createElement('video')
    video.muted=true
    video.src=URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:'video/webm'}))
    await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(Error('bad WebM'))})
    video.currentTime=.35
    await new Promise(resolve=>{video.onseeked=resolve})
    URL.revokeObjectURL(video.src)
    return [video.videoWidth,video.videoHeight,video.duration]
   },[...data])
   assert.deepEqual(info,[320,180,.5])
   await dialog.getByRole('combobox',{name:'Format',exact:true}).selectOption('png')
   const frames=unzipSync(await save())
   assert.equal(Object.keys(frames).length,12)
   assert.equal(Buffer.from(frames['Frame-000001.png']).readUInt32BE(16),320)
   assert.notDeepEqual(frames['Frame-000001.png'],frames['Frame-000012.png'])
   await button('Close dialog').click()
   await button('Exit director').click()
   await button('Render movie').waitFor()
   assert.equal(JSON.parse(await readFile(workspace,'utf8')).projects[1].director.shots.length,2)
   console.log('Verified saved shots, focus, tracking, stop/resume, seekable 320×180 WebM and 12 distinct-timing PNG frames.')
  }else if(kind==='scene'){
   const search=page.getByLabel('Search assets',{exact:true})
   await search.fill('LAMP')
   const parts=page.locator('.assetResults .partButton')
   await parts.first().waitFor()
   assert.deepEqual(await parts.allTextContents(),['Lamp.obj'])
   await search.fill('')
   await page.locator('canvas[aria-label^="3D scene."]').waitFor()
   await page.waitForLoadState('networkidle')
   const meshRequests=requests.filter(path=>path.endsWith('/'+prop.active))
   assert.equal(meshRequests.length,1,'Four copies of the same mesh should use a single load')
   console.log('Verified one mesh request for four placements.')
   const list=page.locator('.instanceList [aria-pressed]')
   await list.first().click()
   for(let i=1;i<4;i++)await list.nth(i).click({modifiers:['Shift']})
   await page.getByText('4 selected',{exact:true}).waitFor()
   const input=page.getByLabel('Position (m) X',{exact:true})
   const change=async value=>{
    await input.fill(value)
    const done=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
    await input.press('Enter')
    await done
   }
   const positions=async()=>JSON.parse(await readFile(workspace,'utf8')).projects[1].instances.map(i=>i.position[0])
   await change('3')
   assert.deepEqual(await positions(),[3,4,5,6])
   await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'),button('Undo').click()])
   assert.deepEqual(await positions(),[0,1,2,3])
   console.log('Scene search excluded hidden parts. Four objects moved and one undo restored all positions.')
   const hold=Promise.withResolvers(),started=Promise.withResolvers()
   await page.route('**/api/workspace',async route=>{
    if(route.request().method()==='POST'){
     started.resolve()
     await hold.promise
    }
    await route.continue()
   })
   try{
    const anchor=page.getByLabel('Position (m) X',{exact:true})
    await anchor.fill('2')
    await Promise.all([anchor.press('Enter'),page.waitForRequest(r=>r.url().endsWith('/api/workspace')&&r.method()==='POST')])
    await started.promise
    await button('Export').click()
    await page.locator('dialog select:has(option[value=scene])').selectOption('scene')
    await button('Download scene package').click()
    await page.locator('dialog .gameExport .primary').getByText('Saving…',{exact:false}).or(
     page.locator('dialog .gameExport .primary').filter({hasText:'Saving…'})
    ).first().waitFor()
    const pending=page.waitForEvent('download')
    hold.resolve()
    const zip=unzipSync(await readFile(await (await pending).path()))
    const manifest=JSON.parse(strFromU8(zip['Scene.forma.json']))
    assert.equal(manifest.source.revision,JSON.parse(await readFile(workspace,'utf8')).revision)
    console.log('A single scene ZIP request waited for the delayed save and used the confirmed revision.')
   }finally{hold.resolve()}
  }else if(kind==='complexion'){
   page.setDefaultTimeout(60000)
   const dialog=page.locator('.bodyDialog[open]')
   const click=name=>dialog.getByRole('button',{name,exact:true}).click()
   const read=name=>dialog.getByLabel(name,{exact:true})
   const shot=async name=>{
    if(!process.env.FORMA_TEST_OUTPUT)return
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    await page.screenshot({path:join(process.env.FORMA_TEST_OUTPUT,'complexion-'+name+'.png')})
   }
   const ready=async label=>{
    await dialog.locator('[data-resolution=ready]').waitFor()
    assert.deepEqual(errors,[])
    console.log('Refined '+label)
    await shot(label)
   }
   await button('Create body locally').click()
   await click('Portrait')
   await click('Nia')
   await click('Rowan')
   await click('Mira')
   await dialog.locator('.faceProportions summary').click()
   await read('Eye opening').fill('38')
   await read('Upper lip').fill('34')
   await click('View eyes')
   await ready('features')
   await click('Nose')
   await ready('nose')
   const view=read('Close-up view')
   await view.selectOption('base')
   await shot('under')
   await click('Arched')
   await read('Bridge height').fill('42')
   await view.selectOption('side')
   await dialog.locator('[data-resolution=loading]').waitFor()
   await ready('profile')
   await click('Skin')
   const seed=read('Pattern seed')
   const original=await seed.inputValue()
   await click('New pattern')
   assert.notEqual(await seed.inputValue(),original)
   await click('Restore previous skin')
   assert.equal(await seed.inputValue(),original)
   await seed.fill('37001')
   await click('Skin tone #84503a')
   await read('Undertone').fill('-24')
   await read('Pore size').fill('74')
   await read('Pore depth').fill('87')
   await read('Surface shine').fill('36')
   await dialog.locator('[data-resolution=loading]').waitFor()
   await ready('cheek')
   await view.selectOption('eyes')
   await shot('eyes')
   await view.selectOption('lips')
   await shot('lips')
   await page.setViewportSize({width:390,height:844})
   await shot('phone')
   assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth+1))
   await page.setViewportSize({width:1430,height:960})
   await click('Head')
   await read('Expression preview').selectOption('smile')
   await click('Nose')
   await ready('expression')
   await view.selectOption('face')
   await shot('smile')
   await read('Tip tilt').fill('11')
   const saved=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST',{timeout:180000})
   await click('Add to character')
   assert.ok((await saved).ok())
   const actor=JSON.parse(await readFile(workspace,'utf8')).projects[0]
   const body=actor.files.find(f=>f.bodySettings)
   const {complexion,nose,skin}=body.bodySettings
   assert.equal(skin,'#84503a')
   assert.equal(complexion.undertone,-.24)
   assert.equal(complexion.seed,37001)
   assert.equal(complexion.pores,.87)
   assert.equal(complexion.sheen,.36)
   assert.equal(complexion.poreSize,.74)
   assert.equal(body.bodySettings.features.opening,.38)
   assert.equal(body.bodySettings.features.upper,.34)
   assert.equal(nose.bridge,.42)
   assert.equal(nose.rotation,.11)
   const bytes=await readFile(join(assets,body.key))
   const json=JSON.parse(bytes.toString('utf8',20,20+bytes.readUInt32LE(12)))
   assert.equal(json.images.length,3)
   const bin=28+bytes.readUInt32LE(12)
   for(const image of json.images){
    const offset=bin+json.bufferViews[image.bufferView].byteOffset
    assert.deepEqual([bytes.readUInt32BE(offset+16),bytes.readUInt32BE(offset+20)],[4096,4096])
   }
   await page.reload()
   await button('Create body locally').click()
   await click('Skin')
   assert.equal(await seed.inputValue(),'37001')
   assert.equal(await read('Pore depth').inputValue(),'87')
   await click('Nose')
   assert.equal(await read('Tip tilt').inputValue(),'11')
   assert.equal(await read('Bridge height').inputValue(),'42')
   await ready('reopened')
   console.log('Verified close-up views, posed editing, rerolls, 4K save and reopening.')
  }else if(kind==='portrait'||kind==='height'||kind==='people'||kind==='portraitpaint'){
   await button('Create body locally').click()
   await page.getByRole('dialog').getByRole('button',{name:'Portrait',exact:true}).click()
   if(kind==='portraitpaint'){
    await checkPortraitPaint(page,button,workspace,assets)
    assert.deepEqual(errors,[])
    return
   }
   if(kind==='people'){
    const people=page.getByRole('group',{name:'People',exact:true})
    const skin=page.getByLabel('Skin tone',{exact:true})
    const original=await skin.inputValue()
    await people.getByText('Mira',{exact:true}).click()
    assert.equal(await skin.inputValue(),'#d19977')
    assert(await page.getByLabel('Film detail',{exact:true}).isChecked())
    await people.getByText('Elias',{exact:true}).click()
    assert.equal(await skin.inputValue(),'#965838')
    await people.getByText('Undo',{exact:true}).click()
    assert.equal(await skin.inputValue(),original)
    assert(!await page.getByLabel('Film detail',{exact:true}).isChecked())
    await people.getByText('Mira',{exact:true}).click()
    await page.locator('.bodySections').getByRole('button',{name:'Hair',exact:true}).click()
    assert.equal(await button('Bob').getAttribute('aria-pressed'),'true')
    const write=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST',{timeout:180000})
    await button('Add to character').click()
    assert.ok((await write).ok())
    const actor=JSON.parse(await readFile(workspace,'utf8')).projects[0]
    const body=actor.files.find(f=>f.bodySettings)
    assert.equal(body.bodySettings.hair,'bob')
    assert.equal(body.bodySettings.film.freckles,.85)
    assert.equal(body.bodySettings.likeness.chin,-.55)
    const data=await readFile(join(assets,body.key))
    const gltf=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
    assert.equal(gltf.images.length,3)
    assert.deepEqual(errors,[])
    console.log('Verified both People presets, restoring the original design, controls and saved character with embedded maps.')
    return
   }
   await page.locator('.bodySections').getByRole('button',{name:'Hair',exact:true}).click()
   await button('Hair color #b17a42').click()
   assert.equal(await page.getByLabel('Hair color',{exact:true}).inputValue(),'#b17a42')
   await button('Head').click()
   await page.locator('.bodyExpression select').selectOption('smile')
   await button('Skin tone #84503a').click()
   assert.equal(await page.locator('.bodyExpression select').inputValue(),'smile')
   assert.equal(await page.getByLabel('Skin tone',{exact:true}).inputValue(),'#84503a')
   if(kind==='height'){
    await button('Body').click()
    const height=page.getByLabel('Height',{exact:true})
    await height.press('Home')
    assert.equal(await height.inputValue(),'150')
    await height.press('End')
    assert.equal(await height.inputValue(),'210')
    await page.getByLabel('Build',{exact:true}).press('End')
    await page.getByLabel('Shoulder width',{exact:true}).press('Home')
    await button('Head').click()
    await page.locator('.bodyExpression select').selectOption('smile')
    const write=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST',{timeout:120000})
    await button('Add to character').click()
    assert.ok((await write).ok())
    const actor=JSON.parse(await readFile(workspace,'utf8')).projects[0]
    const body=actor.files.find(f=>f.bodySettings)
    assert.equal(body.bodySettings.height,2.1)
    assert.equal(body.bodySettings.build,1.2)
    assert.equal(body.bodySettings.shoulders,.8)
    assert.equal(body.bodySettings.skin,'#84503a')
    assert.equal(body.bodySettings.hairColor,'#b17a42')
    const data=await readFile(join(assets,body.key))
    const gltf=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
    assert.equal(gltf.images.length,3)
    for(const image of gltf.images){
     const offset=28+data.readUInt32LE(12)+(gltf.bufferViews[image.bufferView].byteOffset||0)
     assert.equal(data.readUInt32BE(offset+16),4096)
     assert.equal(data.readUInt32BE(offset+20),4096)
    }
    assert.deepEqual(errors,[])
    console.log('Height, build and shoulder edits saved a 210 cm body with three 4096 × 4096 skin maps.')
    return
   }
   const picker=page.locator('.bodyExpression select')
   await picker.selectOption('blink')
   await picker.selectOption('smile')
   await picker.selectOption('blink')
   await button('Eye color #5a809a').click()
   assert.equal(await picker.inputValue(),'blink')
   assert.equal(await page.getByLabel('Eye color',{exact:true}).inputValue(),'#5a809a')
   await picker.selectOption('smile')
   await button('Compare expressions').click()
   const range=page.getByLabel('Expression intensity',{exact:true})
   await range.press('Home')
   for(let i=0;i<5;i++)await range.press('PageUp')
   assert.equal(await range.inputValue(),'50')
   const save=button('Save PNG')
   await page.locator('.sheetFrames[aria-busy=false]').waitFor()
   assert.deepEqual(await page.locator('.sheetFrames figcaption').allTextContents(),['Neutral0%','Smile50%','Blink50%'])
   const pixels=()=>page.locator('.sheetFrames canvas').evaluateAll(frames=>frames.map(f=>f.toDataURL()))
   const before=await pixels()
   assert.equal(new Set(before).size,3)
   await button('Focus').click()
   await page.locator('.sheetFrames[data-count="4"][aria-busy=false]').waitFor()
   await button('Focus').click()
   await page.locator('.sheetFrames[data-count="3"][aria-busy=false]').waitFor()
   assert.ok((await pixels()).every((tile,i)=>tile===before[i]),'Unchanged expression tiles should keep their pixels')
   const [download]=await Promise.all([page.waitForEvent('download'),save.click()])
   const png=await readFile(await download.path()),layout=sheetLayout(3)
   assert.equal(png.readUInt32BE(16),layout.width)
   assert.equal(png.readUInt32BE(20),layout.height)
   assert.ok(png.length>50000)
   if(process.env.FORMA_TEST_OUTPUT)await writeFile(join(process.env.FORMA_TEST_OUTPUT,'expressions.png'),png)
   await button('Close comparison').click()
   assert.equal(await picker.inputValue(),'smile')
   assert.equal(await page.locator('.bodyExpression input').inputValue(),'100')
   console.log('Verified three Portrait frames, a labeled 50% PNG and restoration of the original smile at 100%.')
  }else throw Error('Unknown editing check: '+kind)
  assert.deepEqual(errors,[])
 }catch(err){
  if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-650))
  throw err
 }finally{
  await context?.close()
  if(app?.listening)await new Promise(resolve=>app.close(resolve))
  await rm(base,{recursive:true,force:true,maxRetries:3})
 }
}
try{
 const cases=process.argv.slice(2)
 for(const kind of cases.length?cases:['startup','picker','materials','environment','portrait','recovery',...updateCases,'size','scene','inspection','portable'])await check(kind)
}finally{await browser.close()}
