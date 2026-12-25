import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,Bone,BoxGeometry,Group,Mesh,MeshStandardMaterial,NumberKeyframeTrack,
 Quaternion,QuaternionKeyframeTrack,Vector3,VectorKeyframeTrack} from 'three'
import {choreographyDuration,makeTakeClip,retainTake,blendAfter,sampleClip,pathAt,
 validChoreography,upsertKey,takeLibrary} from '../src/choreography.js'
import {createChoreography} from '../src/sceneChoreography.js'
import {readTakeClip} from '../src/choreographyClips.js'
import {captureGrip,heldPlacement,point,rotation,solveLimb} from '../src/choreographyRig.js'
import {writeMotionGLB} from '../src/motionGLB.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject,sceneFiles,updateInstance,removeInstance} from '../src/sceneModel.js'
import {scenePlayback,buildSceneInput} from '../src/sceneBuild.js'
import {scenePackageBlockers} from '../src/scenePackageChecks.js'
import {portableContent} from '../src/portableProject.js'

const zero=[0,0,0],unitX=new Vector3(1,0,0),unitY=new Vector3(0,1,0)
const near=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)
const file=(kind='Body')=>({name:'Actor.glb',key:crypto.randomUUID()+'.glb',enabled:true,stage:5,
 type:'glb',kind,position:zero,rotation:zero,scale:1})
function attachment(mode='hand'){
 return {mode,start:1,end:2,angle:90,blend:.1,pivot:zero,rotation:zero,offset:zero,actorId:'actor',side:'Right'}
}
function entriesOf(...entries){
 return new Map(entries.map(e=>[e.item.id,e]))
}
function rig(){
 const root=new Group()
 function bone(parent,name,x=0,y=0,z=0){
  const node=new Bone()
  node.name=name
  node.position.set(x,y,z)
  parent.add(node)
  return node
 }
 const hips=bone(root,'Hips'),head=bone(hips,'Head',0,1.8)
 const arm=bone(hips,'mixamorigRightArm',0,1)
 const elbow=bone(arm,'RightForeArm',.5),hand=bone(elbow,'RightHand',.5)
 const finger=bone(hand,'RightHandIndex1',.08)
 const feet=[-1,1].map(v=>{
  const side=v===1?'Right':'Left'
  const leg=bone(hips,side+'UpperLeg',v*.3,1.09)
  const knee=bone(leg,side+'LowerLeg',0,-.5,.1)
  return bone(knee,side+'Foot',0,-.5,-.1)
 })
 const face=new Group()
 face.name='Face'
 face.morphTargetDictionary={smile:1,blink:0}
 face.morphTargetInfluences=[0,0]
 root.add(face)
 const item={id:'actor',name:'Actor',project:{files:[]}}
 return {root,item,arm,elbow,hand,finger,face,feet,hips,head}
}
function prop(mode){
 return {root:new Group(),item:{name:'Prop',id:'prop',project:{mode:'object'},attachment:attachment(mode)}}
}

test('timeline retains old takes, blends the overlap, trims at speed and ignores disabled items',()=>{
 const body={...file(),videoMotion:true}
 const actor={enabled:true,project:{files:[body]},motion:{duration:2,startSeconds:.5}}
 actor.performance=retainTake(actor)
 const [original]=actor.performance.clips
 assert.equal(retainTake(actor),actor.performance)
 const second=blendAfter(original,{...makeTakeClip(body,4),in:1,rate:2,weight:.8,fadeOut:.25})
 actor.performance.clips.push(second)
 assert.equal(second.start,2.25)
 assert.deepEqual(sampleClip(second,2.375),{time:1.25,weight:.4})
 assert.deepEqual(sampleClip(second,3.625),{time:3.75,weight:.4})
 assert.equal(sampleClip(second,3.9),null)
 assert.equal(choreographyDuration([actor,{...actor,enabled:false,attachment:{end:40}}]),3.75)
 assert.equal(takeLibrary(actor,[actor],[{mode:'scene',instances:[actor]}]).length,1)
 assert.equal(validChoreography(actor),true)
 second.rate=0
 assert.equal(validChoreography(actor),false)
})

