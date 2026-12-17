import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BoxGeometry,Group,Matrix4,Mesh,Raycaster,Vector3} from 'three'
import {readHeads} from './read-heads.mjs'
import {decodeStrands} from '../src/denseGeometry.js'
import {makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'
import {adaptDrape} from '../src/poseDrape.js'
import {prepareEarClearance} from '../src/earClearance.js'
import {buildPiercing} from '../src/piercingMesh.js'
import {newPiercing} from '../src/piercings.js'
import {applySculpt} from '../src/liveSculpt.js'
import {sculptFor} from '../src/sculpt.js'
import {fitGroom} from '../src/groomProportions.js'
import {headOffsetAt} from '../src/proportion.js'

function strands(){
  // Three guides of different lengths. The first spans a stud in one
  // segment, the second grows from behind it and the third misses it.
  const paths=[
    [[80,1640],[80,1625],[80,1615],[80,1610],[80,1590]],
    [[76,1620],[81,1620],[84,1600]],
    [[69,1630],[69,1610]]
  ]
  const n=paths.length,count=paths.flat().length
  const buffer=new ArrayBuffer(36+4*n+7*count)
  new DataView(buffer).setUint32(0,0x46485232)
  new Uint32Array(buffer,4,2).set([n,count])
  new Float32Array(buffer,12,6).set([0,1,0,.00001,.00001,.00001])
  const meta=new Uint8Array(buffer,36,4*n)
  paths.forEach((path,i)=>meta[4*i]=path.length)
  const xyz=new Uint16Array(buffer,36+n*4,count*3)
  paths.flat().forEach(([x,y],i)=>xyz.set([100*x,100*(y-1000),0],3*i))
  return makeGroom('hair:studio-3',decodeStrands(buffer),createHairDye())
}

test('preview comb keeps roots and both ribbon edges together, responds to hairline settings and releases the groom',()=>{
  const g=strands(),mesh=g.children[0],u=mesh.material.uniforms
  const {position,flow}=mesh.geometry.attributes
  const xyz=position.array.slice(),vectors=flow.array.slice()
  const group=new Group(),mount=new Group()
  mount.name='helix left'
  mount.position.set(.080,1.620,0)
  mount.add(new Mesh(new BoxGeometry(.002,.004,.004)))
  group.add(mount)
  const records=[{group}]
  assert.equal(prepareEarClearance(g,[]),false)
  assert.equal(prepareEarClearance(g,records),true)
  const bend=mesh.geometry.attributes.earBend
  assert.equal(u.earAxis,mesh.customDepthMaterial.uniforms.earAxis)
  assert.deepEqual(u.earAxis.value.toArray(),[1,0,0])
  for(let i=0;i<position.count;i+=2){
    assert.equal(bend.getX(i),bend.getX(i+1))
    assert.equal(bend.getY(i),bend.getY(i+1))
  }
  for(const k of [0,4,5,8,9])assert.equal(bend.getX(2*k),0)
  assert(bend.getX(2)>.001/.000002&&bend.getX(4)>.001/.000002)
  assert(bend.getX(6)>0&&bend.getX(6)<bend.getX(4))
  assert(bend.getX(12)<0)
  const before=bend.array.slice(),version=bend.version
  assert.equal(prepareEarClearance(g,records),false)
  assert.equal(bend.version,version)
  g.userData.setHairline((roots,params,surface,out)=>{out[2]=.012})
  assert.equal(prepareEarClearance(g,records),true)
  assert.equal(bend.getX(2),0)
  g.userData.setHairline(null)
  prepareEarClearance(g,records)
  assert.deepEqual(bend.array,before)
  assert.equal(prepareEarClearance(g,[]),true)
  assert.equal(u.earAxis.value.lengthSq(),0)
  assert.deepEqual(position.array,xyz)
  assert.deepEqual(flow.array,vectors)
  mount.name='lip left'
  assert.equal(prepareEarClearance(g,records),false)
})

test('[library] actual dense Lob 04 guides clear both helix huggies and long lobe crosses on sculpted Brandon',()=>{
  const file=path=>readFileSync(new URL('../public/'+path,import.meta.url))
  const pose=JSON.parse(file('studio/poses.json')).a
  const anchor=new Matrix4().fromArray(pose.hairMatrix)
  const group=readHeads('a','previous'),head=group.getObjectByName('Head')
  const p={source:'brandon',sculpt:{earSize:-51,craniumWidth:65,lipWidth:100}}
  applySculpt({group,head},p)
  const settings=sculptFor(p)
  const key='0468be7832015eea',bytes=file('hair/dense/'+key+'.hair')
  const buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  const g=makeGroom('hair:'+key,decodeStrands(adaptDrape(buffer,pose.drape,key),key),createHairDye())
  g.matrixAutoUpdate=false
  g.matrix.copy(anchor)
  fitGroom(g,anchor,settings)
  const pieces=[
    {...newPiercing('lobe','cross'),side:'both',size:24,drop:28},
    {...newPiercing('helix','huggie'),side:'both'}
  ].map(recipe=>({group:buildPiercing(recipe,{head})}))
  const metal=pieces.map(({group})=>group)
  const mounts=metal.flatMap(obj=>obj.children.map(m=>m.position.clone()))
  assert.equal(prepareEarClearance(g,pieces),true)
  function hits(id,adjusted){
    for(const {geometry,material} of g.children){
      const {position,earBend}=geometry.attributes
      const u=material.uniforms
      if(id>=position.count/2){id-=position.count/2;continue}
      const [a,b]=[id,id+1].map(k=>{
        const point=new Vector3().fromBufferAttribute(position,2*k).multiply(u.extent.value).add(u.lowCorner.value)
        point.applyMatrix4(g.matrixWorld)
        point.addScaledVector(new Vector3().fromArray(headOffsetAt(point.x*1000,point.y*1000,point.z*1000,settings)),.001)
        if(adjusted)point.addScaledVector(u.earAxis.value.clone().transformDirection(g.matrixWorld),earBend.getX(2*k)*.000002)
        return point
      })
      const dir=b.clone().sub(a).normalize(),length=b.distanceTo(a)
      return new Raycaster(a,dir,0,length).intersectObjects(metal).length+
        new Raycaster(b,dir.negate(),0,length).intersectObjects(metal).length
    }
  }
  // Segment indices in the full FHR2 file. Check the actual triangles,
  // independently of the solver's projected bounds.
  for(const id of [28796,33965,77658,9791,18558,18559,21116,120007,132967,114454,128640]){
    assert(hits(id,false)>0,'Original crossing '+id)
    assert.equal(hits(id,true),0,'Remaining crossing '+id)
  }
  assert.deepEqual(metal.flatMap(obj=>obj.children.map(m=>m.position)),mounts)
})
