// Optional local integration test against a built editor, using an isolated
// temporary workspace. No network services or existing projects are used.
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {OBJExporter} from 'three/addons/exporters/OBJExporter.js'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {pinHead} from '../src/headLock.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {portraitNames,portraitPerson} from '../src/portraitPeople.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {newRing} from '../src/rings.js'
import {inspectMotionRig} from '../src/retargetMotion.js'
import {createApp} from '../server/app.mjs'

globalThis.FileReader??=class {
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
const dist=process.env.FORMA_TEST_DIST,output=process.env.FORMA_TEST_OUTPUT
const browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
 args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
const uuid=()=>crypto.randomUUID()
function checkRing(bytes){
 const {json,bin}=readMotionGLB(bytes)
 const parts=json.nodes.filter(n=>/^Studio_(Metal|Stone|Facets)/.test(n.name))
 assert.equal(parts.length,3)
 for(const node of parts){
  const joint=json.skins[node.skin].joints.findIndex(i=>json.nodes[i].name==='RightHandRing1')
  assert(joint>=0)
  const a=json.accessors[json.meshes[node.mesh].primitives[0].attributes.JOINTS_0]
  const view=json.bufferViews[a.bufferView]
  const Type=a.componentType===5123?Uint16Array:Uint8Array
  const indices=new Type(bin.buffer,bin.byteOffset+(view.byteOffset??0)+(a.byteOffset??0),4*a.count)
  for(let i=0;i<indices.length;i++)assert.equal(indices[i],i%4?0:joint)
 }
}

async function check(kind){
 const base=await mkdtemp(join(tmpdir(),'forma-arm-edit-'))
 const workspace=join(base,'workspace.json')
 const stage=kind==='scene',studio=kind.startsWith('studio'),raw=kind==='obj',native=kind==='native'
 const db=async()=>JSON.parse(await readFile(workspace,'utf8'))
 let app,page
 try{
  await mkdir(join(base,'assets'))
  await writeFile(join(base,'settings.json'),JSON.stringify({revision:uuid(),preferences:{
   localOnly:true,startup:'last',libraryPath:studio?'':base
  }}))
  const person=pinHead(character('Arm test',studio?'brandon':'import'))
  person.stage=3
  if(studio){
   person.pose=kind.split('-')[1]??'a'
   person.rings=[newRing('right','ring','solitaire')]
  }else{
   const detailed=portraitNames.includes(kind)
   const bodySettings=detailed?portraitPerson(kind):{...bodyDefaults,detail:'game',height:1.86,build:1.09}
   const type=raw?'obj':'glb',key=uuid()+'.'+type
   const bytes=detailed?await readFile('exports/People/'+kind+'/'+kind+'.glb'):
    native?await readFile('exports/Forma-Brandon-Walk.glb'):
    raw?Buffer.from(new OBJExporter().parse(bodyModel(bodySettings))):
    Buffer.from(await new GLTFExporter().parseAsync(bodyModel(bodySettings),{binary:true}))
   person.active=key
   person.files=[{type,key,name:'Example.'+type,kind:'Body',stage:3,size:bytes.length,scale:1,enabled:true,
    position:[0,0,0],rotation:[0,0,0],...(raw?{}:{generatedBy:'local',bodySettings}),
    ...(native?{walkCycle:true,rigSource:'brandon'}:{})}]
   await writeFile(join(base,'assets',key),bytes)
  }
  const p=stage?sceneProject('Actor test'):person
  if(stage){
   Object.assign(p,addInstance(p,person,[-.47,0,0]))
   Object.assign(p,addInstance(p,person,[.47,0,0]))
  }
  await writeFile(workspace,JSON.stringify({version:1,revision:uuid(),current:p.id,projects:stage?[person,p]:[p]}))
  app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  page=await browser.newPage({viewport:{width:1500,height:965}})
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)})
  page.on('console',msg=>{if(/Shader Error|VALIDATE_STATUS|THREE.PropertyBinding/.test(msg.text()))errors.push(msg.text())})
  page.setDefaultTimeout(60000)
  if(dist){
   const origin='http://127.0.0.1:'+app.address().port
   await page.route(new RegExp('^'+origin.replaceAll('.','\\.')+'/(?:[?].*|assets/[^/]+\\.(?:js|css|woff2|jpg))?$'),
    route=>route.fulfill({path:join(dist,new URL(route.request().url()).pathname.slice(1)||'index.html')}))
  }
  const button=name=>page.getByRole('button',{name,exact:true})
  const panel=page.locator('.armPanel'),arms=panel.locator('details.slateArms')
  const shot=async tag=>{
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
   if(output)await page.screenshot({path:join(output,'arm-'+kind+'-'+tag+'.png')})
  }
  const select=()=>arms.locator('summary').first().click()
  const clock=page.getByLabel(stage?'Scene time':'Motion time',{exact:true})
  const saved=()=>page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'&&r.ok())
  await page.goto(app.access.launchUrl())
  console.log(kind,'open')
  await select()
  await arms.getByLabel('Gesture').selectOption('palm')
  await arms.getByLabel('Gesture').selectOption('custom')
  await arms.getByLabel('Right · Thumb').fill('37')
  await arms.getByLabel('Right · Ring').fill('86')
  await arms.getByRole('button',{name:/Left/}).click()
  await arms.getByLabel('Gesture').selectOption('point')
  if(kind==='local')await arms.getByLabel('Body motion').selectOption('walk')
  await page.getByText(/Loading full hair|Fitting clothing/).waitFor({state:'hidden'})
  await shot('start')
  const build=button(stage?'Animate character':'Create performance')
  const run=async action=>{
   const ready=saved()
   await action.click()
   await Promise.race([ready,panel.locator('[role=alert]').waitFor().then(async()=>{
    throw Error(await panel.locator('[role=alert]').innerText())
   })])
  }
  await run(build)
  const target=async()=>{
   const data=await db(),project=data.projects.find(o=>o.id===data.current)
   assert.equal(data.projects.length,2)
   assert.deepEqual(data.projects[0].files,person.files)
   if(stage)assert.deepEqual(project.instances.find(i=>i.id!==p.active).project.files,person.files)
   return stage?project.instances.find(i=>i.id===p.active).project.files[0]:project.files[0]
  }
  const first=await target()
  assert.equal(first.armMotion.hands.Right.thumb,37)
  assert.equal(first.armMotion.hands.Right.ring,86)
  assert.equal(first.armMotion.hands.Left.gesture,'point')
  console.log(kind,'created',first.size)
  await page.locator('input[aria-label="'+(stage?'Scene time':'Motion time')+'"][max="8"]').waitFor()
  if(!stage)await button('Pause motion').click()
  else await page.locator('.sceneLoading').waitFor({state:'hidden'})
  await clock.fill('2')
  await shot('applied')
  await select()
  if(!stage){
   if(await button('Right hand').isVisible())await button('Right hand').click()
   else await page.locator('.scanAngles select').selectOption('RightHand')
  }
  await arms.locator('.slateKeys summary').click()
  await arms.getByRole('button',{name:'Add at playhead'}).click()
  await shot('key')
  if(kind==='local'||kind==='scene'){
   const control=arms.getByRole('combobox',{name:'Control',exact:true})
   await control.selectOption('wrist')
   assert.equal(await arms.getByLabel('Right · Index').count(),0)
   assert.equal(await arms.getByLabel('Right · Elbow bend').count(),0)
   await arms.getByLabel('Right · Wrist tilt').fill('-14')
   await control.selectOption('hand')
   assert.equal(await arms.getByLabel('Right · Elbow bend').count(),0)
  }
  await arms.getByLabel('Right · Index').fill('91')
  await shot('preview')
  await run(button('Apply performance'))
  const edit=await target()
  assert.notEqual(edit.key,first.key)
  assert.equal(edit.armMotion.hands.Right.keys[0].index,91)
  assert.equal(edit.armMotion.hands.Right.keys[0].frame,120)
  const glb=Uint8Array.from(await readFile(join(base,'assets',edit.key))).buffer
  assert.deepEqual(inspectMotionRig(glb,edit).handSides,['Left','Right'])
  if(studio)checkRing(glb)
  await page.reload()
  await select()
  await arms.locator('.slateKeys summary').click()
  if(!stage)await page.locator('input[aria-label="Motion time"][max="8"]').waitFor()
  await button('2.00 s').click()
  assert.equal(await arms.getByLabel('Right · Index').inputValue(),'91')
  if(kind==='local'||kind==='scene'){
   assert.equal(await arms.getByRole('combobox',{name:'Control',exact:true}).inputValue(),'hand')
   assert.equal(await arms.getByLabel('Right · Wrist tilt').inputValue(),'-14')
  }
  await shot('reopened')
  assert.deepEqual(errors,[])
  console.log(kind,'passed')
 }catch(e){
  if(page){
   console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-1100))
   if(output)await page.screenshot({path:join(output,'arm-'+kind+'-error.png')}).catch(()=>{})
  }
  throw e
 }finally{
  await page?.close()
  if(app)await new Promise(resolve=>app.close(resolve))
  await rm(base,{recursive:true,force:true})
 }
}
try{for(const kind of process.argv.length>2?process.argv.slice(2):['local','scene','obj'])await check(kind)}
finally{await browser.close()}
