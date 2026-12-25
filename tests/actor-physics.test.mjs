import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,Bone,BoxGeometry,Group,Mesh,MeshStandardMaterial,PlaneGeometry,Quaternion,SkinnedMesh,Skeleton,Uint16BufferAttribute,Float32BufferAttribute,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {unzipSync} from 'fflate'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {character} from '../src/model.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {portableContent} from '../src/portableProject.js'
import {copyPerformanceActions,defaultPhysics,hasChoreography,validChoreography} from '../src/choreography.js'
import {createChoreography} from '../src/sceneChoreography.js'
import {point,rotation} from '../src/choreographyRig.js'
import {defaultDynamics} from '../src/director.js'
import {sceneDynamics} from '../src/sceneDynamics.js'

const zero=[0,0,0]
const near=(a,b,eps=1e-5)=>assert.ok(Math.abs(a-b)<eps,a+' vs '+b)
function rig(){
 const root=new Group()
 function bone(parent,name,x,y,z){
  const b=new Bone()
  b.name=name
  b.position.set(x,y,z)
  parent.add(b)
  return b
 }
 const hips=bone(root,'Hips',0,.91,0)
 const waist=bone(hips,'Spine',0,.15,0)
 const chest=bone(waist,'Chest',0,.23,0)
 const feet=[1,-1].map(sign=>{
  const side=sign===1?'Left':'Right'
  const leg=bone(hips,side+'UpperLeg',sign*.09,0,0)
  const knee=bone(leg,side+'LowerLeg',0,-.41,.03)
  return bone(knee,side+'Foot',0,-.41,-.03)
 })
 const arm=bone(chest,'LeftUpperArm',.2,.1,0),elbow=bone(arm,'LeftLowerArm',0,-.31,0)
 const hand=bone(elbow,'LeftHand',0,-.28,0)
 const item={id:'actor',position:zero,rotation:zero,scale:1,project:{files:[]},performance:{physics:defaultPhysics(),ankleHeight:.09}}
 return {item,root,hips,feet,arm,elbow,hand}
}
const entries=(...objects)=>new Map(objects.map(e=>[e.item.id,e]))
const drive=t=>({time:t,phase:t,position:[0,0,t*1.28],yaw:0,pace:1,crouch:0,air:0})

test('actor physics is opt-in, range checked and preserved in portable projects',()=>{
 const {item}=rig(),copy={performance:{}}
 assert.ok(hasChoreography(item))
 assert.ok(validChoreography(item))
 item.performance.physics.private=true
 copyPerformanceActions(item,copy,[],false)
 assert.deepEqual(copy.performance.physics,defaultPhysics())
 item.performance.physics.plant=1.2
 assert.equal(validChoreography(item),false)
 item.performance.physics={...defaultPhysics(),enabled:false}
 assert.equal(hasChoreography(item),false)
})

test('foot stays planted through a driven stance and direct seeking matches playback',()=>{
 const actor=rig(),live=createChoreography(),scene=entries(actor)
 actor.item.performance.drive=[0,1].map(drive)
 const sample=t=>{
  live.restore()
  live.apply(scene,t)
  return point(actor.feet[0])
 }
 const a=sample(.38),b=sample(.59)
 near(a.distanceTo(b),0)
 near(a.y,.09)
 assert.ok(actor.hips.position.x>.005)
 sample(.9)
 near(sample(.38).distanceTo(a),0)
 live.dispose()
 near(actor.hips.position.x,0)
 near(point(actor.feet[0]).z,0)
})

test('jump landing compresses both knees without raising the ankles or permanently editing the pose',()=>{
 const actor=rig(),live=createChoreography(),scene=entries(actor)
 actor.item.performance.drive=[0,.8,1,1.5].map(t=>({...drive(0),time:t,pace:0,air:t===.8?.75:0,position:[0,t===.8?.42:0,0]}))
 live.apply(scene,.8)
 assert.ok(point(actor.feet[0]).y>.4)
 live.restore()
 live.apply(scene,1.06)
 const landed=point(actor.hips).y
 near(point(actor.feet[0]).y,.09)
 live.restore()
 live.apply(scene,1.5)
 assert.ok(point(actor.hips).y>landed+.035)
 live.dispose()
 near(point(actor.hips).y,.91)
})

