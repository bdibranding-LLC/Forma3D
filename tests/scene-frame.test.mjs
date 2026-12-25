import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {execFile} from 'node:child_process'
import {promisify} from 'node:util'
import {scenePlayback,buildSceneInput} from '../src/sceneBuild.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {character} from '../src/model.js'
import {defaultLighting,renderSettings} from '../src/renderSettings.js'
import {checkRender,buildSceneJob} from '../server/app.mjs'

const camera={width:800,height:600,position:[0,1,4],target:[0,1,0],quaternion:[0,0,0,1],fov:35}
const frame=seconds=>({...camera,playback:{supported:true,playing:false,seconds}})
const spec=seconds=>renderSettings(frame(seconds),defaultLighting,'preview',true)

function fixture(){
 const scene=sceneProject('Demo'),walker=character('Walker'),rotor=objectProject('Rotor')
 const file={enabled:true,scale:1,position:[0,0,0],rotation:[0,0,0]}
 walker.files=[{...file,name:'Walk',kind:'Body',key:crypto.randomUUID()+'.glb',type:'glb',walkCycle:true}]
 rotor.files=[{...file,name:'Blade',kind:'Prop',key:crypto.randomUUID()+'.obj',type:'obj',objectEdits:{spin:'y'}}]
 Object.assign(scene,addInstance(scene,walker))
 Object.assign(scene,addInstance(scene,rotor,[.8,1,0]))
 return scene
}

test('only supported, paused scenes opt into a bounded time. Start remains the default',()=>{
 const start=renderSettings(frame(.55),defaultLighting,'preview')
 assert.deepEqual(start,renderSettings(camera,defaultLighting,'preview'))
 assert.deepEqual(checkRender(start,true),start)
 assert.throws(()=>checkRender(spec(.55)),/scene time/)
 for(const seconds of [0,.55,6,66])assert.equal(checkRender(spec(seconds),true).sceneTime,seconds)
 for(const seconds of [-1,66.001,NaN,null,'1',true,Infinity]){
  assert.throws(()=>spec(seconds),/Pause/)
  assert.throws(()=>checkRender({...start,sceneTime:seconds},true),/scene time/)
 }
 for(const playback of [undefined,{supported:true,seconds:0,playing:true},{supported:false,seconds:1}]){
  assert.throws(()=>renderSettings({...camera,playback},defaultLighting,'preview',true),/Pause/)
 }
})

test('only visible loops share the scene clock and video takes keep their own timing',()=>{
 const scene=fixture()
 const [walker,rotor]=scene.instances
 assert.deepEqual(scenePlayback(scene),{supported:true,duration:66,fps:60})
 assert.equal(buildSceneInput(scene,spec(6.5)).render.sceneTime,6.5)
 rotor.enabled=false
 assert.equal(scenePlayback(scene).duration,1.1)
 assert.throws(()=>buildSceneInput(scene,spec(2)),/Pause/)
 walker.project.files[0].rigSource='brandon'
 assert.deepEqual(scenePlayback(scene),{supported:true,duration:3.3,fps:30})
 walker.enabled=false
 assert.equal(scenePlayback(scene).supported,false)
 rotor.enabled=true
 assert.equal(scenePlayback(scene).duration,6)
 walker.enabled=true
 walker.motion={duration:2.5,fps:24}
 assert.deepEqual(scenePlayback(scene),{duration:2.5,fps:24,supported:false})
 assert.throws(()=>buildSceneInput(scene,spec(.5)),/Pause/)
})

async function directory(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-frame-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 return dir
}

test('validated scene jobs identify walks separately from ordinary imported GLBs',async t=>{
 const dir=await directory(t)
 const input=buildSceneInput(fixture(),spec(1.5))
 for(const {project} of input.instances)await writeFile(join(dir,project.parts[0].key),'')
 const job=buildSceneJob(input,dir,{assets:{}})
 assert.equal(job.instances[0].project.parts[0].walkCycle,true)
 assert.equal(job.instances[1].project.parts[0].walkCycle,undefined)
 input.instances[0].project.parts[0].walkCycle='true'
 assert.throws(()=>buildSceneJob(input,dir,{assets:{}}),/walk setting/)
})

