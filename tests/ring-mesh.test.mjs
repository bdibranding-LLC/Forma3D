import {test} from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {Vector3} from 'three'
import {buildRing} from '../src/ringMesh.js'
import {newRing,ringStyles,ringSides,fingers} from '../src/rings.js'
import fit from '../src/ringFit.json' with {type:'json'}

const styles=Object.keys(ringStyles)

// Work in the XZ plane scaled by finger radius. If every triangle is
// separated from the origin, the nearest point is on one of its edges.
function inspect(group,rx,rz){
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3()
 let inner=Infinity,side=0,top=0,half=0,facing=1,lengthError=0,triangles=0
 for(const mesh of group.children){
  const g=mesh.geometry
  assert.equal(mesh.name,mesh.material.name)
  assert(mesh.position.lengthSq()===0&&mesh.scale.equals(new Vector3(1,1,1))&&mesh.quaternion.w===1)
  const {position:p,normal}=g.attributes,ix=g.index.array
  assert.equal(p.count,normal.count)
  assert.equal(ix.length%3,0)
  triangles+=ix.length/3
  for(let i=0;i<ix.length;i+=3){
   a.fromBufferAttribute(p,ix[i])
   b.fromBufferAttribute(p,ix[i+1]).sub(a)
   c.fromBufferAttribute(p,ix[i+2]).sub(a)
   b.cross(c).normalize()
   for(let j=0;j<3;j++){
    const v=ix[i+j],w=ix[i+(j+1)%3]
    n.fromBufferAttribute(normal,v)
    facing=Math.min(facing,b.dot(n))
    lengthError=Math.max(lengthError,Math.abs(1-n.length()))
    const x=p.getX(v)/rx,z=p.getZ(v)/rz
    assert(x*a.x/rx+z*a.z/rz>0)
    const dx=p.getX(w)/rx-x,dz=p.getZ(w)/rz-z
    const t=Math.min(1,Math.max(0,-(x*dx+z*dz)/(dx*dx+dz*dz||1)))
    inner=Math.min(inner,(x+t*dx)**2+(z+t*dz)**2)
    side=Math.max(side,Math.abs(p.getX(v))-rx)
    top=Math.max(top,p.getZ(v)-rz)
    half=Math.max(half,Math.abs(p.getY(v)))
   }
  }
 }
 assert(inner>=1&&inner<1.002,group.name+' bore')
 assert(side<.001&&top<.004&&half<.0042,group.name+' envelope')
 assert(facing>.8&&lengthError<1e-5,group.name+' normals')
 assert(triangles>0&&triangles<7000,group.name+' triangle count')
}

test('all five styles clear the fitted finger openings at minimum, default and maximum width',()=>{
 for(const side of ringSides)for(const finger of fingers)for(const style of styles){
  const {rx,rz}=fit[side][finger],piece=newRing(side,finger,style)
  for(const width of [2,piece.width,6])inspect(buildRing({...piece,width},rx,rz),rx,rz)
 }
})

test('custom metal and stone finishes preserve the fit, while the width alters the shank',()=>{
 const {rx,rz}=fit.left.index
 for(const style of styles){
  const piece=newRing('left','index',style)
  const custom={...piece,metal:'#f17436',stone:'#225588',roughness:.65}
  const a=buildRing(piece,rx,rz),b=buildRing(custom,rx,rz)
  const metal=b.getObjectByName('Metal'),stone=b.getObjectByName('Stone')
  assert.equal(metal.material.roughness,.65)
  assert.equal(metal.material.color.getHexString(),'f17436')
  assert.equal(!!stone,style!=='band')
  if(stone)assert.equal(stone.material.color.getHexString(),'225588')
  for(const mesh of b.children){
   assert.deepEqual(mesh.geometry.attributes.position.array,a.getObjectByName(mesh.name).geometry.attributes.position.array)
  }
  const wide=buildRing({...custom,width:6},rx,rz).getObjectByName('Metal')
  assert.notDeepEqual(metal.geometry.attributes.position.array,wide.geometry.attributes.position.array)
 }
 assert.throws(()=>buildRing(newRing(),Number.NaN,rz))
 assert.throws(()=>buildRing(newRing(),rx,0))
 assert.throws(()=>buildRing({...newRing(),width:12},rx,rz))
})

test('ring export matches the viewer across materials, indices, positions and normals',()=>{
 const requests=styles.map((style,i)=>{
  const piece=newRing('right',fingers[i],style)
  const {rx,rz}=fit[piece.side][piece.finger]
  return {piece,rx,rz}
 })
 const result=spawnSync(process.execPath,['tools/build_rings.mjs'],{
  input:JSON.stringify(requests),maxBuffer:8*1024*1024,windowsHide:true
 })
 if(result.error)throw result.error
 assert.equal(result.status,0,String(result.stderr))
 const bytes=result.stdout
 let offset=bytes.indexOf(10)+1
 const header=JSON.parse(bytes.subarray(0,offset).toString())
 assert.equal(header.length,requests.length)
 for(const [i,{piece,rx,rz}] of requests.entries()){
  const parts=buildRing(piece,rx,rz).children
  assert.equal(header[i].length,parts.length)
  for(const [k,{name,geometry,material}] of parts.entries()){
   const {position,normal}=geometry.attributes
   const indices=Uint32Array.from(geometry.index.array)
   assert.deepEqual(header[i][k],{name,color:material.color.toArray(),metalness:material.metalness,
    roughness:material.roughness,vertices:position.count,triangles:indices.length/3})
   for(const array of [position.array,normal.array,indices]){
    const end=offset+array.byteLength
    assert(bytes.subarray(offset,end).equals(Buffer.from(array.buffer,array.byteOffset,array.byteLength)),name)
    offset=end
   }
  }
 }
 assert.equal(offset,bytes.length)
})
