import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,Bone,Group,Quaternion,QuaternionKeyframeTrack,Vector3,VectorKeyframeTrack} from 'three'
import {choreographyDuration,copyPerformanceActions,defaultBehavior,defaultCleanup,defaultPair,
 defaultTransfer,hasChoreography,remapPerformanceActions,validChoreography} from '../src/choreography.js'
import {point,readRig} from '../src/choreographyRig.js'
import {diagnoseMotion,filterMotion} from '../src/motionCleanup.js'
import {createChoreography} from '../src/sceneChoreography.js'
import {addInstance,removeInstance,sceneProject} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {character} from '../src/model.js'
import {portableBlob,portableContent,previewPortable} from '../src/portableProject.js'

const zero=[0,0,0]
function cast(id='lead'){
 const root=new Group()
 const item={id,name:id,enabled:true,position:[0,0,0],rotation:[0,0,0],scale:1,project:{files:[]}}
 function bone(parent,name,x=0,y=0,z=0){
  const b=new Bone()
  b.name=name
  b.position.set(x,y,z)
  parent.add(b)
  return b
 }
 const hips=bone(root,'Hips',0,.94),spine=bone(hips,'Spine',0,.12),chest=bone(spine,'Chest',0,.24)
 const neck=bone(chest,'Neck',0,.18),head=bone(neck,'Head',0,.15)
 for(const side of ['Left','Right']){
  const sign=side==='Right'?-1:1
  bone(head,side+'Eye',sign*.03,.07,.08)
  const arm=bone(chest,side+'UpperArm',sign*.17,.11,0)
  const lower=bone(arm,side+'LowerArm',sign*.21,-.22,.03)
  bone(lower,side+'Hand',sign*.16,-.23,.08)
  const hip=bone(hips,side+'UpperLeg',sign*.12)
  const knee=bone(hip,side+'LowerLeg',0,-.42,.16)
  bone(knee,side+'Foot',0,-.43,-.16)
 }
 const face=new Group()
 face.morphTargetDictionary={eyeBlinkLeft:0,eyeBlinkRight:1,browInnerUp:2,eyeWideLeft:3,eyeLookInRight:4}
 face.morphTargetInfluences=[0,0,0,0,0]
 root.add(face)
 return {item,root,hips,spine,chest,head,face,rig:readRig(root)}
}
function duo(){
 const lead=cast(),other=cast('partner')
 other.root.position.z=.72
 other.root.rotation.y=Math.PI
 const entries=new Map([[lead.item.id,lead],[other.item.id,other]])
 const live=createChoreography()
 const sample=t=>{live.restore();live.apply(entries,t)}
 return {lead,other,entries,live,sample}
}
const approx=(a,b,e=1e-5)=>assert.ok(Math.abs(a-b)<e,a+' vs '+b)
const turn=(angle,axis=new Vector3(0,1,0))=>new Quaternion().setFromAxisAngle(axis,angle)

test('motion analysis detects rotational spikes, jitter, posture and contact drift without changing the take',()=>{
 const lead=cast()
 const quats=[0,2.7,0,.3,0].flatMap(a=>turn(a).toArray())
 const times=[0,.05,.1,.15,.2]
 const clip=new AnimationClip('Take',.2,[
  new QuaternionKeyframeTrack('Head.quaternion',times,quats),
  new VectorKeyframeTrack('Hips.position',times,times.flatMap(t=>[t,.94,0]))])
 lead.root.animations=[clip]
 lead.spine.rotation.x=.35
 const original=clip.tracks[0].values.slice()
 const report=diagnoseMotion(lead.root,lead.item)
 assert.ok(report.twist.count>0)
 assert.equal(report.twist.joint,'Head')
 assert.ok(report.jitter.count>0)
 assert.ok(report.lean>18)
 assert.equal(report.slides.length,2)
 const trimmed=diagnoseMotion(lead.root,lead.item,{animation:clip,in:.11,out:.2,start:3,rate:.5})
 assert.equal(trimmed.twist.count,0)
 approx(trimmed.jitter.time,3.08)
 approx(lead.hips.position.x,0)
 const result=filterMotion(clip,lead.rig,{...defaultCleanup(),twist:1},null)
 approx(new Quaternion().fromArray(result.tracks[0].values,4).angleTo(new Quaternion()),0)
 assert.ok(result.tracks[0].values[13]<original[13])
 assert.deepEqual(clip.tracks[0].values,original)
 const live=createChoreography()
 lead.item.motion={duration:.2}
 lead.item.performance={cleanup:{...defaultCleanup(),posture:1,twist:1}}
 lead.head.quaternion.copy(turn(2.7))
 live.apply(new Map([['lead',lead]]),.05)
 approx(lead.spine.rotation.x,0)
 approx(lead.head.quaternion.angleTo(new Quaternion()),0)
 live.restore()
 approx(lead.spine.rotation.x,.35)
 approx(lead.head.quaternion.angleTo(new Quaternion()),2.7)
})

