import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Raycaster,Vector3} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {addMouthInterior} from '../src/mouthInterior.js'
import {applyExpression} from '../src/portraitExpressions.js'

test('Portrait crowns sit in scalloped gums and only the lower arch follows the jaw',()=>{
 const {root}=rigBody(bodyModel({detail:'portrait',hair:'bald',height:1.78}))
 const meshes=prepareFace(root,'local')
 const interior=root.getObjectByName('OralInterior')
 const {attributes:{position,color,normal},index,morphAttributes}=interior.geometry
 const jaw=morphAttributes.position[interior.morphTargetDictionary.jawOpen]
 assert.ok(normal.array.every(Number.isFinite))
 // Inspect connected surfaces without depending on the order of the
 // teeth, gum bands, tongue and lining in the exported vertex buffer.
 const edges=Array.from({length:position.count},()=>[])
 for(let i=0;i<index.count;i+=3){
  const [a,b,c]=[index.getX(i),index.getX(i+1),index.getX(i+2)]
  edges[a].push(b,c);edges[b].push(a,c);edges[c].push(a,b)
 }
 const seen=new Set(),arches=[[],[]]
 for(let i=0;i<edges.length;i++){
  if(seen.has(i))continue
  const island=new Set([i])
  for(const v of island){
   seen.add(v)
   for(const j of edges[v])island.add(j)
  }
  const delta=jaw.getY(i),vertices=[...island]
  if(vertices.some(j=>jaw.getY(j)!==delta))continue
  const lower=Number(delta<0)
  assert.ok(Math.abs(delta+.0215*lower)<1e-6)
  arches[lower].push(vertices)
 }
 for(const [lower,arch] of arches.entries()){
  // Classify by chroma so shadowed premolars remain distinct from gum.
  const enamel=arch.filter(ids=>ids.every(i=>color.getY(i)>.65*color.getX(i)))
  assert.equal(enamel.length,10)
  const gum=arch.filter(ids=>!enamel.includes(ids))
  assert.equal(gum.length,1)
  const margin=x=>Math.min(...gum[0].filter(i=>Math.abs(position.getX(i)-x)<.0006)
   .map(i=>(lower?-1:1)*position.getY(i)))
  assert.ok(margin(lower?.00275:.0042)-margin(0)>.002)
  const z=enamel.map(ids=>Math.max(...ids.map(i=>position.getZ(i))))
  assert.ok(Math.max(...z)-Math.min(...z)>.01)
  const light=enamel.map(ids=>Math.max(...ids.map(i=>color.getY(i))))
  assert.ok(Math.min(...light)<.65*Math.max(...light))
 }
 const probe=(x,y)=>new Raycaster(new Vector3(x*.001,y*.001,.15),new Vector3(0,0,-1))
  .intersectObjects(meshes,false)[0]
 for(const side of [-1,1])assert.notEqual(probe(3*side,1592).object,interior)
 applyExpression(meshes,'smile',1)
 for(const side of [-1,1]){
  const tooth=probe(3*side,1592)
  assert.equal(tooth.object,interior)
  assert.ok(color.getY(tooth.face.a)>.4)
  assert.equal(Math.abs(jaw.getY(tooth.face.a)),0)
  // No skin peeking through the outer lip corners.
  assert.ok(probe(21*side,1596).object.name.startsWith('Oral'))
 }
})

test('Portrait lip pigment meets the surrounding skin and the smile stays rounded',()=>{
 const model=bodyModel({detail:'portrait',hair:'bald',height:1.78,skin:'#774834'})
 const skin=model.getObjectByName('Head sculpt').material.color
 for(const name of ['Upper lip','Lower lip']){
  const lip=model.getObjectByName(name)
  const {color}=lip.geometry.attributes
  assert.ok(lip.material.color.equals(skin))
  // Compare the centre of the coloured pad with the transition to skin.
  const middle=4*61+30,edge=8*61+30
  assert.ok(color.getY(middle)<.78*color.getX(middle))
  assert.ok(color.getY(edge)>.9*color.getX(edge))
  assert.ok(color.getY(edge)>.8)
 }
 const {root}=rigBody(model)
 const meshes=prepareFace(root,'local')
 const lips=meshes.find(m=>m.material.name==='Lips')
 const positions=lips.geometry.attributes.position
 const left=Array.from({length:positions.count},(_,i)=>i)
  .filter(i=>positions.getX(i)>.02399).sort((a,b)=>positions.getY(a)-positions.getY(b))[8]
 const rest=lips.getVertexPosition(left,new Vector3())
 applyExpression(meshes,'smile',1)
 const delta=lips.getVertexPosition(left,new Vector3()).sub(rest)
 assert.ok(delta.x>.002&&delta.x<.004)
 assert.ok(delta.z<-.002)

 // Follow a point on the outer rim through both poses. Skin immediately
 // above it must remain level with the lip, even when the mouth opens.
 for(const side of [-1,1]){
  let edge=-1
  for(let i=0;i<positions.count;i++){
   if(Math.abs(positions.getX(i)-side*.0208)>.00001)continue
   if(edge<0||positions.getY(i)>positions.getY(edge))edge=i
  }
  assert.ok(edge>=0)
  for(const name of ['smile','surprise']){
   applyExpression(meshes,name,1)
   const {x,y,z}=lips.getVertexPosition(edge,new Vector3())
   const ray=new Raycaster(new Vector3(x,y+.00018,.15),new Vector3(0,0,-1))
   const hit=ray.intersectObjects(meshes,false)[0]
   assert.equal(hit.object.material.name,'Skin')
   assert.ok(Math.abs(z-hit.point.z)<.00055,name+' lip corner')
  }
 }
})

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
