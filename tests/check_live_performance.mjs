// Opt-in headless UI check. Serve source on loopback with synthetic meshes,
// session, selection and persistence. No user library or settings are opened.
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {AnimationMixer} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {character} from '../src/model.js'
import {checkAsset} from '../server/app.mjs'

const src=resolve(import.meta.dirname,'../src'),cacheDir=resolve(tmpdir(),'forma-live-performance-ui-cache')
const server=await createServer({configFile:false,root:src,cacheDir,publicDir:false,define:{__FORMA_BUILD__:'"test"'},
 optimizeDeps:{entries:['main.jsx'],include:['react','react-dom/client','lucide-react','three','fflate','@mediapipe/tasks-vision']},
 server:{port:0,host:'127.0.0.1',hmr:false,ws:false,fs:{allow:[src,resolve(import.meta.dirname,'../node_modules'),cacheDir]}}})
let browser
try{
 await server.listen()
 const origin='http://127.0.0.1:'+server.httpServer.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1430,height:960}})
 const errors=[],files=new Map()
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(38000)
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 const bodySettings={...bodyDefaults,detail:'game',hair:'crop'}
 const bytes=Buffer.from(await new GLTFExporter().parseAsync(bodyModel(bodySettings),{binary:true}))
 const key=crypto.randomUUID()+'.glb'
 files.set(key,bytes)
 const file={key,name:'Actor.glb',type:'glb',kind:'Body',stage:3,enabled:true,bodySettings,
  generatedBy:'local',size:bytes.length,scale:1,position:[0,0,0],rotation:[0,0,0]}
 const actor={...character('Actor'),stage:3,files:[file]}
 const project=sceneProject('Fixture')
 Object.assign(project,addInstance(project,actor,[0,0,0]))
 let db={version:1,revision:crypto.randomUUID(),projects:[project,actor],current:project.id,versions:{}}
 // Never open actual media devices. The only allowed frames come from
 // the local synthetic character rendered in the preview itself.
 await page.addInitScript(()=>{
  Object.defineProperty(navigator,'mediaDevices',{value:{async getUserMedia(options){
   if(options.audio!==false||!options.video||!window.generated)throw Error('Missing synthetic input.')
   const pic=new Image()
   pic.src=window.generated
   await pic.decode()
   const canvas=document.createElement('canvas')
   canvas.width=pic.width;canvas.height=pic.height
   const context=canvas.getContext('2d')
   const draw=()=>context.drawImage(pic,0,0)
   draw()
   const stream=window.fakeStream=canvas.captureStream(12)
   const timer=setInterval(()=>stream.active?draw():clearInterval(timer),65)
   return stream
  }}})
 })
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname
  if(u.protocol==='blob:')return r.continue()
  if(u.origin!==origin){errors.push('External request');return r.abort()}
  if(path==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>'})
  if(!path.startsWith('/api/'))return r.continue()
  if(path==='/api/session')return r.fulfill({json:{token:'x'.repeat(43)}})
  if(path==='/api/health')return r.fulfill({json:{assets:{template:false,moves:false,hair:false},scope:'fixture',preferences:{language:'en',startup:'last',saveDelay:30000}}})
  if(path==='/api/workspace'){
   if(r.request().method()==='GET')return r.fulfill({json:db})
   const {writeId,...content}=r.request().postDataJSON()
   db={...content,revision:writeId}
   return r.fulfill({json:{ok:true,revision:writeId}})
  }
  if(path==='/api/assets/glb'){
   const key=crypto.randomUUID()+'.glb',bytes=r.request().postDataBuffer()
   checkAsset('glb',bytes)
   files.set(key,bytes)
   return r.fulfill({json:{key}})
  }
  const key=path.split('/').at(-1)
  if(files.has(key))return r.fulfill({body:files.get(key),contentType:key.endsWith('.glb')?'model/gltf-binary':'text/plain'})
  if(path==='/api/recovery')return r.fulfill({json:{items:[]}})
  errors.push('Unexpected endpoint '+path)
  return r.fulfill({status:404,json:{error:'unknown'}})
 })
 const button=name=>page.getByRole('button',{name,exact:true})
 try{
  await page.goto(origin+'/#open=fixture')
  await button('Dialogue to animation').click()
  await button('Choose dialogue audio').waitFor()
  await page.keyboard.press('Escape')
  await button('Live webcam').click()
  const panel=page.locator('.performanceDialog')
  await panel.getByRole('checkbox',{name:'Body',exact:true}).uncheck()
  await panel.getByRole('checkbox',{name:'Hands',exact:true}).uncheck()
  await panel.getByRole('button',{name:'Face close-up'}).click()
  const portrait=await panel.locator('canvas').screenshot()
  await page.evaluate(image=>{window.generated=image},'data:image/png;base64,'+portrait.toString('base64'))
  await button('Start camera').click()
  await button('Record movement').click()
  await page.waitForFunction(()=>parseFloat(document.querySelector('.performanceBody output')?.value)>1.5)
  await button('Stop recording').click()
  await button('Play take').click()
  assert.equal(await page.evaluate(()=>window.fakeStream.active),false)
  await button('Save webcam take').click()
  await panel.waitFor({state:'detached'})
  await page.keyboard.press('Control+s')
  await page.locator('.saveAnnouncement').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
  const take=db.projects[0].instances[0]
  assert.equal(take.motion.webcam,true)
  assert.equal(take.motion.original.files[0].key,key)
  assert.ok(take.motion.channels.face>0)
  const glb=checkAsset('glb',files.get(take.project.files[0].key))
  assert.equal(glb.animations.length,1)
  console.log('Local synthetic camera → tracked face → stop, preview and save GLB passed.')
  await button('Dialogue to animation').click()
  await button('Choose dialogue audio').waitFor()
  await panel.locator('input[type=file]').setInputFiles(resolve(import.meta.dirname,'../examples/Speech-and-expressions.mp4'))
  await panel.getByLabel('Start (s)',{exact:true}).fill('0.25')
  await panel.getByLabel('End (s)',{exact:true}).fill('4.75')
  await button('Analyze speech').click()
  await button('Preview with audio').click()
  await page.waitForFunction(()=>document.querySelector('.performanceBody audio').currentTime>.65)
  await panel.getByRole('button',{name:'Pause',exact:true}).click()
  await panel.getByRole('slider',{name:'Lip movement'}).fill('83')
  await panel.getByRole('slider',{name:'Review take'}).fill('0.5')
  await panel.getByLabel('New cue').selectOption('closed')
  await button('Add at 0.50 s').click()
  await button('Save dialogue take').click()
  await panel.waitFor({state:'detached'})
  await page.keyboard.press('Control+s')
  await page.locator('.saveAnnouncement').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
  const draft=db.projects[0].instances[0]
  assert.equal(draft.motion.dialogue.mouth,83)
  assert.equal(draft.motion.dialogue.cues[0].type,'closed')
  assert.equal(draft.motion.sync.audio,true)
  assert.ok(!JSON.stringify(draft).includes('Speech-and-expressions'))
  assert.deepEqual(draft.motion.trim,{start:.25,end:4.75})
  assert.equal(draft.motion.samples,108)
  assert.equal(checkAsset('glb',files.get(draft.project.files[0].key)).animations.length,1)
  const {scene,animations:[clip]}=await new GLTFLoader().parseAsync(Uint8Array.from(files.get(draft.project.files[0].key)).buffer,'')
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(clip).play()
  let lips,smile
  scene.traverse(m=>{
   if(m.morphTargetDictionary?.jawOpen!=null)lips=m
   if(m.morphTargetDictionary?.mouthSmileLeft!=null)smile=m
  })
  const arm=scene.getObjectByName('RightLowerArm')
  const jaw=[],expressions=[],gesture=[]
  for(let i=0;i<108;i++){
   mixer.setTime(i/24)
   jaw.push(lips.morphTargetInfluences[lips.morphTargetDictionary.jawOpen])
   expressions.push(smile.morphTargetInfluences[smile.morphTargetDictionary.mouthSmileLeft])
   gesture.push(arm.quaternion.x)
  }
  assert.ok(Math.max(...jaw)>.15&&jaw[12]<.01)
  assert.ok(Math.max(...expressions)-Math.min(...expressions)>.05)
  assert.ok(Math.max(...gesture)-Math.min(...gesture)>.02)
  console.log('Speech fixture: 108 frames, minimum and maximum',...[jaw,expressions,gesture].map(v=>[Math.min(...v),Math.max(...v)]))
  await button('Edit dialogue').click()
  await button('Analyze speech').click()
  assert.equal(await panel.getByRole('slider',{name:'Lip movement'}).inputValue(),'83')
  await panel.getByText('0.50 s · Close lips').waitFor()
  await page.keyboard.press('Escape')
  await page.reload()
  await button('Reconnect audio').waitFor()
  await page.locator('.takeSound input[type=file]').setInputFiles(resolve(import.meta.dirname,'../examples/Speech-and-expressions.mp4'))
  await button('Play with audio').waitFor()
  await button('Edit dialogue').click()
  await button('Analyze speech').click()
  await panel.getByText('0.50 s · Close lips').waitFor()
  assert.equal(await panel.getByRole('slider',{name:'Lip movement'}).inputValue(),'83')
  await page.keyboard.press('Escape')
  assert.deepEqual(errors,[])
  console.log('Timed dialogue edits, GLB saving, linked source playback and reconnect after reload passed with supplied speech.')
 }catch(e){
  console.error(errors,await page.locator('body').innerText().then(t=>t.slice(-1600)))
  throw e
 }
}finally{await browser?.close();await server.close()}