test('a persistent excessive axial twist is clamped while the original track remains editable',()=>{
 const lead=cast()
 const axis=lead.rig.find('LeftLowerArm').position.clone().normalize()
 const track=new QuaternionKeyframeTrack('LeftUpperArm.quaternion',[0,1],[0,0,0,1,...turn(2.8,axis).toArray()])
 const clip=new AnimationClip('Twist',1,[track])
 const clean=filterMotion(clip,lead.rig,{...defaultCleanup(),twist:1})
 approx(new Quaternion().fromArray(clean.tracks[0].values,4).angleTo(new Quaternion()),2*Math.PI/3)
 approx(new Quaternion().fromArray(track.values,4).angleTo(new Quaternion()),2.8)
 assert.equal(filterMotion(clip,lead.rig,{enabled:false}),clip)
})

test('foot pin holds a planted ankle as root moves, with a reversible bypass',()=>{
 const {lead,sample,live}=duo()
 const foot=lead.rig.find('LeftFoot'),anchor=point(foot)
 const pin={side:'Left',position:anchor.toArray(),start:0,end:1,blend:.05}
 lead.item.performance={path:[{time:1,position:[.12,0,0],yaw:0}],cleanup:{...defaultCleanup(),pins:[pin]}}
 for(const t of [.6,.2,.6]){
  sample(t)
  approx(point(foot).distanceTo(anchor),0)
  approx(lead.root.position.x,.12*t)
 }
 lead.item.performance.cleanup.enabled=false
 sample(.5)
 approx(point(foot).distanceTo(anchor),.06)
 live.dispose()
 approx(point(foot).distanceTo(anchor),0)
})

test('breathing, shift, head and eye tracking, blink and surprise use the scene clock reproducibly',()=>{
 const {lead,other,sample,live}=duo()
 other.root.position.x=.6
 lead.item.performance={behavior:{...defaultBehavior(0),targetId:'partner',reaction:'surprise'}}
 sample(.85)
 assert.ok(lead.face.morphTargetInfluences[0]>.98)
 assert.ok(lead.face.morphTargetInfluences[2]>.5)
 assert.ok(lead.head.rotation.y>.2)
 assert.ok(lead.rig.find('LeftEye').rotation.y>.02)
 assert.ok(lead.chest.rotation.x<0)
 assert.ok(lead.hips.position.x>0)
 const first=lead.head.quaternion.clone()
 sample(2)
 assert.equal(lead.face.morphTargetInfluences[0],0)
 sample(.85)
 approx(first.angleTo(lead.head.quaternion),0)
 live.dispose()
 assert.deepEqual(lead.face.morphTargetInfluences,[0,0,0,0,0])
 approx(lead.hips.position.x,0)
})

test('synchronized handshake meets at one point, then a hug wraps both arms around the partner',()=>{
 const {lead,other,sample,live}=duo()
 other.root.position.z=2.2
 lead.item.performance={pairs:[defaultPair('partner',0),{...defaultPair('partner',2),mode:'hug'}]}
 sample(1)
 const wrist=entry=>point(entry.rig.find('RightHand'))
 approx(wrist(lead).distanceTo(wrist(other)),0)
 const distance=lead.root.position.distanceTo(other.root.position)
 sample(3)
 assert.ok(lead.root.position.distanceTo(other.root.position)<distance)
 for(const side of ['Left','Right']){
  assert.ok(point(lead.rig.find(side+'Hand')).z>other.root.position.z)
  assert.ok(point(other.rig.find(side+'Hand')).z<lead.root.position.z)
 }
 sample(4)
 approx(lead.root.position.z,0)
 approx(other.root.position.z,2.2)
 assert.equal(live.ready(),true)
})