test('scene validation, package warnings, asset retention and actor removal cover staged actions',()=>{
 const scene=sceneProject('Stage'),actor=character('Performer'),box=objectProject('Box')
 actor.files=[file()]
 box.files=[file('Prop')]
 for(const p of [actor,box])Object.assign(scene,addInstance(scene,p))
 const [item,object]=scene.instances
 const clip=makeTakeClip({...file(),videoMotion:true},4)
 item.performance={clips:[clip],poses:[{time:4,joint:'Head',rotation:[0,10,0]}],private:'omit'}
 object.attachment={...attachment(),actorId:item.id,end:7}
 assert.equal(scenePlayback(scene).duration,7)
 assert.equal(scenePlayback(scene).supported,false)
 assert.equal(sceneFiles(scene).length,3)
 assert.deepEqual(scenePackageBlockers(scene),[])
 item.enabled=false
 assert.match(scenePackageBlockers(scene,'es')[0].reasons.join(' '),/personaje/)
 item.enabled=true
 assert.throws(()=>buildSceneInput(scene),/scene video/)
 assert.equal(removeInstance(scene,item.id).instances[0].attachment,null)
 assert.throws(()=>updateInstance(scene,item.id,{performance:{path:[{position:zero,time:NaN,yaw:0}]}}),/timeline/)
 const result=portableContent(scene)
 assert.equal(result.files.size,3)
 assert.equal(result.project.instances[0].performance.private,undefined)
 item.enabled=false
 assert.equal(portableContent(scene).project.instances[0].attachment,undefined)
 item.enabled=true
 object.attachment.actorId='missing'
 assert.throws(()=>portableContent(scene),/valid actor/)
})

test('animation-only reader copies channels, preserves facial target order and rejects unsafe bounds',()=>{
 const bin=new Float32Array([0,1,0,0,0,1,2,3,0,1,1,0])
 const json={nodes:[{name:'Hips'},{name:'Face',mesh:0}],meshes:[{extras:{targetNames:['blink','smile']}}],
  buffers:[{}],bufferViews:[{buffer:0,byteLength:bin.byteLength}],
  accessors:[['SCALAR',0,2],['VEC3',8,2],['SCALAR',32,4]].map(([type,byteOffset,count])=>
   ({bufferView:0,type,byteOffset,count,componentType:5126})),
  animations:[{samplers:[{input:0,output:1},{input:0,output:2}],
   channels:[{sampler:0,target:{node:0,path:'translation'}},{sampler:1,target:{node:1,path:'weights'}}]}]}
 const encode=()=>writeMotionGLB(json,[new Uint8Array(bin.buffer)],bin.byteLength)
 const data=encode(),clip=readTakeClip(data)
 new Uint8Array(data).fill(0)
 assert.deepEqual([...clip.tracks[0].createInterpolant().evaluate(.5)],[.5,1,1.5])
 assert.deepEqual(clip.tracks[1].targets,['blink','smile'])
 json.accessors[2].count=1000000000
 assert.throws(()=>readTakeClip(encode()),/compatible/)
})

test('independent body, face, finger and pose layers blend, restore and release their asset once',async()=>{
 const actor=rig(),entries=entriesOf(actor),source=file()
 const turn=new Quaternion().setFromAxisAngle(unitX,Math.PI/2)
 const shapes=new NumberKeyframeTrack('Face.morphTargetInfluences',[0,1],[0,0,1,.5])
 shapes.targets=['smile','blink']
 const animation=new AnimationClip('Saved',1,[
  new VectorKeyframeTrack('Hips.position',[0,1],[0,0,0,2,0,0]),shapes,
  new QuaternionKeyframeTrack('RightHandIndex1.quaternion',[0,1],[0,0,0,1,...turn.toArray()])])
 const clips=['body','hands','face'].map((layer,i)=>({...makeTakeClip(source,1),layer,weight:[.5,1,.25][i]}))
 actor.item.performance={clips,poses:[{time:1,joint:'Head',rotation:[0,90,0]}]}
 let loads=0,signal
 const live=createChoreography({load:async(f,s)=>{loads++;signal=s;return animation}})
 live.apply(entries,0)
 assert.equal(live.pending(),true)
 await new Promise(resolve=>setImmediate(resolve))
 assert.equal(live.ready(),true)
 assert.equal(loads,1)
 for(const t of [1,.5,.5]){
  live.restore()
  live.apply(entries,t)
  near(actor.hips.position.x,t)
  near(actor.head.quaternion.angleTo(new Quaternion()),t*Math.PI/2)
  near(actor.finger.quaternion.angleTo(new Quaternion()),t*Math.PI/2)
  assert.deepEqual(actor.face.morphTargetInfluences,[t*.125,t*.25])
 }
 live.restore()
 assert.equal(actor.hips.position.x,0)
 assert.deepEqual(actor.face.morphTargetInfluences,[0,0])
 assert.equal(actor.finger.quaternion.w,1)
 actor.item.performance=null
 live.apply(entries,1)
 assert.equal(signal.aborted,true)
 live.dispose()
})

