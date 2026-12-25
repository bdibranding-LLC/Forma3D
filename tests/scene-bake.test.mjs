import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {execFile} from 'node:child_process'
import {join,dirname,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {promisify} from 'node:util'
import {unzipSync} from 'fflate'
import {AnimationClip,AnimationMixer,BoxGeometry,Group,Mesh,MeshStandardMaterial,NumberKeyframeTrack,Quaternion,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {defaultPair,defaultTransfer,makeTakeClip} from '../src/choreography.js'
import {scenePackageBlockers} from '../src/scenePackageChecks.js'
import {buildScenePackage} from '../src/scenePackage.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}
const file=kind=>({kind,type:'glb',name:kind+'.glb',key:crypto.randomUUID()+'.glb',enabled:true})
const zero=[0,0,0]
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-5,a+' vs '+b)
const models={loadModel:async()=>new Group().add(new Mesh(new BoxGeometry(.25,.5,.25),new MeshStandardMaterial())),disposeModel(){}}
function add(scene,project,position){
 Object.assign(scene,addInstance(scene,project,position))
 return scene.instances.at(-1)
}

test('frame bake combines a layered walk, pose, path, held prop, hinge and tracked Director views',async t=>{
 const settings={...bodyDefaults,detail:'game'}
 const {root,bones}=rigBody(bodyModel(settings),settings)
 const exporter=new GLTFExporter()
 const staticBody=await exporter.parseAsync(root,{binary:true})
 const walk=await exporter.parseAsync(root,{binary:true,animations:[walkClip(bones,settings.height)]})
 const scene=sceneProject('Performance'),source=character('Actor'),prop=objectProject('Gift')
 source.files=[file('Body')]
 prop.files=[file('Prop')]
 const actor=add(scene,source,[0,0,0]),gift=add(scene,prop,[2,0,0]),door=add(scene,prop,[3,0,0])
 const clip={...makeTakeClip(file('Body'),1),layer:'body',fadeIn:.1,weight:.8}
 actor.performance={clips:[clip],poses:[{joint:'Head',rotation:[0,40,0],time:1}],path:[{time:2,position:[2,0,0],yaw:90}]}
 gift.attachment={mode:'hand',start:.25,end:1.25,actorId:actor.id,side:'Right',angle:0,blend:0,pivot:zero,offset:zero,rotation:zero}
 door.attachment={...gift.attachment,actorId:null,mode:'door',start:0,end:1,angle:90,pivot:[1,0,0]}
 scene.cameraViews=[0,1].map(i=>cameraRecord({position:[i,2,6],target:[0,1,0],quaternion:[0,0,0,1],
  width:1920,height:1080,fov:45+10*i},'Cam '+i))
 scene.director={fps:24,shots:scene.cameraViews.map((view,i)=>({cameraId:view.id,seconds:1,move:i?'cut':'linear',
  focus:0,aperture:2,trackId:actor.id}))}
 const revision=crypto.randomUUID(),read=async key=>key===clip.file.key?walk:staticBody
 const result=await buildScenePackage(scene,{revision,models,read})
 const {manifest}=result
 assert.equal(manifest.baked.frames,48)
 assert.equal(manifest.assets.length,2)
 assert.equal(manifest.assets[0].animations[0].name,'Forma Scene')
 assert.equal(manifest.assets[0].animations[0].duration,2)
 assert.ok(!JSON.stringify(manifest).includes(clip.file.key))
 const [path,held,hinge]=manifest.instances.map(i=>i.components[0].worldKeys)
 assert.equal(path.length,49)
 close(path[24][0],1)
 close(path[24][4],Math.sin(Math.PI/8))
 close(hinge[24][0],4)
 close(hinge[24][2],1)
 close(held[0][0],2)
 assert.deepEqual(held[30],held[47])
 const frames=manifest.baked.cameras
 close(frames[12][0],.5)
 close(frames[12][7],50)
 assert.notEqual(frames[24][4],frames[45][4])
 const zip=unzipSync(new Uint8Array(await result.blob.arrayBuffer()))
 const loaded=await new GLTFLoader().parseAsync(zip[manifest.assets[0].file].buffer,'')
 const mixer=new AnimationMixer(loaded.scene)
 mixer.clipAction(loaded.animations[0]).play()
 mixer.setTime(.5)
 const hand=loaded.scene.getObjectByName('RightHand'),head=loaded.scene.getObjectByName('Head')
 const where=hand.getWorldPosition(new Vector3()).applyQuaternion(new Quaternion().fromArray(path[12],3)).add(new Vector3().fromArray(path[12]))
 assert.ok(where.distanceTo(new Vector3().fromArray(held[12]))<1e-5)
 assert.ok(head.quaternion.angleTo(new Quaternion())>.2)
 assert.ok(loaded.scene.getObjectByName('LeftFoot').quaternion.angleTo(new Quaternion())>.01)
 if(process.env.FORMA_TEST_BLENDER==='1'){
  const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
  const dir=await mkdtemp(join(tmpdir(),'forma-bake-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  for(const [name,bytes] of Object.entries(zip)){
   const filename=join(dir,name)
   await mkdir(dirname(filename),{recursive:true})
   await writeFile(filename,bytes,{flag:'wx'})
  }
  const {stdout}=await promisify(execFile)(blenderExecutable(),[
   '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
   '--python',resolve('tests/scene-bake.py'),'--',dir
  ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
  assert.match(stdout,/BAKED SCENE OK/)
 }
})

test('drive movement, two-actor IK and a handoff bake without sharing unrelated pose data',async()=>{
 const settings={...bodyDefaults,detail:'game'}
 const {root}=rigBody(bodyModel(settings),settings)
 const bytes=await new GLTFExporter().parseAsync(root,{binary:true})
 const scene=sceneProject('Pair'),source=character('Actor'),prop=objectProject('Parcel')
 source.files=[file('Body')]
 prop.files=[file('Prop')]
 const a=add(scene,source,zero),b=add(scene,source,[1,0,1]),gift=add(scene,prop,[1,0,0])
 a.performance={pairs:[{...defaultPair(b.id,0),end:1}]}
 b.performance={drive:[0,2].map(t=>({time:t,position:[0,0,t],yaw:10*t,phase:t,pace:1,crouch:0,air:0}))}
 gift.attachment={mode:'hand',start:1,end:2,actorId:a.id,side:'Right',angle:0,blend:0,pivot:zero,offset:zero,rotation:zero,
  transfer:defaultTransfer(b.id)}
 const {manifest}=await buildScenePackage(scene,{revision:crypto.randomUUID(),models,read:async()=>bytes})
 const [first,second,carried]=manifest.instances.map(i=>i.components[0])
 assert.notEqual(first.assetId,second.assetId)
 assert.equal(manifest.assets.filter(a=>a.animations[0]?.name==='Forma Scene').length,2)
 close(second.worldKeys.at(-1)[2],3)
 assert.ok(carried.worldKeys.at(-1)[2]>2)
 b.enabled=false
 assert.equal(scenePackageBlockers(scene).length,2)
})

test('bakes cancel before writing a partial package and refuse unbounded timelines',async()=>{
 const scene=sceneProject('Door'),p=objectProject('Door')
 p.files=[file('Prop')]
 const item=add(scene,p,[0,0,0])
 item.attachment={mode:'door',start:0,end:2,side:'Right',angle:90,blend:0,pivot:zero,offset:zero,rotation:zero}
 const revision=crypto.randomUUID(),request=new AbortController()
 await assert.rejects(buildScenePackage(scene,{revision,models,signal:request.signal,onSample:()=>request.abort()}),/abort/i)
 item.attachment.end=900000
 await assert.rejects(buildScenePackage(scene,{revision,models}),/Shorten/)
})

test('delayed facial takes and a spinning prop share one clock without a second start offset',async()=>{
 const scene=sceneProject('Take'),p=objectProject('Wheel'),source=character('Face')
 p.files=[{...file('Prop'),objectEdits:{spin:'y'}}]
 source.files=[{...file('Body'),videoMotion:true}]
 const actor=add(scene,source,zero)
 actor.motion={original:structuredClone(source),duration:1,startSeconds:.5,fps:24}
 add(scene,p,[1,0,0])
 const geometry=new BoxGeometry(),positions=geometry.attributes.position
 geometry.morphAttributes.position=[positions.clone().setY(0,.1),positions.clone().setY(1,.1)]
 const mesh=new Mesh(geometry,new MeshStandardMaterial())
 mesh.name='Face'
 mesh.morphTargetDictionary={jawOpen:0,eyeBlinkLeft:1}
 const track=new NumberKeyframeTrack('Face.morphTargetInfluences',[0,1],[0,0,.8,1])
 const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true,animations:[new AnimationClip('Smile',1,[track])]})
 const {manifest,blob}=await buildScenePackage(scene,{revision:crypto.randomUUID(),read:async()=>bytes,models,bakeAnimation:true})
 const zip=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 const [take,wheel]=await Promise.all(manifest.assets.map(a=>new GLTFLoader().parseAsync(zip[a.file].buffer,'')))
 assert.equal(manifest.instances[0].components[0].startSeconds,0)
 assert.equal(manifest.baked.frames,36)
 const weights=take.animations[0].tracks.find(t=>t.name.endsWith('.morphTargetInfluences'))
 assert.deepEqual([...weights.values.slice(24,26)],[0,0])
 close(weights.values[48],.4)
 close(weights.values[49],.5)
 close(weights.values.at(-1),1)
 const spin=wheel.animations[0].tracks.find(t=>t.name.endsWith('.quaternion'))
 close(spin.values.at(-3),Math.sin(Math.PI/4))
})