function sharedProp(){
 const action={mode:'hand',side:'Right',actorId:'lead',start:0,end:2,blend:.1,offset:zero,rotation:zero,pivot:zero,
  angle:0,transfer:defaultTransfer('partner')}
 return {item:{id:'prop',enabled:true,project:{mode:'object'},attachment:action},root:new Group()}
}
test('a prop smoothly changes hands, holds the receiver release on a reverse seek and supports both grips',()=>{
 const {lead,other,sample,entries}=duo(),box=sharedProp()
 entries.set('prop',box)
 other.item.performance={path:[{time:4,position:[.25,0,0],yaw:0}]}
 sample(3)
 const release=point(box.root)
 sample(.1)
 approx(point(box.root).distanceTo(point(lead.rig.find('RightHand'))),0)
 sample(.9999)
 const midway=point(box.root)
 sample(1.0001)
 assert.ok(point(box.root).distanceTo(midway)<.001)
 sample(2)
 approx(point(box.root).distanceTo(point(other.rig.find('LeftHand'))),0)
 approx(point(box.root).distanceTo(release),0)
 box.item.attachment.transfer.mode='carry'
 sample(.4)
 const giver=point(lead.rig.find('RightHand')),receiver=point(other.rig.find('LeftHand'))
 approx(giver.distanceTo(receiver),.08)
 approx(giver.lerp(receiver,.5).distanceTo(point(box.root)),0)
})

test('a late-loading receiving rig invalidates the provisional release placement',()=>{
 const {other,sample,entries}=duo(),box=sharedProp()
 entries.set('prop',box)
 let ready=false
 other.assembly={loaded:()=>ready}
 sample(3)
 const pending=point(box.root)
 ready=true
 sample(3)
 assert.ok(point(box.root).distanceTo(pending)>.2)
 approx(point(box.root).distanceTo(point(other.rig.find('LeftHand'))),0)
})

test('action records sanitize, remap, and remove links without mutating the source',()=>{
 const {lead,other}=duo(),box=sharedProp()
 const actor=lead.item
 actor.performance={cleanup:defaultCleanup(),behavior:{...defaultBehavior(2),targetId:'prop',secret:'not portable'},
  pairs:[defaultPair('partner',2)]}
 const instances=[actor,box.item,other.item]
 assert.ok(hasChoreography(actor))
 assert.ok(validChoreography(actor))
 assert.ok(validChoreography(box.item))
 assert.equal(choreographyDuration(instances),7)
 const ids=new Map([['partner','C'],['prop','D']])
 const copy={performance:{}},prop={attachment:{}}
 copyPerformanceActions(actor,copy,instances,false)
 copyPerformanceActions(box.item,prop,instances,false)
 remapPerformanceActions(copy,ids)
 remapPerformanceActions(prop,ids)
 assert.equal(copy.performance.behavior.secret,undefined)
 assert.equal(copy.performance.behavior.targetId,'D')
 assert.equal(copy.performance.pairs[0].partnerId,'C')
 assert.equal(prop.attachment.transfer.actorId,'C')
 const removed=removeInstance({instances},'partner')
 assert.equal(removed.instances[0].performance.pairs.length,0)
 assert.equal(removed.instances[1].attachment.transfer,null)
 assert.equal(box.item.attachment.transfer.actorId,'partner')
 box.item.attachment.transfer.actorId='lead'
 assert.equal(validChoreography(box.item),false)
 actor.performance.behavior.gaze=NaN
 assert.equal(validChoreography(actor),false)
})

test('portable manifests keep visible behavior, pin, pair and handoff records and drop excluded actor references',async()=>{
 const scene=sceneProject('Stage')
 const person=character('Actor'),cube=objectProject('Box')
 const file=kind=>({kind,key:crypto.randomUUID()+'.glb',name:kind+'.glb',type:'glb',stage:4,
  enabled:true,position:zero,rotation:zero,scale:1})
 person.files=[file('Body')]
 cube.files=[file('Prop')]
 for(const p of [person,person,cube])Object.assign(scene,addInstance(scene,p))
 const [a,b,box]=scene.instances
 a.performance={cleanup:{...defaultCleanup(),pins:[{side:'Left',start:0,end:1,position:[.2,.1,0],blend:.05}]},
  behavior:{...defaultBehavior(0),targetId:b.id},pairs:[defaultPair(b.id,0)]}
 box.attachment={...sharedProp().item.attachment,actorId:a.id,transfer:defaultTransfer(b.id)}
 const bytes=await portableBlob(portableContent(scene),()=>new Uint8Array(8))
 const {project}=await previewPortable(bytes)
 assert.deepEqual(project.instances[0].performance,a.performance)
 assert.deepEqual(project.instances[2].attachment,box.attachment)
 b.enabled=false
 const hidden=portableContent(scene).project
 assert.equal(hidden.instances.length,2)
 assert.equal(hidden.instances[0].performance.behavior.targetId,'')
 assert.equal(hidden.instances[0].performance.pairs.length,0)
 assert.equal(hidden.instances[1].attachment.transfer,undefined)
})
