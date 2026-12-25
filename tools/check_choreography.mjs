// Headless scene editor smoke test. Only a generated rig and prop in a
// disposable workspace are used. FORMA_TEST_DIST can point at a staged build.
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {unzipSync} from 'fflate'
import {BoxGeometry,Mesh,MeshStandardMaterial} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {createApp} from '../server/app.mjs'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'

globalThis.FileReader??=class{
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
const dist=process.env.FORMA_TEST_DIST
const dir=await mkdtemp(join(tmpdir(),'forma-action-test-')),file=join(dir,'workspace.json')
const errors=[],external=[]
let app,browser,page
try{
 await mkdir(join(dir,'assets'))
 await writeFile(join(dir,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),preferences:{
  startup:'last',localOnly:true,libraryPath:dir,quality:'low',language:'en'
 }}))
 async function part(kind,node,animations=[]){
  const bytes=await new GLTFExporter().parseAsync(node,{binary:true,animations})
  const key=crypto.randomUUID()+'.glb'
  await writeFile(join(dir,'assets',key),new Uint8Array(bytes))
  return {name:kind+'.glb',type:'glb',kind,key,position:[0,0,0],rotation:[0,0,0],scale:1,
   stage:4,size:bytes.byteLength,enabled:true}
 }
 const actor=character('Dancer'),prop=objectProject('Cube'),scene=sceneProject('Rehearsal')
 const options={...bodyDefaults,detail:'game'}
 const {root,bones}=rigBody(bodyModel(options),options)
 actor.files=[{...await part('Body',root,[walkClip(bones,options.height)]),walkCycle:true}]
 const fixture=new Mesh(new BoxGeometry(.15,.15,.15),new MeshStandardMaterial())
 if(process.argv.includes('--cinema')){
  // Compile each surface response in the same frame as the dancer's jersey.
  for(const [i,name] of ['Glass','Leaves','Concrete'].entries()){
   const piece=new Mesh(new BoxGeometry(.05,.09,.05),new MeshStandardMaterial({name}))
   piece.position.set(.05*(i-1),.12,0)
   fixture.add(piece)
  }
 }
 prop.files=[await part('Prop',fixture)]
 Object.assign(scene,addInstance(scene,prop,[-.5,.8,0]))
 Object.assign(scene,addInstance(scene,actor,[0,0,0]))
 if(process.argv.includes('--actions')){
  Object.assign(scene,addInstance(scene,actor,[0,0,.78]))
  scene.instances[2].rotation=[0,180,0]
  scene.active=scene.instances[1].id
 }
 await writeFile(file,JSON.stringify({version:1,revision:crypto.randomUUID(),current:scene.id,projects:[actor,prop,scene]}))
 app=createApp(dir,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+app.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 page=await browser.newPage({viewport:{width:1500,height:930}})
 page.setDefaultTimeout(12000)
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS|INVALID_OPERATION|INVALID_FRAMEBUFFER/.test(m.text()))errors.push(m.text())})
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==origin&&url.protocol!=='blob:'){external.push(url.origin);return route.abort()}
  if(dist&&(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname)))
   return route.fulfill({path:join(dist,url.pathname==='/'?'index.html':url.pathname.slice(1))})
  return route.continue()
 })
 const btn=name=>page.getByRole('button',{name,exact:true})
 const open=name=>page.locator('.choreography summary').filter({hasText:name}).click()
 const input=name=>page.getByRole('spinbutton',{name,exact:true})
 async function change(label,value){
  await input(label).fill(String(value))
  await input(label).press('Enter')
 }
 const slider=page.getByRole('slider',{name:'Scene time',exact:true})
 await page.goto(app.access.launchUrl())
 const canvas=page.locator('canvas[aria-label^="3D scene."]')
 await canvas.waitFor()
 await page.waitForLoadState('networkidle')
 await open('Animation layers')
 await btn('Layer here').click()
 await btn('Append').click()
 await btn('Blend with previous').click()
 assert.equal(await page.locator('.stageTracks button').count(),2)
 assert.equal(await input('Fade in (s)').inputValue(),'0.25')
 assert.equal(await input('Start (s)').inputValue(),'0.85')
 const bar=page.locator('.stageTracks button').last()
 await bar.scrollIntoViewIfNeeded()
 const rect=await bar.boundingBox()
 await page.mouse.move(rect.x+rect.width*.55,rect.y+rect.height/2)
 await page.mouse.down()
 await page.mouse.move(rect.x+rect.width*.65,rect.y+rect.height/2,{steps:3})
 await page.mouse.up()
 assert.ok(Number(await input('Start (s)').inputValue())>1)
 await btn('Blend with previous').click()
 await page.locator('.stageGrid select').selectOption('hands')
 await change('Speed ×',.5)
 assert.ok(Math.abs(Number(await slider.getAttribute('max'))-3.05)<1e-5)
 await open('Pose keys')
 await page.locator('.choreography select').filter({has:page.locator('option[value="Head"], option:text-is("Head")')}).selectOption({label:'Head'})
 await btn('+ 1 s').click()
 await change('Local rotation (°) Y',35)
 await open('Path & foot contact')
 await btn('Step forward').click()
 await change('Turn (°)',90)
 await page.getByLabel('Follow terrain · Foot IK').check()
 await btn('Go to key').last().click()
 await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)>1)
 if(process.argv.includes('--physics')){
  await open('Actor physics')
  const enable=page.getByLabel('Enable actor physics',{exact:true})
  await enable.check()
  await change('Weight transfer',.85)
  await change('Muscle flex',.8)
  await enable.uncheck()
  await enable.check()
  assert.equal(await input('Weight transfer').inputValue(),'0.85')
 }
 await page.locator('.instanceRow button[title="Cube"]').click()
 await open('Prop interaction')
 const mode=page.locator('.choreography select').first()
 await mode.selectOption('reach')
 assert.equal(await input('Reach blend (s)').inputValue(),'0.2')
 await mode.selectOption('door')
 await change('Swing (°)',70)
 await change('Local hinge (m) X',-.2)
 await btn('Go to end').click()
 await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)>3)
 await mode.selectOption('hand')
 await btn('Match placed grip here').click()
 await page.waitForFunction(()=>[...document.querySelectorAll('.choreography .vector input')].some(i=>i.valueAsNumber!==0))
 await change('Grip offset (m) Z',.12)
 const done=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
 await change('Grip rotation (°) X',40)
 assert.ok((await done).ok())
 await btn('Go to end').click()
 await page.waitForFunction(()=>{
  const t=document.querySelector('.sceneTimeline input')
  return t?.valueAsNumber>4&&Math.abs(t.valueAsNumber-Number(t.max))<.001
 })
 await page.waitForLoadState('networkidle')
 const saved=JSON.parse(await readFile(file,'utf8')).projects[2]
 const [cube,dancer]=saved.instances
 assert.equal(cube.attachment.actorId,dancer.id)
 assert.equal(cube.attachment.rotation[0],40)
 assert.equal(cube.attachment.offset[2],.12)
 assert.equal(dancer.performance.ground,true)
 assert.equal(dancer.performance.clips[1].layer,'hands')
 assert.equal(dancer.performance.poses[0].rotation[1],35)
 assert.equal(dancer.performance.path[0].yaw,90)
 if(process.argv.includes('--physics')){
  assert.deepEqual(dancer.performance.physics,{enabled:true,plant:1,slope:.85,weight:.85,landing:.85,muscle:.8})
  console.log('Verified actor physics controls, disable, re-enable and persistence.')
 }
 await page.reload()
 await canvas.waitFor()
 await page.waitForLoadState('networkidle')
 await open('Prop interaction')
 assert.equal(await mode.inputValue(),'hand')
 assert.equal(await input('Grip rotation (°) X').inputValue(),'40')
 await btn('Go to end').click()
 await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)>4)
 if(process.argv.includes('--drive')){
  await page.locator('.instanceRow button[title="Dancer"]').click()
  await btn('Play as character').click()
  await page.keyboard.down('w')
  await page.keyboard.down('Shift')
  await page.waitForFunction(()=>parseFloat(document.querySelector('.driveHUD output').textContent)>.35)
  await page.keyboard.down('Space')
  await page.waitForFunction(()=>parseFloat(document.querySelector('.driveHUD output').textContent)>.74)
  await page.keyboard.up('Space')
  await page.keyboard.up('w')
  await page.keyboard.up('Shift')
  await page.keyboard.down('c')
  await page.waitForFunction(()=>parseFloat(document.querySelector('.driveHUD output').textContent)>1.25)
  await page.keyboard.up('c')
  const written=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST')
  await btn('Keep movement').click()
  assert.ok((await written).ok())
  const recorded=JSON.parse(await readFile(file,'utf8')).projects[2].instances[1].performance.drive
  assert.ok(recorded.some(f=>f.air>0)&&recorded.some(f=>f.crouch>.5)&&recorded.some(f=>f.pace>1))
  assert.ok(recorded.at(-1).position[2]>.25)
  await page.reload()
  await btn('Clear movement').waitFor()
  await page.locator('.director summary').filter({hasText:'Lighting and weather'}).click()
  await page.getByLabel('Enable scene effects').check()
  await page.getByLabel('Animate time of day').check()
  await btn('Add point light').click()
  await page.getByLabel('Animate light').check()
  await page.getByRole('combobox',{name:'Weather',exact:true}).selectOption('rain')
  const hdr=Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n'),Buffer.alloc(32,128)])
  await page.locator('.hdrLink input').setInputFiles({name:'studio.hdr',mimeType:'image/vnd.radiance',buffer:hdr})
  await page.getByText('Unlink · studio.hdr',{exact:true}).waitFor()
  await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
  await btn('Unlink · studio.hdr').click()
  await page.getByRole('combobox',{name:'Weather',exact:true}).selectOption('snow')
  await btn('Play motion').click()
  await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)>.35)
  await btn('Pause motion').click()
  console.log('Recorded a run, jump and crouch, restored the take, animated weather and a moving light.')
 }
 async function frames(start=0){
   await btn('Render movie').click()
   const dialog=page.getByRole('dialog',{name:'Render movie'})
   await dialog.getByRole('combobox',{name:'Size',exact:true}).selectOption('0')
   await dialog.getByRole('combobox',{name:'Format',exact:true}).selectOption('png')
   for(const [name,value] of [['Start (s)',start],['End (s)',start+.125]]){
    const field=dialog.getByRole('spinbutton',{name,exact:true})
    await field.fill(String(value))
    await field.press('Enter')
   }
   const [d]=await Promise.all([page.waitForEvent('download',{timeout:60000}),dialog.getByRole('button',{name:/Render and download/}).click()])
   await btn('Close dialog').click()
   const pngs=unzipSync(await readFile(await d.path()))
   assert.equal(Object.keys(pngs).length,3)
   return pngs
 }
 if(process.argv.includes('--movie')){
  await page.locator('.director summary').filter({hasText:'Hair and cloth'}).click()
  await page.getByLabel('Simulate motion').check()
  await change('Wind (m/s)',12)
  const withWind=await frames()
  await page.getByLabel('Simulate motion').uncheck()
  assert.notDeepEqual((await frames())['Frame-000003.png'],withWind['Frame-000003.png'])
  console.log('Confirmed simulated hair and cloth change the exported pixels of a rigged walk.')
 }
 if(process.argv.includes('--cinema')){
  const toggle=label=>page.getByLabel(label,{exact:true})
  const choice=name=>page.getByRole('combobox',{name,exact:true})
  const sceneEffects=toggle('Enable scene effects'),camera=toggle('Enable film look')
  const respond=toggle('Surface weather and wind')
  const section=async label=>{
   const summary=page.locator('.director summary').filter({hasText:label})
   if(!await summary.evaluate(el=>el.parentElement.open))await summary.click()
  }
  await btn('Stop').click()
  await section('Lighting and weather')
  await sceneEffects.check()
  await toggle('Animate time of day').uncheck()
  await choice('Weather').selectOption('rain')
  await change('Intensity',.95)
  await change('Duration (s)',.5)
  await respond.check()
  await change('Foliage wind (m/s)',9)
  await section('Cinema camera')
  const capture=async()=>{
   await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))))
   return canvas.screenshot()
  }
  const raw=await capture()
  await camera.check()
  await choice('Lens (mm)').selectOption('50')
  await choice('Color grade').selectOption('amber')
  await change('Exposure (EV)',.5)
  await change('Handheld',.31)
  await change('Distortion',.15)
  await change('Vignette',.36)
  const commit=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'&&
   r.request().postData()?.includes('"grain":0.22'))
  await change('Film grain',.22)
  assert.ok((await commit).ok())
  const graded=await capture()
  await btn('Play motion').click()
  await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)>.48)
  await btn('Pause motion').click()
  const motion=await capture()
  const atmosphere=JSON.parse(await readFile(file,'utf8')).projects[2].atmosphere
  assert.deepEqual(atmosphere.cinema,{enabled:true,lens:50,grade:'amber',ev:.5,handheld:.31,distortion:.15,vignette:.36,grain:.22})
  assert.ok(atmosphere.enabled&&atmosphere.response&&atmosphere.breeze===9&&atmosphere.weather==='rain')
  await page.reload()
  await canvas.waitFor()
  await page.waitForLoadState('networkidle')
  await section('Cinema camera')
  await section('Lighting and weather')
  assert.ok(await camera.isChecked()&&await respond.isChecked())
  assert.equal(await choice('Lens (mm)').inputValue(),'50')
  assert.equal(await input('Foliage wind (m/s)').inputValue(),'9')
  const wet=await frames(.5)
  await respond.uncheck()
  const dry=await frames(.5)
  await camera.uncheck()
  const plain=await frames(.5)
  // Compare decoded pixels. A blank shader, unused switch or metadata-only
  // difference in an exported PNG must fail this check.
  const compare=(a,b)=>page.evaluate(async pair=>{
   const [first,second]=await Promise.all(pair.map(async data=>{
    const png=Uint8Array.from(atob(data),v=>v.charCodeAt(0))
    const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}))
    const {width,height}=bitmap
    const context=new OffscreenCanvas(width,height).getContext('2d')
    context.drawImage(bitmap,0,0)
    bitmap.close()
    return context.getImageData(0,0,width,height)
   }))
   if(first.width!==second.width||first.height!==second.height)throw Error('Mismatched frames')
   let lo=255,hi=0,changed=0
   for(let i=0;i<first.data.length;i+=4){
    const a=first.data,b=second.data
    lo=Math.min(lo,a[i]);hi=Math.max(hi,a[i])
    if(Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2])>5)changed++
   }
   return {range:hi-lo,changed,width:first.width,height:first.height}
  },[a,b].map(bytes=>Buffer.from(bytes).toString('base64')))
  const first='Frame-000001.png',last='Frame-000003.png'
  for(const [name,a,b,threshold] of [
   ['Paused preview',graded,raw,500],['Moving preview',motion,graded,500],
   ['Exported motion',wet[first],wet[last],250],['Exported camera',dry[last],plain[last],250],
   ['Exported surface response',wet[last],dry[last],10]
  ]){
   const {range,changed,width,height}=await compare(a,b)
   console.log(name,width+'×'+height,changed,'pixels changed, red range',range)
   assert.ok(range>30&&changed>threshold,name+' did not change the visible image')
  }
  if(process.env.FORMA_TEST_CINEMA_DIR){
   const dir=process.env.FORMA_TEST_CINEMA_DIR
   await mkdir(dir,{recursive:true})
   for(const [name,data] of Object.entries({raw,graded,motion,movie:wet[last]}))
    await writeFile(join(dir,name+'.png'),data,{flag:'wx'})
  }
  console.log('Verified exposure, lens, film finishing, wet surfaces, wind, playback, PNG export and reopening.')
 }
 if(process.argv.includes('--actions')){
  const select=(name,value)=>page.locator('.choreography').getByRole('combobox',{name,exact:true}).selectOption(value)
  await btn('Stop').click()
  await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input')?.value)===0)
  await page.locator('.instanceRow button[title="Dancer"]').click()
  await open('Motion cleanup')
  await btn('Scan motion').click()
  await btn('Apply suggested fixes').click()
  await btn('Pin left foot').click()
  await change('Pin blend (s)',.06)
  const toggle=page.getByLabel('Apply cleanup',{exact:true})
  await toggle.uncheck()
  await toggle.check()
  await open('Actor behavior')
  await btn('Add idle behavior').click()
  await select('Look at',{label:'Dancer 2'})
  await select('Reaction','surprise')
  await change('Breath',.85)
  await btn('Preview reaction').click()
  await open('Paired actions')
  await btn('Add paired action').click()
  await btn('Preview contact').click()
  await btn('Add paired action').click()
  await select('Gesture','hug')
  await btn('Preview contact').click()
  await page.locator('.instanceRow button[title="Cube"]').click()
  await open('Prop interaction')
  await select('Second carrier',{label:'Dancer 2'})
  await select('Shared grip','carry')
  await btn('Preview handoff').click()
  await select('Shared grip','pass')
  const committed=page.waitForResponse(r=>r.url().endsWith('/api/workspace')&&r.request().method()==='POST'&&
   r.request().postData()?.includes('"span":0.1'))
  await change('Grip spacing (m)',.1)
  await btn('Preview handoff').click()
  assert.ok((await committed).ok())
  await page.waitForLoadState('networkidle')
  const [held,lead,partner]=JSON.parse(await readFile(file,'utf8')).projects[2].instances
  assert.equal(lead.performance.cleanup.enabled,true)
  assert.equal(lead.performance.cleanup.pins[0].blend,.06)
  assert.equal(lead.performance.behavior.breath,.85)
  assert.equal(lead.performance.behavior.targetId,partner.id)
  assert.deepEqual(lead.performance.pairs.map(p=>p.mode),['handshake','hug'])
  assert.equal(held.attachment.transfer.actorId,partner.id)
  assert.equal(held.attachment.transfer.span,.1)
  await page.reload()
  await canvas.waitFor()
  await page.waitForLoadState('networkidle')
  await open('Prop interaction')
  await btn('Preview handoff').click()
  assert.equal(await input('Grip spacing (m)').inputValue(),'0.1')
  console.log('Verified motion scan, reversible foot pins, eyeline, reaction, handshake, hug, transfer, carry and reopening the shared prop.')
 }
 assert.deepEqual(errors,[])
 assert.deepEqual(external,[])
 console.log('Verified clip layering, blending, pose keys, path turns, terrain, hand targets, door hinge, pickup, release and saved links in headless Chromium.')
}catch(error){
 if(page)console.error((await page.locator('body').innerText().catch(()=>'' )).slice(-1600),errors)
 throw error
}finally{
 await browser?.close()
 if(app)await new Promise(resolve=>app.close(resolve))
 await rm(dir,{recursive:true,force:true})
}
