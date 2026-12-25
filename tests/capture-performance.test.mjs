import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,NumberKeyframeTrack,QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three'
import {readDetails} from '../src/detailCapture.js'
import {facePolylines} from '../src/facePreview.js'
import {expressionSample} from '../src/expressionCapture.js'
import {mouthEvidence} from '../src/speechSync.js'
import {compactMotionHolds} from '../src/motionHolds.js'

test('the face overlay transfers 46 XY pairs after full-resolution expression and mouth solving',()=>{
 const frame={width:1080,height:1920}
 const points=Array.from({length:478},(_,i)=>({x:i/512,y:1-i/512,z:i/1000}))
 points[14].y=points[13].y+.016
 const scores={jawOpen:.4,mouthPucker:.2,eyeBlinkLeft:.9}
 const categories=Object.entries(scores).map(([categoryName,score])=>({categoryName,score}))
 const tracker={detectForVideo:()=>({faceLandmarks:[points],faceBlendshapes:[{categories}]})}
 const details=readDetails(frame,null,0,null,tracker,null,{tongue:false})
 assert.deepEqual(details.face,expressionSample(scores,points,frame))
 assert.deepEqual(details.mouth,mouthEvidence(frame,points,null,false))
 assert.equal(details.facePoints.byteLength,368)
 const preview=structuredClone(details.facePoints,{transfer:[details.facePoints.buffer]})
 assert.equal(details.facePoints.byteLength,0)
 const lines=facePolylines(preview,500,1000)
 assert.deepEqual(lines.map(line=>line.split(' ').length),[5,5,9,9,13,9])
 const [x,y]=lines[0].split(' ')[0].split(',').map(Number)
 assert.equal(x,points[70].x*500)
 assert.equal(y,points[70].y*1000)
 for(const line of lines.slice(2))assert.equal(line.split(' ')[0],line.split(' ').at(-1))
 points[70]=null
 const missing=readDetails(frame,null,1,null,tracker)
 assert.equal(facePolylines(missing.facePoints,500,1000)[0],null)
 assert.equal(facePolylines(missing.facePoints,500,1000)[1],lines[1])
})

function hands({left=.25,right=.75,miss=[],fullSide='Left'}={}){
 const frame={width:1000,height:800},calls=[]
 const pose=[]
 const point=x=>({x,y:.5,z:0})
 pose[11]=point(.42)
 pose[12]=point(.58)
 pose[15]=point(left)
 pose[16]=point(right)
 const ctx={canvas:{width:384,height:384},fillRect(){},drawImage(_,x,y,size){
  this.canvas.side=Math.abs((x+size/2)/frame.width-left)<.001?'Left':'Right'
 }}
 const tracker={detect(image){
  const key=image===frame?'full':image.side
  calls.push(key)
  if(miss.includes(key))return {landmarks:[]}
  const side=key==='full'?fullSide:key
  const x=key==='full'?(side==='Left'?left:right):.5
  const sample=Array.from({length:21},()=>point(x))
  return {landmarks:[sample],worldLandmarks:[sample],handedness:[[{categoryName:side,score:.95}]]}
 }}
 return {calls,read:(sides,body=true)=>readDetails(frame,body?pose:null,0,ctx,null,tracker,null,sides).hands}
}

test('a single supported wrist halves clear-frame inference without changing side assignment',()=>{
 for(const side of ['Left','Right']){
  const both=hands(),single=hands()
  for(let i=0;i<720;i++){
   assert.deepEqual(single.read([side]),{[side]:both.read()[side]})
  }
  assert.equal(both.calls.length,1440)
  assert.equal(single.calls.length,720)
  assert.ok(single.calls.every(s=>s===side))
 }
})

test('overlap, missed crops and close-ups use alternate evidence but never report unsupported hands',()=>{
 const crossing=hands({left:.51,right:.49})
 assert.deepEqual(Object.keys(crossing.read(['Right'])),['Right'])
 assert.deepEqual(crossing.calls,['Right','Left'])
 const missed=hands({miss:['Left']})
 assert.deepEqual(Object.keys(missed.read(['Left'])),['Left'])
 assert.deepEqual(missed.calls,['Left','Right','full'])
 const lost=hands({miss:['Right'],fullSide:'Left'})
 assert.deepEqual(lost.read(['Right']),{})
 const close=hands({fullSide:'Right'})
 assert.deepEqual(Object.keys(close.read(['Right'],false)),['Right'])
 assert.deepEqual(close.calls,['full'])
})

test('hold compression keeps exact endpoints, short blinks, subtle changes and transition samples',()=>{
 const times=[0,.04,.12,.19,.21,.29,.35,.43,.59,.6]
 const values=[0,0,0,1,0,0,0,0,0,0]
 const clip=new AnimationClip('Video motion',.6,[
  new NumberKeyframeTrack('Face.morphTargetInfluences',times,values.flatMap((x,i)=>[.6,x,i===5?1e-10:0])),
  new VectorKeyframeTrack('Hips.position',times,values.flatMap((_,i)=>[0,i<4?.5:.1,0])),
  new QuaternionKeyframeTrack('Arm.quaternion',times,values.flatMap((_,i)=>i<6?[0,0,0,1]:[0,.6,0,.8]))
 ])
 const optimized=compactMotionHolds(clip.clone())
 assert.equal(optimized.duration,clip.duration)
 assert.deepEqual([...optimized.tracks[1].times],[0,.19,.21,.6].map(Math.fround))
 assert.deepEqual([...optimized.tracks[2].times],[0,.29,.35,.6].map(Math.fround))
 const again=compactMotionHolds(optimized.clone())
 for(const [i,original] of clip.tracks.entries()){
  const track=optimized.tracks[i]
  assert.deepEqual(again.tracks[i].times,track.times)
  assert.deepEqual(again.tracks[i].values,track.values)
  const before=original.createInterpolant(),after=track.createInterpolant()
  assert.ok(track.times.length<original.times.length)
  assert.equal(track.times.at(-1),original.times.at(-1))
  for(let sample=0;sample<=600;sample++)
   assert.deepEqual(after.evaluate(sample/1000),before.evaluate(sample/1000))
 }
})
