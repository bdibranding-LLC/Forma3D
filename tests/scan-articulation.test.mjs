import test from 'node:test'
import assert from 'node:assert/strict'
import {Bone,Group,Vector3} from 'three'
import {scanProjects} from '../src/scanPeople.js'
import {scanMeeting} from '../src/scanMeeting.js'
import {anatomy,jointsFor,sides} from '../src/scanAnatomy.js'
import {performanceSeconds,scanDefaults,scanMouths,scanSettings} from '../src/scanPerformance.js'
import {armPresets,armLimits,handGestures,samplePose,setPose} from '../src/slatePoses.js'
import {digits} from '../src/slateDigits.js'
import {motionSolver} from '../src/scanMotion.js'
import {mouthField,roundSeal} from '../src/scanLips.js'
import {paintScan,scanDraft,previewScan,watchScanDraft} from '../src/scanPreview.js'
import {acting} from '../src/scanActing.js'

const still={...scanDefaults,body:'still',expression:'neutral',blink:false,breathe:false}
const custom={gesture:'custom',...armPresets.palm}

for(const name of ['Juniper','Slate']){
 test(name+' seals, smiles, rounds vowels and laughs on a seekable clock',()=>{
  for(const mouth of scanMouths){
   const settings={...scanDefaults,mouth}
   const at=t=>acting(name,settings,t)
   const frames=Array.from({length:480},(_,i)=>at(i/60))
   assert.deepEqual(at(performanceSeconds),at(0))
   assert.deepEqual(at(1.1),frames[66])
   const peak=key=>Math.max(...frames.map(f=>f.oral[key]??0))
   for(const [i,f] of frames.entries()){
    const last=frames.at(i-1)
    assert(f.weights.every(x=>Number.isFinite(x)&&x>=0&&x<=1))
    assert((f.oral.mouthClose??0)<=(f.oral.jawOpen??0))
    for(const key of ['jawOpen','mouthPucker','mouthUpperUpRight','mouthStretchLeft']){
     assert(Math.abs((f.oral[key]??0)-(last.oral[key]??0))<.19,key+' jumps at '+i)
    }
   }
   if(mouth==='closed')assert.equal(peak('jawOpen'),0)
   else if(mouth==='natural')assert(peak('jawOpen')>.19&&peak('jawOpen')<.39)
   else if(mouth==='laugh')assert(peak('jawOpen')>.55&&peak('grin')>.5)
   else{
    assert(peak('jawOpen')>.44&&peak('tongueUp')>.6&&peak('mouthFunnel')>.37)
    assert(frames.some(({oral:o})=>o.mouthClose>.04&&o.jawOpen-o.mouthClose<.004))
   }
  }
 })

 test(name+' can press both lip margins together while the jaw is down',()=>{
  function margin(lower,open,close){
   const delta=new Vector3()
   mouthField(name==='Juniper',0,0,name==='Juniper'?92:140,lower,(i,...p)=>{
    if(i===0||i===4)delta.addScaledVector(new Vector3(...p),i===0?open:close)
   })
   return delta
  }
  for(const v of [0,.19,.57,1])assert(margin(true,v,v).distanceTo(margin(false,v,v))<1e-6)
  assert(margin(false,.75,0).y-margin(true,.75,0).y>8)
  assert.equal(roundSeal({jawOpen:.2,mouthClose:.2,mouthPucker:.68}),0)
  assert(roundSeal({jawOpen:.4,mouthFunnel:.65})>.35)
 })
}

test('the two-person conversation alternates lines, even on recorded walks',()=>{
 for(const walk of [false,true]){
  const {juniper,slate,scene}=scanMeeting(2048,4096,walk,true)
  const files=[juniper,slate].map(p=>p.files[0])
  assert(files.every(f=>f.scanMotion.mouth==='conversation'))
  assert.equal(scene.instances.filter(i=>i.performance?.drive?.length).length,walk?2:0)
  const lines=files.map((f,i)=>Array.from({length:192},(_,frame)=>
   acting(i?'Slate':'Juniper',f.scanMotion,frame/24).oral.jawOpen))
  for(let i=0;i<192;i++)assert(Math.min(lines[0][i],lines[1][i])<.16)
  assert(Math.max(...lines[0].slice(0,42))>.43)
  assert(Math.max(...lines[1].slice(42,84))>.43)
  assert(Math.max(...lines[0].slice(144))>.43)
 }
})

test('an older recorded scan still drives its original welded wrist frame',()=>{
 const bind=anatomy('Slate',true)
 const offset=new Vector3(...bind.LeftHand).sub(new Vector3(...bind.RightHand))
 const solve=motionSolver('Slate',{...still,body:'walk'},true)
 for(const t of [0,.5,2.73,6.7]){
  const {pose}=solve(t,{phase:t,speed:1,run:.25,crouch:.1})
  assert(!pose.RightHandIndex1)
  const {LeftHand:left,RightHand:right}=pose
  const gap=left.position.clone().sub(right.position).applyQuaternion(left.world.clone().invert())
  assert(gap.distanceTo(offset)<1e-6)
 }
})

for(const name of ['Juniper','Slate'])test(name+' moves three independent pivots per digit on both hands',()=>{
 const sample=hands=>motionSolver(name,{...still,hands})(2.8).pose
 const first=sample({Right:custom,Left:custom})
 const all=jointsFor(name)
 assert.equal(all.length,54)
 for(const side of sides)for(const digit of digits){
  const moving=side+'Hand'+digit
  const pose=sample({Right:custom,Left:custom,[side]:{...custom,[digit.toLowerCase()]:88}})
  for(const key of all){
   if(!key.startsWith(moving))assert.deepEqual(first[key],pose[key])
   else assert(first[key].rotation.angleTo(pose[key].rotation)>.05,key)
  }
 }
})

