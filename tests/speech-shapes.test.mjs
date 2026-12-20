import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,AnimationMixer,Vector3} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {expressionTracks} from '../src/expressionTracks.js'
import {jawShift,lipLine,mouth} from '../src/mouthMotion.js'

const modes=[null,'matched','relaxed','previous']
function sample(mode,x,dy,part='Lips',lower=dy<0){
 const result={}
 const y=lipLine(mode,Math.abs(x))+dy
 mouth((name,...values)=>{result[name]=values},part,x,y,mode?110:95,mode,lower)
 return result
}

test('presses and rolls compress different parts of the lips while keeping the contact line intact',()=>{
 for(const mode of modes){
  const top=sample(mode,13,3),bottom=sample(mode,13,-3)
  assert.ok(top.mouthPressLeft[1]<0&&bottom.mouthPressLeft[1]>0)
  assert.equal(Math.abs(top.mouthPressRight[1]),0)
  assert.ok(top.mouthPressLeft[2]>0&&bottom.mouthPressLeft[2]>0)
  assert.ok(top.mouthRollUpper[2]<-1&&bottom.mouthRollLower[2]<-1)
  assert.equal(Math.abs(top.mouthRollLower[2])+Math.abs(bottom.mouthRollUpper[2]),0)
  const upper=sample(mode,0,0,'Lips',false),lower=sample(mode,0,0,'Lips',true)
  for(const key of ['mouthPressLeft','mouthPressRight','mouthRollUpper','mouthRollLower','jawLeft','jawRight']){
   assert.deepEqual(upper[key],lower[key])
   assert.equal(Math.abs(upper[key][1]),0)
  }
 }
})

test('side movements distinguish lips from jaw and keep Studio facial hair seated',()=>{
 for(const mode of modes){
  const center=sample(mode,0,0),chin=sample(mode,0,-34,mode?'Head':'Skin')
  assert.ok(center.mouthLeft[0]>3&&center.mouthRight[0]===-center.mouthLeft[0])
  assert.equal(Math.abs(chin.mouthLeft[0])+Math.abs(chin.mouthRight[0]),0)
  assert.equal(chin.jawLeft[0],jawShift)
  assert.equal(chin.jawRight[0],-jawShift)
  const alar=sample(mode,-10,21,'Head')
  assert.ok(alar.noseSneerRight[1]>2)
  assert.equal(alar.noseSneerLeft,undefined)
  const cheek=sample(mode,29,1,'Head')
  assert.ok(cheek.mouthDimpleLeft[2]<-1)
  assert.equal(cheek.mouthDimpleRight,undefined)
  if(!mode)continue
  assert.deepEqual(sample(mode,0,-34,'BeardFibers').jawLeft,chin.jawLeft)
  assert.deepEqual(sample(mode,13,4,'mustache').mouthPressLeft,sample(mode,13,4,'Head').mouthPressLeft)
 }
})

test('combined articulation tracks leave every pair of closed lip vertices together',()=>{
 const {root}=rigBody(bodyModel())
 const meshes=prepareFace(root,'local')
 const skin=root.getObjectByName('Body_Face'),lips=meshes.find(m=>m.material.name==='Lips')
 const pose={mouthPressLeft:.74,mouthPressRight:.61,mouthRollUpper:.27,mouthRollLower:.32,
  mouthLeft:.41,mouthRight:0,jawLeft:0,jawRight:.34,mouthDimpleLeft:.28,mouthDimpleRight:.43,
  noseSneerLeft:.23,noseSneerRight:.17,mouthSmileLeft:.2,mouthSmileRight:.35}
 const tracks=expressionTracks(root,[{},pose,{}],new Float32Array([0,.25,.5]))
 const mixer=new AnimationMixer(root)
 mixer.clipAction(new AnimationClip('Speech',.5,tracks)).play()
 mixer.setTime(.25)
 for(const [name,v] of Object.entries(pose)){
  const index=skin.morphTargetDictionary[name]
  assert.ok(Math.abs(skin.morphTargetInfluences[index]-v)<1e-6,name)
 }
 const seen=new Map(),p=lips.geometry.attributes.position
 let pairs=0
 for(let i=0;i<p.count;i++){
  const key=[p.getX(i),p.getY(i),p.getZ(i)].join(',')
  const moved=lips.getVertexPosition(i,new Vector3())
  if(seen.has(key)){
   assert.ok(moved.distanceTo(seen.get(key))<1e-7)
   pairs++
  }
  seen.set(key,moved)
 }
 assert.equal(pairs,61)
})
