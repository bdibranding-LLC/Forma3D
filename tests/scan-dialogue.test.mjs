import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Mesh,Quaternion,Vector3} from 'three'
import {anatomy,jointsFor,parentOf} from '../src/scanAnatomy.js'
import {motionSolver} from '../src/scanMotion.js'
import {scanDefaults} from '../src/scanPerformance.js'
import {scanProjects} from '../src/scanPeople.js'
import {faceNames} from '../src/scanFace.js'
import {lidNames} from '../src/scanEyelids.js'
import {armPresets,setPose} from '../src/slatePoses.js'
import {dialogueCapture} from '../src/dialogueCapture.js'
import {dialogueDefaults} from '../src/dialogueSettings.js'
import {performanceClip} from '../src/retargetMotion.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {applyDrive} from '../src/drive.js'
import {readRig} from '../src/choreographyRig.js'
import {rememberArms} from '../src/armRig.js'
import {paintScan,previewArms,previewScan,scanDraft} from '../src/scanPreview.js'
import {rigBody} from '../src/bodyRig.js'
import {previewDriver} from '../src/performancePreview.js'

// A small named rig lets the dialogue tests exercise both the live and
// baked paths without loading a full-resolution texture or recording.
function model(name){
 const root=new Group(),bind=anatomy(name)
 for(const key of jointsFor(name)){
  const joint=new Bone()
  joint.name=key
  const parent=parentOf[key]
  joint.position.fromArray(bind[key])
  if(parent)joint.position.sub(new Vector3(...bind[parent]))
  joint.position.multiplyScalar(.001)
  ;(parent?root.getObjectByName(parent):root).add(joint)
 }
 for(const [id,keys] of [['OralInterior',['jawOpen','tongueUp']],['Expression',faceNames],['OralRim',faceNames],['Eyelids',lidNames]]){
  const mesh=new Mesh()
  mesh.name=id
  mesh.morphTargetDictionary=Object.fromEntries(keys.map((k,i)=>[k,i]))
  mesh.morphTargetInfluences=keys.map(()=>0)
  root.add(mesh)
 }
 root.updateMatrixWorld(true)
 return root
}

const support={face:true,lipSync:true,tongue:true,body:true}
const bands=Array.from({length:48},(_,i)=>({energy:i>=6&&i<31?.77:0,bright:.29,voiced:.94,sibilant:0,attack:0}))
function capture(style='none',cues=[]){
 return dialogueCapture(bands,{start:0,end:2},{...dialogueDefaults,style,cues},support)
}
const open={...armPresets.palm,gesture:'custom'}
const right=setPose(open,60,{...open,index:96})
const hand={Right:right,Left:{gesture:'point'}}
const fileFor=(name,settings)=>scanProjects(name,128,settings).actor.files[0]
const read=(clip,key,t)=>Array.from(clip.tracks.find(track=>track.name===key).createInterpolant().evaluate(t))

for(const name of ['Slate','Juniper']){
 test(name+' keeps breathing, full blinks and its authored pose under dialogue',()=>{
  const settings={...scanDefaults,mouth:'talk',hands:hand}
  const root=model(name),file=fileFor(name,settings)
  const sample=capture()
  const clip=performanceClip(root,sample,{file})
  const show=previewDriver(root,support,undefined,undefined,file)
  const solve=motionSolver(name,{...settings,mouth:'closed'})
  const node=id=>root.getObjectByName(id)
  for(const index of [24,6,0,22,35,24]){
   const t=index/24
   const key=sample.face[index]
   const correct=solve(t)
   show({time:t,accent:sample.accents[index],face:key})
   for(const bone of ['Head','Hips','RightHand','LeftHand','RightHandIndex2','LeftHandThumb3']){
    const q=new Quaternion().fromArray(read(clip,bone+'.quaternion',t)).normalize()
    assert(q.angleTo(node(bone).quaternion)<1e-5)
    assert(q.angleTo(correct.pose[bone].rotation)<1e-5)
   }
   assert(new Vector3().fromArray(read(clip,'Ribs.scale',t)).distanceTo(correct.pose.Ribs.scale)<1e-6)
   assert(node('Ribs').scale.distanceTo(correct.pose.Ribs.scale)<1e-6)
   for(const part of ['Expression','OralRim','OralInterior','Eyelids']){
    const mesh=node(part),expected=read(clip,mesh.uuid+'.morphTargetInfluences',t)
    assert.equal(mesh.morphTargetInfluences.length,expected.length)
    assert(expected.every((v,i)=>Math.abs(mesh.morphTargetInfluences[i]-v)<1e-6))
    const field=part==='Eyelids'?'eyeBlinkRight':'jawOpen'
    const target=part==='Eyelids'?correct.lids[0]:key.jawOpen
    assert(Math.abs(expected[mesh.morphTargetDictionary[field]]-target)<1e-6)
   }
  }
 })
}

