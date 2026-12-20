import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Vector3} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {addMouthInterior} from '../src/mouthInterior.js'

test('the closed lips hide the dental arch and opening the jaw reveals the teeth and tongue',()=>{
 const {root}=rigBody(bodyModel())
 const meshes=prepareFace(root,'local')
 const interior=root.getObjectByName('OralInterior')
 const lips=meshes.find(m=>m.material.name==='Lips')
 const rim=root.getObjectByName('OralRim')
 assert.deepEqual(rim.morphTargetDictionary,lips.morphTargetDictionary)
 for(const m of [interior,rim]){
  assert.equal(m.skeleton,lips.skeleton)
  assert.ok(m.bindMatrix.equals(lips.bindMatrix))
  const {skinIndex,skinWeight,normal}=m.geometry.attributes
  assert.ok(normal.array.every(Number.isFinite))
  for(let i=0;i<skinIndex.count;i++){
   assert.equal(m.skeleton.bones[skinIndex.getX(i)].name,'Head')
   assert.equal(skinWeight.getX(i),1)
  }
 }
 const hit=y=>new Raycaster(new Vector3(.003,y*.001,.15),new Vector3(0,0,-1))
  .intersectObjects(meshes,false)[0]
 const heights=[1591,1585,1575,1572]
 for(const y of heights)assert.ok(!hit(y).object.name.startsWith('Oral'))
 for(const m of meshes)for(const name of ['jawOpen','lipAperture']){
  const channel=m.morphTargetDictionary[name]
  if(channel!==undefined)m.morphTargetInfluences[channel]=1
 }
 const [upper,lining,tongue,lower]=heights.map(y=>{
  const {object,face}=hit(y)
  assert.equal(object,interior)
  return interior.geometry.morphAttributes.position[0].getY(face.a)
 })
 assert.ok(Math.abs(upper)<1e-7)
 assert.ok(Math.abs(lower+.0215)<1e-6)
 assert.ok(lower<tongue&&tongue<upper)
 assert.ok(lower<lining&&lining<upper)
})

test('missing lips and repeated calls never produce detached or duplicate teeth',()=>{
 const fit={unit:.001,base:0}
 assert.deepEqual(addMouthInterior(new Group(),'studio',fit,null),[])
 const {root}=rigBody(bodyModel())
 prepareFace(root,'local')
 assert.deepEqual(addMouthInterior(root,'local',fit,null),[])
})

test('the tongue can rise, retract and pass the lips with a fixed jaw while the teeth and lining stay still',()=>{
 const {root}=rigBody(bodyModel())
 const meshes=prepareFace(root,'local')
 const interior=root.getObjectByName('OralInterior')
 const key=name=>interior.geometry.morphAttributes.position[interior.morphTargetDictionary[name]]
 const direct=['tongueOut','tongueUp','tongueDown','tongueLeft','tongueRight'].map(key)
 function pose(changes){
  const values={jawOpen:.57,lipAperture:1,...changes}
  for(const m of meshes)for(const [name,i] of Object.entries(m.morphTargetDictionary))
   m.morphTargetInfluences[i]=values[name]??0
 }
 function probe(y){
  const ray=new Raycaster(new Vector3(.003,y*.001,.15),new Vector3(0,0,-1))
  const hit=ray.intersectObjects(meshes,false)[0]
  assert.equal(hit.object,interior)
  return hit
 }
 pose({})
 const upper=probe(1591),lower=probe(1581),lining=probe(1589)
 for(const {face} of [upper,lower,lining]){
  for(const target of direct)for(const i of [face.a,face.b,face.c])
   assert.equal(new Vector3().fromBufferAttribute(target,i).length(),0)
 }
 assert.equal(key('jawLeft').getX(upper.face.a),0)
 assert.ok(key('jawLeft').getX(lower.face.a)>.0029)
 assert.equal(key('jawLeft').getX(lower.face.a),-key('jawRight').getX(lower.face.a))
 const rest=probe(1584)
 pose({tongueUp:1})
 assert.ok(probe(1589).point.z>lining.point.z+.002)
 pose({tongueDown:1})
 assert.ok(probe(1584).point.z<rest.point.z-.002)
 pose({tongueOut:.5})
 const middle=probe(1584)
 assert.ok(middle.point.z>rest.point.z+.01&&middle.point.z<.1)
 pose({tongueOut:1})
 assert.ok(probe(1584).point.z>.104)
})

test('lateral tongue poses move the same tip in opposite directions across character scales',()=>{
 for(const height of [1.51,2.07]){
  const {root}=rigBody(bodyModel({height}))
  prepareFace(root,'local')
  const mesh=root.getObjectByName('OralInterior')
  const index=mesh.morphTargetDictionary
  const forward=mesh.geometry.morphAttributes.position[index.tongueOut]
  let tip=0,base=0
  for(let i=0;i<forward.count;i++){
   if(forward.getZ(i)>forward.getZ(tip))tip=i
   if(forward.getZ(i)>0&&(!forward.getZ(base)||forward.getZ(i)<forward.getZ(base)))base=i
  }
  const x=i=>mesh.getVertexPosition(i,new Vector3()).x
  const rest=x(tip),anchor=x(base)
  for(const [name,sign] of [['tongueLeft',1],['tongueRight',-1]]){
   mesh.morphTargetInfluences[index[name]]=1
   assert.ok(Math.abs((x(tip)-rest)*sign-.008*height/1.78)<1e-6)
   assert.ok(Math.abs(x(base)-anchor)<.0001)
   mesh.morphTargetInfluences[index[name]]=0
  }
 }
})