if(process.env.FORMA_TEST_BLENDER==='1')test('Blender stills match the viewport rig and spin at start and two paused times',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 const {bodyModel}=await import('../src/bodyModel.js')
 const {rigBody}=await import('../src/bodyRig.js')
 const {walkClip}=await import('../src/bodyWalk.js')
 const {walkPlayback}=await import('../src/walkPlayback.js')
 const {GLTFExporter}=await import('three/addons/exporters/GLTFExporter.js')
 const {Vector3,VectorKeyframeTrack}=await import('three')
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const dir=await directory(t),scene=fixture()
 const settings={height:1.78,build:1,shoulders:1,detail:'game'}
 const longer=structuredClone(scene.instances[0].project)
 longer.id=crypto.randomUUID()
 longer.name='Longer walk'
 longer.files[0].key=crypto.randomUUID()+'.glb'
 longer.files[0].rigSource='brandon'
 Object.assign(scene,addInstance(scene,longer,[-.85,0,0]))
 const hands=structuredClone(scene.instances[0].project)
 hands.id=crypto.randomUUID()
 hands.name='Hand keys'
 hands.files[0].key=crypto.randomUUID()+'.glb'
 hands.files[0].armMotion={body:'idle',hands:{Left:{gesture:'point'},Right:{gesture:'wave'}}}
 Object.assign(scene,addInstance(scene,hands,[-1.6,0,0]))
 const rotor=join(dir,scene.instances[1].project.files[0].key)
 await writeFile(rotor,'v 0.4 0 0\nv 0 0.2 0\nv 0 0 0.1\nf 1 2 3\n')
 const actors=await Promise.all(scene.instances.filter(i=>i.project.mode!=='object').map(async item=>{
  const {root,bones}=rigBody(bodyModel(settings),settings)
  const file=item.project.files[0]
  if(file.armMotion){
   const {animateArms}=await import('../src/armClip.js')
   const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
   const bind=await new GLTFExporter().parseAsync(root.children,{binary:true})
   const bytes=animateArms(bind,file.armMotion)
   await writeFile(join(dir,file.key),new Uint8Array(bytes))
   const {scene:model,animations}=await new GLTFLoader().parseAsync(bytes,'')
   model.animations=animations
   const skin=model.getObjectByProperty('isSkinnedMesh',true).skeleton
   return {item,bones:Object.fromEntries(skin.bones.map(b=>[b.name,b])),player:walkPlayback(model)}
  }
  const clip=walkClip(bones,settings.height)
  if(file.rigSource==='brandon'){
   // Exercise a second period and animated parent with synthetic geometry.
   clip.name='walk_forward_in_place'
   for(const track of clip.tracks)track.scale(3)
   clip.tracks.push(new VectorKeyframeTrack('Forma.position',[0,1.65,3.3],[0,0,0, 0,.04,0, 0,0,0]))
   clip.resetDuration()
  }
  root.animations=[clip]
  const bytes=await new GLTFExporter().parseAsync(root,{binary:true,animations:root.animations})
  await writeFile(join(dir,file.key),new Uint8Array(bytes))
  return {item,bones,player:walkPlayback(root)}
 }))
 const checks=[undefined,.275,1.65].map(seconds=>{
  const poses={}
  for(const {item,bones,player} of actors){
   player.seek((seconds??0)%player.duration)
   const offset=new Vector3(...item.position)
   const joints=['LeftFoot','RightFoot','LeftHand','RightHand','Hips']
   if(item.project.files[0].armMotion)joints.push('LeftHandIndex3','LeftHandThumb2','RightHandPinky3','RightHandRing2')
   poses[item.name]=Object.fromEntries(joints.map(name=>
    [name,bones[name].getWorldPosition(new Vector3()).add(offset).toArray()]))
  }
  const render=seconds===undefined?renderSettings(frame(.275),defaultLighting,'preview'):spec(seconds)
  const job=buildSceneJob(buildSceneInput(scene,render),dir,{assets:{}})
  return {poses,job:{...job,render:checkRender(render,true)}}
 })
 for(const {player} of actors)player.dispose()
 const path=join(dir,'checks.json')
 await writeFile(path,JSON.stringify(checks))
 const {stdout}=await promisify(execFile)(blenderExecutable(),[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/scene-frame.py'),'--',path
 ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),FORMA_DEVICE:'cpu',TEMP:dir,TMP:dir}})
 assert.match(stdout,/SCENE FRAME OK/)
})