for(const name of ['Juniper','Slate']){
 const sample=(hands,t=2.8)=>motionSolver(name,{...still,hands})(t).pose
 test(name+' arm controls and gestures are independently editable and bounded',()=>{
  for(const side of sides){
   const other=side==='Left'?'Right':'Left'
   const base=sample({[other]:custom})
   for(const [key,[min,max]] of Object.entries(armLimits)){
    const state=value=>({...still,hands:{[side]:{...custom,[key]:value},[other]:custom}})
    assert.deepEqual(scanSettings(state(min)),state(min))
    assert.deepEqual(scanSettings(state(max)),state(max))
    for(const invalid of [NaN,min-1,max+1,String(min),null])assert.equal(scanSettings(state(invalid)),null)
    const pose=sample(state(max).hands)
    for(const joint of jointsFor(name).filter(j=>j.startsWith(other)))assert.deepEqual(pose[joint],base[joint])
   }
   for(const gesture of handGestures){
    const hands={[side]:gesture==='custom'?custom:{gesture},[other]:custom}
    const solve=motionSolver(name,{...scanDefaults,hands})
    assert.deepEqual(solve(0),solve(8))
    const opposite=motionSolver(name,{...scanDefaults,hands:{[other]:custom}})
    for(const t of [1.23,2.88,4.3,6.21]){
     const frame={phase:t,run:.5,air:.1,speed:.8}
     assert.deepEqual(solve(t,frame).pose[other+'Hand'],opposite(t,frame).pose[other+'Hand'])
    }
   }
  }
 })

 test(name+' still-body overrides cannot alter the other limb or any subsequent relaxed pose',()=>{
  const original={...armPresets.rest}
  const rest=sample({})
  for(const side of sides){
   const other=side==='Left'?'Right':'Left'
   for(const part of ['arm','fingers']){
    const pose=sample({[side]:{...custom,part}})
    assert.deepEqual(armPresets.rest,original)
    assert.deepEqual(sample({}),rest)
    for(const key of Object.keys(pose).filter(k=>k.startsWith(other)))assert.deepEqual(pose[key],rest[key])
    assert.deepEqual(pose[side+(part==='arm'?'HandIndex2':'Hand')].rotation,
     rest[side+(part==='arm'?'HandIndex2':'Hand')].rotation)
    const changed=side+(part==='arm'?'Hand':'HandIndex2')
    assert.notDeepEqual(pose[changed].rotation,rest[changed].rotation)
   }
  }
 })

 test(name+' the keyed finger track leaves the arm swing untouched and loops without a snap',()=>{
  const open={gesture:'custom',part:'fingers',...armPresets.palm}
  const close={...open,index:88}
  const a=setPose(setPose(open,240,open),120,close)
  const walk={...scanDefaults,body:'walk'}
  const solve=motionSolver(name,{...walk,hands:{Left:a}})
  const baseline=motionSolver(name,walk)
  assert.deepEqual(a.keys.map(k=>k.frame),[120,240])
  assert.deepEqual(scanSettings({...walk,hands:{Left:a}}).hands.Left,a)
  assert.deepEqual(setPose(setPose(a,120,null),240,null),open)
  assert.equal(samplePose(a,120).index,88)
  assert.equal(samplePose(a,60).index,(open.index+close.index)/2)
  assert.equal(samplePose(a,479).index,open.index)
  for(const t of [0,2.5,6.2,1.5,2,.79,8]){
   const actual=solve(t).pose,rest=baseline(t).pose
   for(const key of ['LeftUpperArm','LeftLowerArm','LeftHand','RightHandIndex1'])assert.deepEqual(actual[key],rest[key])
   assert.deepEqual(actual.LeftHandMiddle1.rotation,solve(0).pose.LeftHandMiddle1.rotation)
   if(t===2)assert(actual.LeftHandIndex2.rotation.angleTo(solve(0).pose.LeftHandIndex2.rotation)>1)
  }
  assert.deepEqual(solve(0),solve(8))
  const arm=motionSolver(name,{...walk,hands:{Left:{...a,part:'arm'}}})
  assert.deepEqual(arm(2).pose.LeftHandIndex2.rotation,baseline(2).pose.LeftHandIndex2.rotation)
  for(const invalid of [{part:'right'},{keys:null},{keys:[{}]},{keys:[{...open,frame:480}]},
   {keys:[{...open,frame:1.2}]},{keys:[a.keys[1],a.keys[0]]},{keys:[a.keys[1],a.keys[1]]}]){
   assert.equal(scanSettings({...walk,hands:{Left:{...a,...invalid}}}),null)
  }
 })
}

test('a transient hand preview restores the saved pose even when drawing fails',()=>{
 const file=scanProjects('Slate',1048576,scanDefaults).actor.files[0]
 const saved=structuredClone(file)
 const root=new Group(),finger=new Bone()
 finger.name='RightHandIndex2'
 root.add(finger)
 let repaint=0
 const stop=watchScanDraft(()=>repaint++)
 const clear=previewScan(file,'copy',{...scanDefaults,hands:{Right:{gesture:'fist'}}})
 try{
  const draft=scanDraft(true)
  assert.equal(draft.itemId,'copy')
  assert.equal(scanDraft(false),null)
  const before=finger.quaternion.clone()
  assert.throws(()=>paintScan(draft,root,1.25,()=>{
   assert(finger.quaternion.angleTo(before)>1)
   throw Error('cancel draw')
  }),/cancel draw/)
  assert(finger.quaternion.equals(before))
  assert.deepEqual(file,saved)
 }finally{clear();stop()}
 assert.equal(repaint,2)
 assert(!scanDraft(true))
})
