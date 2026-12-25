import test from 'node:test'
import assert from 'node:assert/strict'
import {Raycaster,Vector3} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {localEyes} from '../src/eyeMotion.js'

const model=bodyModel({detail:'portrait',hair:'bald',height:1.78})
const point=(mesh,i)=>{
 const p=mesh.geometry.attributes.position
 return [p.getX(i)*1000,p.getY(i)*1000,p.getZ(i)*1000]
}
function pose(mesh,index,key){
 const [x,y,z]=point(mesh,index)
 const {name,userData}=mesh.material
 let result=[x,y,z]
 localEyes((k,dx,dy,dz)=>{
  if(k===key)result=[x+dx,y+dy,z+dz]
 },name,x,y,true,userData.formaEye)
 return result
}

test('new lid arcs peak on opposite sides of the pupil and share a wet margin when widened',()=>{
 for(const side of ['Left','Right']){
  const eye=model.getObjectByName(side+' eye')
  const top=model.getObjectByName(side+' upper eyelid')
  const low=model.getObjectByName(side+' lower eyelid')
  const heights=mesh=>Array.from({length:37},(_,i)=>point(mesh,i)[1])
  const hi=heights(top),lo=heights(low)
  assert.ok(hi.indexOf(Math.max(...hi))<18)
  assert.ok(lo.indexOf(Math.min(...lo))>18)
  assert.ok(hi[18]-lo[18]>8&&hi[18]-lo[18]<9)
  for(let i=0;i<=36;i++){
   for(const [lid,row] of [[top,22],[low,0]]){
    const y=pose(lid,i,'eyeWide'+side)[1]
    const surface=pose(eye,row*73+i*2,'eyeWide'+side)[1]
    assert.ok(Math.abs(y-surface)<.001,side+' column '+i)
   }
  }
 }
})

test('existing cornea-v2 saves still blink and widen at the original contact line',()=>{
 for(const side of [-1,1]){
  const suffix=side>0?'Left':'Right'
  const deltas=y=>{
   const values={}
   localEyes((k,dx,dy,dz)=>{values[k]=[dx,dy,dz]},'Skin',32*side,y,true,'cornea-v2')
   return values
  }
  const upper=deltas(1664.6),lower=deltas(1655)
  assert.deepEqual(upper['eyeBlink'+suffix],[0,-7.55,1.45])
  assert.deepEqual(lower['eyeBlink'+suffix],[0,2.15,.98])
  assert.equal(upper['eyeWide'+suffix][1],1.68)
  assert.equal(lower['eyeWide'+suffix][1],-1.2)
 }
})

test('Portrait uses opaque corneal curvature, a pigmented limbus and a rolled wet lower margin',()=>{
 for(const side of ['Left','Right']){
  const get=part=>model.getObjectByName(side+' '+part)
  const eye=get('eye'),iris=get('iris'),pupil=get('pupil')
  for(const mesh of [eye,iris,pupil]){
   assert.equal(mesh.material.userData.formaEye,'cornea-v3')
   assert.equal(mesh.material.transparent,false)
   assert.ok(mesh.material.roughness<.25)
  }
  // Compare projection at the pupil, horizontal limbus and mid-sclera.
  const edge=144*24+36
  const pupilRadius=Math.abs(point(pupil,72*8+18)[0]-point(pupil,72*8+54)[0])/2
  assert.ok(pupilRadius>2.3&&pupilRadius<2.5)
  assert.ok(pupil.material.roughness<iris.material.roughness&&iris.material.roughness<eye.material.roughness)
  const tip=point(pupil,0)[2],rim=point(iris,edge)[2]
  assert.ok(tip-rim>2.35&&tip-rim<2.9)
  assert.ok(rim>point(eye,73*11+55)[2])
  const pigment=iris.geometry.attributes.color
  assert.ok(pigment.getY(edge)<.5*pigment.getY(144*17+36))
  // The top is under the upper lid, even beneath a broad frontal light.
  const meanArc=start=>Array.from({length:15},(_,j)=>pigment.getY(144*17+(start+j)%144))
   .reduce((a,b)=>a+b)/15
  assert.ok(meanArc(137)<.8*meanArc(65))
  const {normal,color}=eye.geometry.attributes
  // The normals turn back at the meniscus, producing a light-dependent glint.
  assert.ok(normal.getY(53)>.2&&normal.getY(53+3*73)<-.1)
  assert.ok(color.getX(53)>color.getY(53)*1.6)
  assert.ok(color.getY(53+73*11)>color.getY(53))
 }
})

test('the widening white stays behind the iris throughout a surprised expression',()=>{
 const ray=new Raycaster(new Vector3(),new Vector3(0,0,-1))
 for(const side of ['Left','Right']){
  const get=part=>model.getObjectByName(side+' '+part),iris=get('iris'),eye=get('eye')
  const [cx,cy]=point(iris,0)
  const posed=eye.clone()
  posed.geometry=eye.geometry.clone()
  const p=posed.geometry.attributes.position
  const wide=Array.from({length:p.count},(_,i)=>pose(eye,i,'eyeWide'+side))
  for(const f of [.25,.5,.75,1]){
   for(let i=0;i<p.count;i++){
    const start=point(eye,i)
    p.setXYZ(i,...wide[i].map((end,j)=>(start[j]+f*(end-start[j]))/1000))
   }
   posed.geometry.computeBoundingSphere()
   // Cast through the newly exposed lower sector and either side of
   // the pupil. Leave the tear meniscus at the lash line out of the test.
   for(const x of [-3,-1,1,3])for(const y of [-3.1-f,-2,.5,2.65]){
    ray.ray.origin.set((cx+x)/1000,(cy+y)/1000,.2)
    const disk=ray.intersectObject(iris)[0],white=ray.intersectObject(posed)[0]
    assert.ok(disk&&white&&disk.distance<white.distance,side+' '+[f,x,y])
   }
  }
 }
})

test('a wide eye uncovers the round iris and both rows of lashes follow the correct lid',()=>{
 for(const side of ['Left','Right']){
  const get=part=>model.getObjectByName(side+' '+part)
  const upper=get('upper eyelid'),lower=get('lower eyelid'),iris=get('iris')
  for(const [sheet,sign,i] of [[upper,1,144*24],[lower,-1,144*24+72]]){
   const [x,y]=point(iris,i)
   assert.ok(sign*(y-point(sheet,18)[1])>.5)
   assert.ok(sign*(pose(sheet,18,'eyeWide'+side)[1]-y)>.1)
   assert.deepEqual(pose(iris,i,'eyeWide'+side).slice(0,2),[x,y])
  }
  const lashes=get('brow')
  const upperRoot=385*10,lowerRoot=(385+77)*10
  for(let index=upperRoot;index<lashes.geometry.attributes.position.count;index++){
   const direction=index<lowerRoot?-1:1
   const y=point(lashes,index)[1]
   for(const action of ['eyeBlink','eyeSquint']){
    assert.ok(direction*(pose(lashes,index,action+side)[1]-y)>0)
   }
  }
  const key='cheekSquint'+side,eye=get('eye')
  for(let col=0;col<=36;col++){
   const top=pose(upper,col,key)[1],white=pose(eye,22*73+col*2,key)[1]
   assert.ok(Math.abs(top-white)<.001)
  }
 }
})
