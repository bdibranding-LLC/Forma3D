import test from 'node:test'
import assert from 'node:assert/strict'
import {captureVideo,finishCapture,poseFrame} from '../src/videoCapture.js'
import {character} from '../src/model.js'
import {sceneProject,addInstance,duplicateInstance,sceneFiles,refreshInstance,updateInstance} from '../src/sceneModel.js'
import {animatedCopy,clearMotion,motionTarget} from '../src/sceneMotion.js'
import {buildSceneInput} from '../src/sceneBuild.js'
import {editProject,travel,activeProject} from '../src/versions.js'

function detection(){
 const image=Array.from({length:33},()=>({x:.4,y:.5,visibility:1}))
 const world=Array.from({length:33},()=>({x:1,y:2,z:3,visibility:.8}))
 world[23].x=.75
 world[24].x=1.25
 Object.assign(world[15],{x:1.5,y:1,z:2.5})
 return {landmarks:[image],worldLandmarks:[world]}
}

test('tracking uses hip-relative metres and preserves anatomical sides and confidence',()=>{
 const result=detection(),points=poseFrame(result)
 assert.deepEqual(points[15],[.5,1,.5,.8])
 assert.equal(points[23][0],-.25)
 assert.equal(points[24][0],.25)
 assert.equal(result.worldLandmarks[0][15].y,1)
 assert.equal(poseFrame({}),null)
 result.landmarks[0][23].visibility=.1
 assert.equal(poseFrame(result),null)
 const broken=detection()
 broken.worldLandmarks[0][4].z=Infinity
 assert.equal(poseFrame(broken),null)
})

test('short gaps are interpolated at source time, endpoints are held, and long losses fail',()=>{
 const p=poseFrame(detection()),q=structuredClone(p)
 q[15][1]=2
 const take=finishCapture([null,p,p,p,null,q,q,q,null],.75)
 assert.equal(take.tracked,6)
 assert.equal(take.frames.length,9)
 assert.equal(take.frames[4][15][1],1.5)
 assert.deepEqual(take.frames.at(-1),q)
 assert.deepEqual(take.frames[0],p)
 assert.throws(()=>finishCapture([null,null,null],.5),/track/)
 assert.throws(()=>finishCapture([p,null,null,null,q,q],.5),/track/)
 assert.throws(()=>finishCapture([...Array(30).fill(p),...Array(10).fill(null),q],3.4),/track/)
})

test('an invalid trim or cancelled video never starts the tracker',async()=>{
 const video={duration:45,videoWidth:540,videoHeight:960,pause(){}}
 for(const [start,end] of [[-1,1],[0,31],[2,1],[0,.35],[44,46]])
  await assert.rejects(captureVideo({video,start,end}),/0.5 and 30/)
 await assert.rejects(captureVideo({video,start:0,end:1,signal:AbortSignal.abort()}),{name:'AbortError'})
})

function body(name){
 return {name,key:crypto.randomUUID()+'.glb',type:'glb',kind:'Body',stage:3,enabled:true,
  position:[.1,.2,0],rotation:[0,27,0],scale:1.22}
}
const take={frames:Array(12).fill(poseFrame(detection())),duration:1,fps:12,tracked:11}
test('scene animation affects one copy, survives save, exports, duplicates, replaces and restores',()=>{
 const actor=character('Avery'),scene=sceneProject('Take one')
 const original=body('Avery.glb'),clothes={...body('Separate.glb'),kind:'Top'}
 actor.files=[original,clothes]
 Object.assign(scene,addInstance(scene,actor,[1,2,3]))
 Object.assign(scene,addInstance(scene,actor,[4,5,6]))
 const item=scene.instances[0],asset=body('Performance.glb')
 assert.match(motionTarget(item.project).hint,/separate/)
 const patch=animatedCopy(item,{...asset,scale:1,rotation:[0,0,0]},take)
 const db={current:scene.id,projects:[scene,actor]}
 const changed=editProject(db,scene.id,updateInstance(scene,item.id,patch),1)
 assert.deepEqual(activeProject(travel(changed)),scene)
 const saved=JSON.parse(JSON.stringify(activeProject(changed)))
 const [first,second]=saved.instances
 assert.deepEqual(second.project,item.project)
 assert.deepEqual(actor.files,[original,clothes])
 assert.equal(first.motion.samples,12)
 assert.equal('frames' in first.motion,false)
 assert.equal(first.project.files[0].videoMotion,true)
 assert.deepEqual(sceneFiles(saved).map(f=>f.key),[asset.key,original.key,clothes.key])
 const built=buildSceneInput(saved).instances
 assert.deepEqual(built[0].position,[1,2,3])
 assert.deepEqual(built[0].project.parts.map(f=>f.key),[asset.key])
 assert.deepEqual(built[0].project.parts[0].rotation,original.rotation)
 assert.equal(built[0].project.parts[0].scale,original.scale)
 assert.deepEqual(built[1].project.parts.map(f=>f.key),[original.key,clothes.key])
 assert.throws(()=>refreshInstance(saved,first.id,actor),/Remove the animation/)
 const duplicate=duplicateInstance(saved,first.id).instances.at(-1)
 const replaced=animatedCopy(duplicate,body('Later.glb'),take)
 assert.notEqual(replaced.project.files[0].key,asset.key)
 assert.deepEqual(clearMotion(replaced).project,item.project)
 assert.equal(first.project.files[0].key,asset.key)
})

test('studio bindings export as a portable animated body and keep the original look for removal',()=>{
 const actor=character('Taylor','brandon'),scene=sceneProject('Studio')
 actor.hair=3
 const item=addInstance(scene,actor).instances[0]
 assert.ok(motionTarget(item.project).studio)
 assert.equal(motionTarget(scene),null)
 assert.equal(motionTarget({mode:'object'}),null)
 assert.equal(motionTarget({mode:'environment'}),null)
 assert.ok(motionTarget({source:'import',files:[{...body('plain'),type:'obj'}]}).error)
 const changed=animatedCopy(item,body('Take.glb'),take)
 assert.equal(changed.project.source,'import')
 assert.equal(changed.project.hair,0)
 assert.deepEqual(clearMotion(changed).project,item.project)
})
