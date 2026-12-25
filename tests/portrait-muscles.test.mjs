import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {portraitMuscles} from '../src/portraitMuscles.js'
import {applyExpression,portraitWeights} from '../src/portraitExpressions.js'
import {expressionTracks} from '../src/expressionTracks.js'

function point(x,y,z=86,part='Skin'){
 const out={}
 portraitMuscles((name,...delta)=>{out[name]=delta},part,x,y,z)
 return out
}

test('smiles lift one cheek to the lower lid and gather tissue outside the fold',()=>{
 const cheek=point(39,1631)
 assert.ok(cheek.mouthSmileLeft[1]>3)
 assert.ok(cheek.mouthSmileLeft[2]>1)
 assert.equal(cheek.mouthSmileRight,undefined)
 const other=point(-39,1631).mouthSmileRight
 assert.deepEqual(other,cheek.mouthSmileLeft.map((n,i)=>i?n:-n))
 assert.ok(point(32,1649).mouthSmileLeft[1]>.5)
 assert.ok(point(30,1608).mouthSmileLeft[2]-point(24,1608).mouthSmileLeft[2]>2)
 // A raised corner gathers a fold above the seam. A frown draws the
 // lower cheek into a separate valley, flanked by tissue on both sides.
 const smile=point(27,1597).mouthSmileLeft[2]
 assert.ok(smile<point(24,1597).mouthSmileLeft[2]-.15)
 assert.ok(smile<point(30,1597).mouthSmileLeft[2]-1)
 const frown=point(28,1584).mouthFrownLeft[2]
 assert.ok(frown<point(25,1584).mouthFrownLeft[2]-.4)
 assert.ok(frown<point(31,1584).mouthFrownLeft[2]-.2)
 assert.ok(point(7,1678).browDownLeft[2]<0)
 assert.ok(point(0,1572).mouthShrugLower[1]>3)
 for(const material of ['Sclera','Iris','Pupil'])assert.deepEqual(point(32,1658,95,material),{})
 for(const [x,y,z] of [[76,1620,40],[42,1652,-20],[1,1510,70],[17,1702,60]])assert.deepEqual(point(x,y,z),{})
})

test('pose preview uses real controls, returns to rest and leaves the source neutral',()=>{
 const settings={...bodyDefaults,height:1.55,detail:'portrait',hair:'bald'}
 const model=bodyModel(settings)
 const neutral=model.getObjectByName('Upper lip').geometry.attributes.position.array.slice()
 const {root}=rigBody(model,settings)
 const meshes=prepareFace(root,'local',settings)
 const control=(mesh,key)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]]
 const keys=new Set(meshes.flatMap(o=>Object.keys(o.morphTargetDictionary)))
 const oral=root.getObjectByName('OralInterior')
 const jaw=oral.geometry.morphAttributes.position[oral.morphTargetDictionary.jawForward]
 const zs=Array.from({length:jaw.count},(_,i)=>jaw.getZ(i))
 assert.equal(Math.min(...zs),0)
 assert.ok(Math.abs(Math.max(...zs)-4.35*settings.height/1780)<1e-7)
 for(const name of ['smile','focus','surprise','concern','puff','blink','neutral']){
  applyExpression(meshes,name,.5)
  const expected=portraitWeights(name,.5)
  for(const key of Object.keys(expected))assert.ok(keys.has(key),key)
  for(const m of meshes)for(const key in m.morphTargetDictionary){
   assert.equal(control(m,key),expected[key]??0)
  }
  if(name==='smile')assert.equal(control(oral,'jawOpen'),.12)
  if(name==='blink')assert.equal(control(oral,'jawOpen'),0)
 }
 assert.deepEqual(model.getObjectByName('Upper lip').geometry.attributes.position.array,neutral)
 model.traverse(m=>assert.ok(!m.isSkinnedMesh&&!m.morphTargetInfluences?.length))
 // A raised upper lip can expose the teeth even when the jaw stays still.
 const tracks=expressionTracks(root,[{}, {mouthUpperUpLeft:1}, {}],[0,.5,1])
 const patch=meshes.find(m=>Object.hasOwn(m.morphTargetDictionary,'lipAperture'))
 const track=tracks.find(t=>t.name.startsWith(patch.uuid))
 const n=patch.morphTargetInfluences.length,i=patch.morphTargetDictionary.lipAperture
 assert.ok(track.values[n+i]>.9)
 assert.equal(track.values[n*2+i],0)
 assert.deepEqual(expressionTracks(new Group(),[{mouthUpperUpLeft:1}],[0]),[])
})

test('Portrait-specific controls do not change the other generators',()=>{
 for(const detail of ['game','detailed']){
  const settings={...bodyDefaults,detail,hair:'bald'}
  const {root}=rigBody(bodyModel(settings),settings)
  const meshes=prepareFace(root,'local',settings)
  const keys=new Set(meshes.flatMap(m=>Object.keys(m.morphTargetDictionary)))
  assert.ok(keys.has('mouthSmileLeft'))
  for(const key of ['cheekPuff','mouthShrugUpper','mouthShrugLower','jawForward'])assert.ok(!keys.has(key))
 }
})