test('slow movement releases the previous anchor before a new strike',()=>{
 const actor=rig(),live=createChoreography(),scene=entries(actor)
 actor.item.performance.drive=[0,1].map(t=>({...drive(t),pace:.55}))
 live.apply(scene,.24999)
 const prior=point(actor.feet[0])
 live.restore()
 live.apply(scene,.25001)
 assert.ok(point(actor.feet[0]).distanceTo(prior)<.001)
 live.dispose()
})

test('a direction change banks the spine while constant speed and a later hold return it upright',()=>{
 const actor=rig(),live=createChoreography(),scene=entries(actor)
 actor.item.performance.drive=[0,.5,1].map(t=>({...drive(t),position:[Math.max(0,t-.5),0,Math.min(.5,t)]}))
 const lean=t=>{
  live.restore()
  live.apply(scene,t)
  return new Vector3(0,1,0).applyQuaternion(actor.root.getObjectByName('Spine').quaternion).x
 }
 near(lean(.45),0)
 assert.ok(lean(.61)>.05)
 near(lean(1.5),0)
 live.dispose()
})

test('foot orientation follows ramp pitch and stays independent of the actor scale',()=>{
 const actor=rig(),live=createChoreography()
 const ground=new Mesh(new PlaneGeometry(8,8),new MeshStandardMaterial())
 ground.userData.ground=true
 ground.rotation.x=-Math.PI/2+.17
 const terrain={item:{id:'ground',project:{mode:'environment'}},root:new Group().add(ground)}
 actor.root.scale.setScalar(2)
 actor.item.performance.physics.slope=1
 live.apply(entries(actor,terrain),.25)
 near(rotation(actor.feet[0]).angleTo(new Quaternion()),.17,1e-4)
 near(point(actor.feet[0]).y,.18)
 live.dispose()
})

test('bending a joint adds reversible muscle volume without moving hand or elbow targets',()=>{
 const actor=rig(),live=createChoreography()
 actor.elbow.rotation.x=-1.3
 const before=[actor.elbow,actor.hand].map(point)
 live.apply(entries(actor),.5)
 assert.ok(actor.arm.scale.x>1.01)
 for(const [i,node] of [actor.elbow,actor.hand].entries()){
  const after=point(node).sub(point(actor.hips))
  near(after.distanceTo(before[i].clone().sub(new Vector3(0,.91,0))),0)
 }
 live.dispose()
 near(actor.arm.scale.x,1)
 near(actor.elbow.scale.x,1)
 near(point(actor.hand).distanceTo(before[1]),0)
})

test('a flex mask pins hair roots, the guide callback exposes the applied offsets, and cleanup restores the original',()=>{
 const actor=rig(),base=new BoxGeometry(.1,.2,.1)
 const flex=base.attributes.position.clone()
 // A short, explicit per-vertex mask deliberately overrides root height.
 const mask=new Float32Array(flex.count)
 mask[0]=1
 base.setAttribute('_forma_flex',new flex.constructor(mask,1))
 const mesh=new Mesh(base,new MeshStandardMaterial({name:'Hair'}))
 actor.root.add(mesh)
 const writes=[]
 const dynamics=sceneDynamics((...record)=>writes.push(record))
 dynamics.apply(entries(actor),0,{...defaultDynamics,enabled:true},()=>{})
 assert.equal(writes.length,1)
 assert.equal(writes[0][0],mesh)
 assert.equal(writes[0][2].length,8)
 assert.equal(writes[0][3],actor)
 assert.ok(mesh.geometry.attributes.position.getY(0)<flex.getY(0))
 for(let i=1;i<flex.count;i++)near(mesh.geometry.attributes.position.getY(i),flex.getY(i))
 dynamics.clear()
 assert.equal(mesh.geometry,base)
})

