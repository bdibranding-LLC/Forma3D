import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {AnimationClip,Bone,BoxGeometry,BufferAttribute,Mesh,NumberKeyframeTrack,Skeleton,SkinnedMesh,VectorKeyframeTrack} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {buildScene,buildSceneInput} from '../src/sceneBuild.js'
import {buildSceneJob} from '../server/app.mjs'

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-take-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const scene=sceneProject('Dialogue')
 const rig=crypto.randomUUID()+'.glb',face=crypto.randomUUID()+'.glb'
 for(const [name,key,startSeconds] of [['First',rig,0],['Second',rig,1.25],['Close-up',face,2.55]]){
  const actor=character(name)
  actor.files=[{key,type:'glb',kind:'Body',name:'Actor',enabled:true,scale:1,position:[0,0,0],rotation:[0,0,0],videoMotion:true}]
  Object.assign(scene,addInstance(scene,actor))
  scene.instances.at(-1).motion={duration:1,fps:12,startSeconds,trim:{start:2,end:3}}
 }
 for(const key of [rig,face])await writeFile(join(dir,key),'')
 return {dir,scene,rig,face}
}

test('Blender copies pass placement times only for delayed takes and reject unsupported delays',async t=>{
 const {scene,dir}=await fixture(t)
 await assert.rejects(buildScene(scene,undefined,async()=>({sceneMode:true})),/Restart Forma/)
 const input=buildSceneInput(scene)
 const checked=()=>buildSceneJob(input,dir,{assets:{}})
 assert.deepEqual(checked().instances.map(i=>i.startSeconds),[undefined,1.25,2.55])
 assert.doesNotMatch(JSON.stringify(input),/trim/)
 assert.ok(buildSceneInput(scene,{}).instances.every(i=>!('startSeconds' in i)))
 const item=input.instances[1]
 for(const startSeconds of [-1,'1',true,null,NaN,Infinity,1048574/30]){
  item.startSeconds=startSeconds
  assert.throws(checked,{status:400})
 }
 item.startSeconds=1
 input.render={}
 assert.throws(checked,/video takes/)
 delete input.render
 item.project.parts[0].walkCycle=true
 assert.throws(checked,/video takes/)
 item.project.parts[0].walkCycle=false
 item.project.parts[0].kind='Prop'
 assert.throws(checked,/video takes/)
})

async function animatedGLB(body){
 const g=new BoxGeometry(),count=g.attributes.position.count
 const shape=g.attributes.position.clone()
 shape.setX(0,1)
 g.morphAttributes.position=[shape]
 const mesh=body?new SkinnedMesh(g):new Mesh(g)
 mesh.name='Face'
 const tracks=[new NumberKeyframeTrack('Face.morphTargetInfluences[0]',[0,1],[0,1])]
 if(body){
  g.setAttribute('skinIndex',new BufferAttribute(new Uint16Array(count*4),4))
  g.setAttribute('skinWeight',new BufferAttribute(Float32Array.from({length:count*4},(_,i)=>i%4===0?1:0),4))
  const bone=new Bone()
  bone.name='Hips'
  mesh.add(bone)
  mesh.bind(new Skeleton([bone]))
  tracks.push(new VectorKeyframeTrack('Hips.position',[0,1],[0,0,0,0,1,0]))
 }
 return new GLTFExporter().parseAsync(mesh,{binary:true,animations:[new AnimationClip('Video motion',1,tracks)]})
}

if(process.env.FORMA_TEST_BLENDER==='1')test('Blender reopens independent fractional rig and face offsets, holds and timeline bounds',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const {dir,scene,rig,face}=await fixture(t)
 await writeFile(join(dir,rig),new Uint8Array(await animatedGLB(true)))
 await writeFile(join(dir,face),new Uint8Array(await animatedGLB(false)))
 const path=join(dir,'job.json')
 const job=buildSceneJob(buildSceneInput(scene),dir,{assets:{}})
 await writeFile(path,JSON.stringify({...job,output:join(dir,'takes.blend')}))
 const {stdout}=await promisify(execFile)(blenderExecutable(),[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/scene-take-export.py'),'--',path
 ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
 assert.match(stdout,/SCENE TAKES OK/)
})