// Tracking only the left hand must not replace a keyed right hand. In
// the middle sample the left hand is hidden, so its saved pose wins too.
const left=[[0,0,0],[-.03,.03,0],[-.04,.04,.02],[-.05,.06,.03],[-.06,.08,.04]]
for(const x of [-.03,-.01,.01,.03])for(const y of [.09,.125,.15,.17])left.push([x,y,0])
function torso(){
 const p=Array.from({length:33},()=>[0,0,0,0])
 for(const [i,s] of [1,-1].entries()){
  p[11+i]=[.19*s,.52,0,1]
  p[13+i]=[.36*s,.71,0,1]
  p[15+i]=[.46*s,.92,.1,1]
  p[23+i]=[.09*s,0,0,1]
 }
 return p
}
for(const name of ['Juniper','Slate','Generated'])for(const body of [false,true]){
 test(name+' keeps untracked wrists and fingers under '+(body?'body and hand':'one-hand')+' capture',()=>{
  const generated=name==='Generated',settings={...scanDefaults,body:'idle',hands:hand}
  const file=generated?{armMotion:{body:'idle',hands:hand}}:fileFor(name,settings)
  const root=generated?rigBody(bodyModel(bodyDefaults),bodyDefaults).root:model(name)
  const frames=Array.from({length:3},()=>body?torso():null)
  const data={duration:1.5,fps:2,frames,body,hands:{Left:[left,null,left]}}
  const show=previewDriver(root,{body:true,fingers:true},undefined,undefined,file)
  const clip=performanceClip(root,data,{file})
  const names=clip.tracks.map(t=>t.name)
  assert.equal(new Set(names).size,names.length)
  const get=name=>root.getObjectByName(name).quaternion.clone().normalize()
  for(const key of ['RightHand','LeftHand','RightHandIndex2','LeftHandIndex2','LeftHandRing2','RightUpperArm'])
   assert(names.includes(key+'.quaternion'),key)
  for(const i of [2,1,0,2]){
   const t=i/data.fps
   show({time:t})
   const original=new Map(['RightHand','LeftHand','RightHandIndex2','LeftHandIndex2','LeftHandRing2','RightUpperArm'].map(key=>[key,get(key)]))
   show({time:t,Left:data.hands.Left[i],body:frames[i]})
   for(const [key,q] of original){
    const saved=new Quaternion().fromArray(read(clip,key+'.quaternion',t)).normalize()
    assert(saved.angleTo(get(key))<1e-5,key+' preview at '+t)
    if(body&&key==='RightUpperArm'||i!==1&&key==='LeftHandRing2')assert(saved.angleTo(q)>.1,key)
    else if(!key.startsWith('LeftHand')||key==='LeftHand'||i===1)assert(saved.angleTo(q)<1e-5,key)
   }
  }
 })
}

for(const name of ['Juniper','Slate','Generated']){
 test(name+' previews a wrist edit with the same arm swing as recorded playback',()=>{
  const generated=name==='Generated'
  const base=generated?{body:'idle'}:scanDefaults
  const value={...base,hands:{Right:{...open,part:'wrist',tilt:24}}}
  const asset=settings=>generated?{key:'body',enabled:true,armMotion:settings}:fileFor(name,settings)
  const file=asset(base)
  const skin=generated?rigBody(bodyModel(bodyDefaults),bodyDefaults).root:model(name)
  if(generated)rememberArms(skin)
  const root=new Group().add(skin),rig=readRig(root)
  const frames=[{time:0,pace:0,phase:.03},{time:3,pace:1.8,phase:.71}]
   .map(f=>({...f,air:.07,crouch:.18,position:[0,0,0],yaw:0}))
  function play(t,file){
   const item={position:[0,0,0],rotation:[0,0,0],project:{files:[file]}}
   applyDrive({item,root},rig,frames,t,()=>{})
  }
  const pose=()=>['RightUpperArm','RightLowerArm','RightHand','RightHandThumb2','LeftHand']
   .map(key=>rig.find(key).quaternion.clone())
  const preview=generated?previewArms:previewScan
  const stop=preview(file,'actor',value,true)
  try{
   for(const t of [1.2,0,2.83]){
    play(t,file)
    const original=pose()
    const draft=paintScan(scanDraft(true),root,t,pose,frames)
    assert.deepEqual(pose(),original)
    play(t,asset(value))
    const applied=pose()
    assert(draft[2].angleTo(original[2])>.15)
    for(const i of [0,1,2,3,4])assert(draft[i].angleTo(applied[i])<1e-5,'joint '+i+' at '+t)
    for(const i of [0,3,4])assert(draft[i].angleTo(original[i])<1e-5)
   }
  }finally{stop()}
 })
}

test('dialogue gestures respond to left and right cues while keyed fingers keep playing',()=>{
 const root=model('Slate')
 const base={...scanDefaults,body:'still',hands:{Right:{...right,part:'fingers'}}}
 const file=fileFor('Slate',base)
 const at=cue=>performanceClip(root,capture('none',cue?[{time:1,type:cue,duration:.4,strength:100}]:[]),{file})
 const rest=at(),left=at('Left'),rightCue=at('Right')
 for(const [key,changed,unchanged] of [['LeftHand',left,rightCue],['RightHand',rightCue,left]]){
  const pose=c=>read(c,key+'.quaternion',1)
  assert.deepEqual(pose(rest),pose(unchanged))
  assert.notDeepEqual(pose(rest),pose(changed))
 }
 const flex=(c,t)=>read(c,'RightHandIndex2.quaternion',t)
 assert.deepEqual(flex(rightCue,1),flex(rest,1))
 assert.notDeepEqual(flex(rightCue,1),flex(rightCue,0))
 const legacy={...file,scanMotion:{...base,mouth:undefined}}
 assert(!performanceClip(root,capture(),{file:legacy}).tracks.some(track=>track.name==='Ribs.scale'))
})
