// Run after building the editor. Use an isolated server and a rendered
// fixture so no camera, user files, network service or paid key is involved.
import assert from 'node:assert/strict'
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile,readdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {AnimationMixer,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {createApp,checkAsset} from '../server/app.mjs'
import {bodyModel} from '../src/bodyModel.js'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {modelDigests} from './tracking_models.mjs'
import {requireTrackingFolder} from '../server/tracking.mjs'
import {localVolume} from '../server/studio.mjs'

globalThis.FileReader??=class {
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
const examples=resolve(import.meta.dirname,'../examples')
const videos=process.env.FORMA_TEST_VIDEO_DIR||examples
if(!localVolume(videos))throw Error('Set FORMA_TEST_VIDEO_DIR to an absolute local folder.')
const clips=['Arm-raise.mp4','Expressions-and-fingers.mp4','Speech-and-expressions.mp4']
const installed=await readdir(videos)
const missing=clips.filter(clip=>!installed.includes(clip))
if(missing.length)throw Error('Optional video fixtures missing ('+missing.join(', ')+'). Set FORMA_TEST_VIDEO_DIR or see docs/native-tests.md.')
const dist=process.env.FORMA_TEST_DIST
const assets=await readdir(join(dist||resolve(import.meta.dirname,'../dist'),'assets')).catch(()=>[])
const externalModels=process.env.FORMA_TEST_TRACKING_DIR
if(externalModels)requireTrackingFolder(externalModels)
else if(!Object.keys(modelDigests).every(name=>
 assets.some(file=>file.startsWith(name.slice(0,-5)+'-')&&file.endsWith('.task'))))
 throw Error('Set FORMA_TEST_TRACKING_DIR or build with all three local tracking models. See docs/native-tests.md.')

// Programmatic range fills can snap back to the previous React value.
// Drag the native Chromium thumb and verify the editor's displayed time.
async function seekTimeline(page,seconds){
 const slider=page.getByRole('slider',{name:'Scene time',exact:true})
 await slider.scrollIntoViewIfNeeded()
 const box=await slider.boundingBox()
 assert.ok(box&&box.width>16,'Scene time slider must be visible')
 const {time,duration}=await slider.evaluate(el=>({time:el.valueAsNumber,duration:Number(el.max)}))
 assert.ok(seconds>=0&&seconds<=duration,'Seek must be inside the take')
 const radius=8 // Native Chromium range thumb at 100% zoom.
 const width=box.width-2*radius
 const x=t=>box.x+radius+width*t/duration
 const y=box.y+box.height/2
 await page.mouse.move(x(time),y)
 await page.mouse.down()
 try{await page.mouse.move(x(seconds),y,{steps:4})}
 finally{await page.mouse.up()}
 const tolerance=2*duration/width+.001
 await page.waitForFunction(({seconds,tolerance})=>{
  const input=document.querySelector('.sceneTimeline input')
  const displayed=parseFloat(document.querySelector('.sceneTimeline output')?.textContent)
  return input&&Math.abs(input.valueAsNumber-seconds)<=tolerance&&Math.abs(displayed-seconds)<=tolerance+.005
 },{seconds,tolerance})
 console.log('Verified timeline seek to',seconds,'s at',await slider.inputValue(),'s')
}

const base=await mkdtemp(join(tmpdir(),'forma-video-test-'))
const partial=process.argv.includes('--partial')
const trackingPath=partial?join(base,'trackers'):externalModels
const restore=name=>copyFile(join(externalModels||resolve('src'),name),join(trackingPath,name))
const appErrors=[],external=[],uploads=[]
let browser,app
try{
 if(partial){
  await mkdir(trackingPath)
  await restore('pose_landmarker_lite.task')
  await writeFile(join(trackingPath,'face_landmarker.task'),'unverified')
 }
 await mkdir(join(base,'assets'))
 await writeFile(join(base,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),
  preferences:{localOnly:true,libraryPath:base,quality:partial?'auto':'high',startup:'last'}}))
 const actor=character('Performer'),prop=objectProject('Scout'),scene=sceneProject('Video test')
 const settings={height:1.78,build:1,shoulders:1}
 const bytes=await new GLTFExporter().parseAsync(bodyModel(settings),{binary:true})
 async function asset(name,kind,data){
  const key=crypto.randomUUID()+'.glb'
  await writeFile(join(base,'assets',key),data)
  return {name,key,type:'glb',stage:3,kind,size:data.length,enabled:true,position:[0,0,0],rotation:[0,0,0],scale:1}
 }
 actor.files=[{...await asset('Body.glb','Body',Buffer.from(bytes)),generatedBy:'local',bodySettings:settings}]
 prop.files=[await asset('Scout.glb','Prop',await readFile(join(examples,'Scout.glb')))]
 Object.assign(scene,addInstance(scene,prop,[2,0,0]))
 Object.assign(scene,addInstance(scene,actor))
 const file=join(base,'workspace.json')
 await writeFile(file,JSON.stringify({version:1,revision:crypto.randomUUID(),current:scene.id,projects:[actor,prop,scene]}))
 app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+app.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1440,height:900}})
 page.on('pageerror',e=>appErrors.push(e.message))
 await page.route('**/*',route=>{
  const request=route.request(),url=new URL(request.url())
  if(url.origin!==origin){external.push(url.origin);return route.abort()}
  if(dist&&(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname)))
   return route.fulfill({path:join(dist,url.pathname==='/'?'index.html':url.pathname.slice(1))})
  if(request.method()==='POST'&&!['/api/workspace','/api/session'].includes(url.pathname))uploads.push(url.pathname)
  return route.continue()
 })
 const button=name=>page.getByRole('button',{name,exact:true})
 async function sceneResolution(expected){
  await page.waitForFunction(target=>{
   const canvas=document.querySelector('canvas[aria-label^="3D scene."]')
   return canvas?.clientWidth>0 && Math.abs(canvas.width/canvas.clientWidth-target)<.02
  },expected,{timeout:12000})
 }
 async function checkRig(){
  // The fixture is a locally generated body. On a replacement take,
  // preflight must still inspect that same original before we edit tracks.
  await page.locator('.motionChannels input:enabled').first().waitFor()
  assert.equal(await page.locator('.motionChannels input:checked:enabled').count(),6)
 }
 async function waitForAnimation(){
  const playing=button('Pause motion')
  try{
   await playing.or(page.locator('dialog [role=alert]')).first().waitFor({timeout:110000})
   if(!await playing.isVisible())throw Error('Animation failed in the capture dialog')
  }catch(error){
   console.error('Motion check failed:',(await page.locator('body').innerText()).slice(-1600),appErrors)
   throw error
  }
 }
 const saved=()=>page.getByText('Saved locally',{exact:true}).first().waitFor()
 const items=async()=>JSON.parse(await readFile(file,'utf8')).projects.find(p=>p.id===scene.id).instances
 await page.goto(app.access.launchUrl())
 if(trackingPath){
  await button('Settings').click()
  await page.locator('.settingsNav').getByRole('button',{name:'Assets',exact:true}).click()
  await page.getByLabel('Tracking model folder',{exact:true}).fill(trackingPath)
  await button('Check tracking models').click()
  await page.getByText(partial?'Partial tracking available':'All three verified',{exact:false}).waitFor()
  await button('Save changes').click()
  await page.locator('.settingsSheet').waitFor({state:'hidden'})
  assert.equal(JSON.parse(await readFile(join(base,'settings.json'),'utf8')).preferences.trackingPath,trackingPath)
  assert.deepEqual(uploads.splice(0),['/api/settings/tracking','/api/settings'])
  await page.reload()
  console.log('Verified loading an external local model folder from Settings.')
 }
 if(partial){
  await button('Video to animation').click()
  const channel=name=>page.getByRole('checkbox',{name,exact:true})
  await page.locator('.motionChannels input:enabled').first().waitFor()
  assert.ok(await channel('Body movement').isChecked())
  assert.equal(await page.locator('.motionChannels input:enabled').count(),1)
  assert.ok(await channel('Finger tracking').isDisabled())
  assert.ok(await channel('Lip sync').isDisabled())
  await page.locator('dialog input[type=file]').setInputFiles(join(videos,clips[0]))
  await page.getByLabel('End (s)',{exact:true}).fill('2.5')
  await button('Generate animation').click()
  await page.locator('.motionFilm canvas:not([hidden])').waitFor()
  await page.waitForFunction(()=>{
   const canvas=document.querySelector('.motionFilm canvas:not([hidden])')
   return canvas&&canvas.width<=720&&canvas.height<=540&&document.querySelector('.motionFilm svg line')
  })
  await waitForAnimation()
  await sceneResolution(1)
  await button('Pause motion').click()
  await sceneResolution(1.65)
  console.log('Verified the tracking overlay and automatic resolution at playback and pause.')
  await saved()
  const motion=(await items())[1].motion
  assert.ok(motion.channels.body>10)
  assert.equal(motion.channels.face,undefined)
  assert.equal(motion.channels.Left,undefined)
  await button('Replace animation').click()
  await page.locator('.motionChannels input:enabled').first().waitFor()
  await restore('hand_landmarker.task')
  await button('Check again').click()
  await page.locator('.motionChannels input:enabled').nth(1).waitFor()
  assert.ok(await channel('Finger tracking').isChecked())
  assert.ok(await channel('Facial expressions').isDisabled())
  await restore('face_landmarker.task')
  await button('Check again').click()
  await page.locator('.motionChannels input:enabled').nth(5).waitFor()
  await button('Cancel').click()
  await button('Remove animation').click()
  await saved()
  assert.deepEqual(uploads.splice(0),['/api/settings/tracking','/api/assets/glb',...Array(3).fill('/api/settings/tracking')])
  console.log('Verified body-only capture with a missing hand model, rejected face model and live restoration of both trackers.')
 }
 for(const [label,end,clip] of [['Video to animation','2.5',clips[0]],['Replace animation','4',clips[1]]]){
  const closeup=label==='Replace animation'
  if(closeup)await button('Duplicate').click()
  await button(label).click()
  await checkRig()
  await page.locator('dialog input[type=file]').setInputFiles(join(videos,clip))
  if(closeup)await page.getByRole('checkbox',{name:'Body movement'}).uncheck()
  await page.getByLabel('End (s)',{exact:true}).fill(end)
  await button('Generate animation').click()
  await waitForAnimation()
  console.log('Verified animation playback for',clip)
  await page.locator('.sceneLoading').waitFor({state:'hidden'})
  await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input').value)>.1)
  await button('Pause motion').click()
  await saved()
 }
 const [scout,first,second]=await items()
 assert.deepEqual(scout,scene.instances[0])
 assert.equal(first.motion.duration,2.5)
 assert.equal(second.motion.duration,4)
 assert.equal(second.motion.fps,24)
 assert.equal(second.motion.samples,96)
 assert.equal(second.motion.channels.lips,second.motion.channels.face)
 assert.deepEqual(second.motion.sync,{audio:false,tongue:true})
 assert.ok(first.motion.channels.face>10&&first.motion.channels.Left>10&&first.motion.channels.Right>10)
 assert.ok(second.motion.channels.face>20&&second.motion.channels.Left>20)
 assert.equal(second.motion.channels.Right,0)
 assert.equal(second.motion.channels.body,undefined)
 assert.notEqual(first.project.files[0].key,second.project.files[0].key)
 const glb=await readFile(join(base,'assets',first.project.files[0].key))
 assert.equal(checkAsset('glb',glb).animations[0].name,'Video motion')
 const {scene:root,animations}=await new GLTFLoader().parseAsync(Uint8Array.from(glb).buffer,'')
 const mixer=new AnimationMixer(root)
 mixer.clipAction(animations[0]).play()
 const height=t=>{mixer.setTime(t);return root.getObjectByName('LeftHand').getWorldPosition(new Vector3()).y}
 assert.ok(height(1.4)-height(0)>.25,'The sample should raise the left hand.')
 const detail=await readFile(join(base,'assets',second.project.files[0].key))
 const {scene:actorRoot,animations:[take]}=await new GLTFLoader().parseAsync(Uint8Array.from(detail).buffer,'')
 const replay=new AnimationMixer(actorRoot)
 replay.clipAction(take).play()
 const finger=actorRoot.getObjectByName('LeftHandIndex2')
 const faces=[]
 actorRoot.traverse(m=>{if(m.morphTargetDictionary)faces.push(m)})
 const shapes=['jawOpen','eyeBlinkLeft','mouthSmileLeft','cheekSquintLeft','lipAperture']
 const values=Object.fromEntries(shapes.map(name=>[name,[]]))
 const angles=[]
 replay.setTime(0)
 const start=finger.quaternion.clone()
 for(let i=0;i<second.motion.samples;i++){
  replay.setTime(i/second.motion.fps)
  angles.push(start.angleTo(finger.quaternion))
  for(const name of shapes)values[name].push(Math.max(...faces.map(m=>m.morphTargetInfluences[m.morphTargetDictionary[name]]??0)))
 }
 for(const [k,v] of Object.entries(values))assert.ok(Math.max(...v)-Math.min(...v)>.15,k)
 assert.ok(Math.max(...values.eyeBlinkLeft)>.95,'Blink should reach full closure.')
 assert.ok(Math.max(...values.jawOpen)>.5,'Measured lip separation should open the jaw.')
 assert.ok(values.lipAperture[0]<.02&&Math.max(...values.lipAperture)>.99)
 const teeth=actorRoot.getObjectByName('OralInterior')
 assert.ok(['tongueOut','tongueLeft','tongueRight','tongueUp','tongueDown']
  .every(name=>name in teeth.morphTargetDictionary))
 replay.setTime(3.5)
 assert.ok(teeth.morphTargetInfluences[teeth.morphTargetDictionary.jawOpen]>.4)
 assert.ok(teeth.morphTargetInfluences[teeth.morphTargetDictionary.tongueDown]>.05)
 assert.ok(Math.max(...angles)>.5,'Index finger should visibly curl.')
 await page.addInitScript(()=>{
  const Source=window.Audio
  window.Audio=class extends Source{constructor(...args){super(...args);window.previewAudio=this}}
 })
 await page.reload()
 await button('Play motion').waitFor()
 await seekTimeline(page,1.4)
 await button('Remove animation').click()
 await button('Video to animation').waitFor()
 await saved()
 const restored=await items()
 assert.deepEqual(restored[2].project,second.motion.original)
 assert.deepEqual(restored[1],first)
 await button('Video to animation').click()
 await checkRig()
 await page.locator('dialog input[type=file]').setInputFiles(join(videos,clips[2]))
 for(const name of ['Body movement','Finger tracking'])await page.getByRole('checkbox',{name}).uncheck()
 await page.getByLabel('Start (s)',{exact:true}).fill('0.25')
 await page.getByLabel('End (s)',{exact:true}).fill('4.75')
 await button('Generate animation').click()
 await waitForAnimation()
 await page.locator('.sceneLoading').waitFor({state:'hidden'})
 await button('Pause motion').click()
 await saved()
 const speaking=(await items())[2]
 assert.equal(speaking.motion.samples,108)
 assert.deepEqual(speaking.motion.trim,{start:.25,end:4.75})
 assert.deepEqual(speaking.motion.sync,{audio:true,tongue:true})
 assert.deepEqual(speaking.motion.channels,{face:108,lips:108})
 assert.equal(await page.getByLabel('Model view',{exact:true}).inputValue(),'Face close-up')
 assert.doesNotMatch(await readFile(file,'utf8'),/Speech-and-expressions|blob:/)
 await seekTimeline(page,1.2)
 await button('Play source audio').click()
 await button('Play motion').click()
 // Sample after the UI commits. The next animation frame can be hundreds
 // of milliseconds later under software WebGL with multiple characters.
 await page.waitForFunction(()=>{
  const audio=window.previewAudio,t=Number(document.querySelector('.sceneTimeline input').value)
  return !audio.paused&&!audio.seeking&&t>1.35&&Math.abs(audio.currentTime-t-.25)<.1
 },null,{polling:20})
 await button('Pause motion').click()
 await page.waitForFunction(()=>window.previewAudio.paused)
 const speech=await readFile(join(base,'assets',speaking.project.files[0].key))
 const {scene:speaker,animations:[words]}=await new GLTFLoader().parseAsync(Uint8Array.from(speech).buffer,'')
 const player=new AnimationMixer(speaker)
 player.clipAction(words).play()
 const oral=speaker.getObjectByName('OralInterior')
 const channel=name=>oral.morphTargetInfluences[oral.morphTargetDictionary[name]]
 const frames=Array.from({length:108},(_,i)=>{
  player.setTime(i/24)
  return {jaw:channel('jawOpen'),up:channel('tongueUp'),down:channel('tongueDown')}
 })
 assert.ok(frames.some(f=>f.jaw>.27&&f.down>.15))
 assert.ok(frames.some(f=>f.up>.25&&f.jaw<.27))
 assert.ok(frames.some(f=>!f.jaw&&!f.up&&!f.down))
 const cue=page.getByRole('spinbutton',{name:'Take start (s)',exact:true})
 if(process.argv.includes('--movie')){
  await button('Render movie').click()
  const dialog=page.getByRole('dialog',{name:'Render movie'})
  await dialog.getByRole('combobox',{name:'Size',exact:true}).selectOption('0')
  const end=dialog.getByRole('spinbutton',{name:'End (s)',exact:true})
  await end.fill('.5')
  await end.press('Enter')
  await dialog.getByRole('checkbox',{name:'Include linked dialogue'}).check()
  const [download]=await Promise.all([page.waitForEvent('download',{timeout:90000}),dialog.getByRole('button',{name:/Render and download/}).click()])
  const data=await readFile(await download.path())
  assert.ok(data.includes(Buffer.from('A_OPUS')))
  const result=await page.evaluate(async bytes=>{
   const ctx=new OfflineAudioContext(2,24000,48000)
   const audio=await ctx.decodeAudioData(new Uint8Array(bytes).buffer)
   return {duration:audio.duration,peak:Math.max(...audio.getChannelData(0).map(Math.abs))}
  },Array.from(data))
  assert.ok(Math.abs(result.duration-.5)<.03&&result.peak>0,JSON.stringify(result))
  await button('Close dialog').click()
  console.log('Decoded rendered WebM dialogue from the explicitly linked trimmed speech fixture.',result)
 }
 await cue.fill('2.5')
 await cue.press('Enter')
 await page.waitForFunction(()=>Number(document.querySelector('.sceneTimeline input').max)===7)
 await saved()
 assert.equal((await items())[2].motion.startSeconds,2.5)
 await page.reload()
 await button('Play motion').waitFor()
 assert.equal(await button('Play source audio').count(),0)
 assert.equal(await cue.inputValue(),'2.5')
 assert.equal(await page.locator('.sceneTimeline input').getAttribute('max'),'7')
 await button('Reconnect audio').waitFor()
 await page.locator('.takeSound input[type=file]').setInputFiles(join(videos,clips[2]))
 await button('Play with audio').click()
 await page.waitForFunction(()=>{
  const audio=window.previewAudio,t=Number(document.querySelector('.sceneTimeline input').value)
  return audio&&!audio.paused&&!audio.seeking&&t>2.65&&t<7&&Math.abs(audio.currentTime-(t-2.5+.25))<.1
 },null,{polling:20})
 await button('Pause motion').click()
 await page.waitForFunction(()=>window.previewAudio.paused)
 await seekTimeline(page,1.2)
 await button('Play motion').click()
 await page.waitForFunction(()=>{
  const t=Number(document.querySelector('.sceneTimeline input').value)
  return t>1.25&&t<2.5&&window.previewAudio.paused
 },null,{polling:20})
 await button('Pause motion').click()
 assert.doesNotMatch(await readFile(file,'utf8'),/Speech-and-expressions|blob:/)
 assert.deepEqual(uploads,Array.from({length:3},()=>trackingPath?['/api/settings/tracking','/api/assets/glb']:['/api/assets/glb']).flat())
 assert.deepEqual(external,[])
 assert.deepEqual(appErrors,[])
 console.log('Verified offline takes, blinks, smile, jaw, finger curl, tongue, trimmed and reconnected audio, staggered starts, close-up, reload and restoration.')
}finally{
 await browser?.close()
 if(app?.listening)await new Promise(resolve=>app.close(resolve))
 await rm(base,{recursive:true,force:true})
}