test('sleeves resolve contact against moving arm segments in a transformed bind pose',()=>{
 const actor=rig(),base=new BoxGeometry(.002,.1,.002)
 base.translate(.2,1.24,.037)
 const n=base.attributes.position.count
 base.setAttribute('skinIndex',new Uint16BufferAttribute(new Uint16Array(4*n),4))
 base.setAttribute('skinWeight',new Float32BufferAttribute(Float32Array.from({length:4*n},(_,i)=>+(i%4===0)),4))
 const shirt=new SkinnedMesh(base,new MeshStandardMaterial({name:'Sleeve'}))
 actor.root.add(shirt)
 actor.root.updateMatrixWorld(true)
 shirt.bind(new Skeleton([actor.arm]))
 actor.root.rotation.y=.64
 actor.root.scale.setScalar(1.8)
 actor.root.position.set(-2,.4,.5)
 actor.arm.rotation.x=.53
 const dynamics=sceneDynamics(),scene=entries(actor)
 const simulate=collisions=>dynamics.apply(scene,.25,{...defaultDynamics,enabled:true,wind:0,gravity:0,collisions},()=>{})
 simulate(false)
 near(shirt.geometry.attributes.position.getZ(2),base.attributes.position.getZ(2))
 dynamics.clear()
 simulate(true)
 assert.ok(shirt.geometry.attributes.position.getZ(2)>.044)
 near(shirt.geometry.attributes.position.getZ(0),base.attributes.position.getZ(0))
 dynamics.clear()
 assert.equal(shirt.geometry,base)
})

test('a single material GLB primitive leaves unused position rows untouched',()=>{
 const actor=rig(),base=new BoxGeometry(.2,.2,.2)
 base.setIndex([0,1,2,2,1,3])
 const cloth=new Mesh(base,new MeshStandardMaterial({name:'Sleeve'}))
 actor.root.add(cloth)
 const dynamics=sceneDynamics()
 dynamics.apply(entries(actor),0,{...defaultDynamics,enabled:true,wind:8},()=>{})
 assert.notEqual(cloth.geometry.attributes.position.getY(2),base.attributes.position.getY(2))
 assert.deepEqual(cloth.geometry.attributes.position.array.slice(12),base.attributes.position.array.slice(12))
 dynamics.clear()
})

test('baking a generated walk preserves stance and muscle controls through glTF re-import',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const options={...bodyDefaults,detail:'game'}
 const {root,bones}=rigBody(bodyModel(options),options)
 const bytes=await new GLTFExporter().parseAsync(root,{binary:true,animations:[walkClip(bones,options.height)]})
 const scene=sceneProject('Stride'),actor=character('Actor')
 actor.files=[{kind:'Body',type:'glb',walkCycle:true,enabled:true,name:'Walk.glb',key:crypto.randomUUID()+'.glb',
  position:zero,rotation:zero,scale:1,stage:4}]
 Object.assign(scene,addInstance(scene,actor,zero))
 scene.instances[0].performance={path:[{time:1.1,position:[0,0,1.35],yaw:0}],physics:defaultPhysics()}
 assert.deepEqual(portableContent(scene).project.instances[0].performance.physics,defaultPhysics())
 const {manifest,blob}=await buildScenePackage(scene,{revision:crypto.randomUUID(),read:async()=>bytes})
 const zip=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 const loaded=await new GLTFLoader().parseAsync(zip[manifest.assets[0].file].buffer,'')
 const mixer=new AnimationMixer(loaded.scene)
 mixer.clipAction(loaded.animations[0]).play()
 assert.ok(loaded.animations[0].tracks.some(track=>track.name==='LeftUpperLeg.scale'))
 const keys=manifest.instances[0].components[0].worldKeys
 const sample=i=>{
  mixer.setTime(i/manifest.fps)
  return point(loaded.scene.getObjectByName('LeftFoot')).add(new Vector3().fromArray(keys[i]))
 }
 near(sample(4).distanceTo(sample(8)),0)
})