test('root motion supports turns, scene offsets and editing the same key at the same time',()=>{
 const path=[{time:2,position:[4,0,0],yaw:180}],actor=rig()
 assert.deepEqual(pathAt(path,1),{position:[2,0,0],yaw:90})
 assert.equal(upsertKey(path,{...path[0],yaw:90}).length,1)
 actor.item.performance={path}
 actor.root.position.set(2,0,3)
 const live=createChoreography()
 live.apply(entriesOf(actor),1)
 assert.deepEqual(actor.root.position.toArray(),[4,0,3])
 near(actor.root.quaternion.angleTo(new Quaternion()),Math.PI/2)
 live.restore()
 assert.deepEqual(actor.root.position.toArray(),[2,0,3])
})

test('two feet contact separate terrain elevations with preserved ankle orientation',()=>{
 const actor=rig(),terrain={item:{id:'ground',project:{mode:'environment'}},root:new Group()}
 const ledge=new Mesh(new BoxGeometry(.45,.2,2),new MeshStandardMaterial())
 ledge.userData.ground=true
 ledge.position.set(.3,.1,0)
 terrain.root.add(ledge)
 actor.item.performance={ground:true}
 const live=createChoreography()
 live.apply(entriesOf(actor,terrain),0)
 near(point(actor.feet[0]).y,.09)
 near(point(actor.feet[1]).y,.29)
 near(rotation(actor.feet[1]).angleTo(new Quaternion()),0)
 live.restore()
 near(point(actor.feet[1]).y,.09)
})

test('reach IK handles aliased arm names, preserves lengths and clamps unreachable targets',()=>{
 const actor=rig(),box=prop('reach'),live=createChoreography()
 box.root.position.set(.5,1,.4)
 live.apply(entriesOf(actor,box),1.5)
 near(point(actor.hand).distanceTo(box.root.position),0)
 near(point(actor.hand).distanceTo(point(actor.elbow)),.5)
 live.restore()
 near(point(actor.hand).x,1)
 assert.equal(solveLimb(actor.arm,actor.elbow,actor.hand,new Vector3(8,1,0),unitY),true)
 near(point(actor.hand).x,1)
})

test('pickup follows the animated hand, release holds the exact sampled frame across arbitrary seeks',()=>{
 const actor=rig(),box=prop('hand'),live=createChoreography(),entries=entriesOf(actor,box)
 actor.item.performance={path:[{time:4,position:[4,0,0],yaw:0}]}
 actor.root.animations=[new AnimationClip('Actor',4,[new VectorKeyframeTrack('Hips.position',[0,4],[0,0,0,0,0,4])])]
 actor.item.motion={duration:4}
 box.root.position.x=-5
 box.item.attachment.offset=[.1,0,0]
 for(const time of [4,.5,1.25,2.5,2]){
  live.restore()
  actor.hips.position.z=time
  live.apply(entries,time)
  near(box.root.position.x,time<1?-5:Math.min(time,2)+1.1)
  near(box.root.position.z,time<1?0:Math.min(time,2))
  near(actor.hips.position.z,time)
 }
 live.dispose()
 near(box.root.position.x,-5)
 near(actor.root.position.x,0)
})

test('a rotating door keeps its scaled hinge fixed and the actor tracks the handle',()=>{
 const actor=rig(),door=prop('door'),live=createChoreography()
 door.root.position.set(.4,1,0)
 door.root.scale.setScalar(2)
 door.item.attachment.pivot=[-.1,0,0]
 door.item.attachment.offset=[.1,0,0]
 live.apply(entriesOf(actor,door),1.5)
 const hinge=door.root.localToWorld(new Vector3(-.1,0,0))
 near(hinge.x,.2)
 near(hinge.z,0)
 near(door.root.quaternion.angleTo(new Quaternion()),Math.PI/4)
 near(point(actor.hand).distanceTo(door.root.localToWorld(new Vector3(.1,0,0))),0)
 live.restore()
 near(door.root.position.x,.4)
})

test('matching a grip preserves original world placement even with centimetre skeleton units',()=>{
 const actor=rig(),hand=actor.hand
 actor.root.scale.setScalar(.01)
 hand.rotation.set(.1,.55,-.04)
 const item={position:[.12,.34,-.08],rotation:[0,72,0]}
 const grip=captureGrip(hand,item),placement=heldPlacement(hand,grip)
 near(placement.position.distanceTo(new Vector3(...item.position)),0)
 near(placement.quaternion.angleTo(new Quaternion().setFromAxisAngle(unitY,72*Math.PI/180)),0)
})
