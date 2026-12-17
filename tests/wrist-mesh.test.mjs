import test from 'node:test'
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {Vector3} from 'three'
import {buildWrist} from '../src/wristMesh.js'
import {newWristPiece,wristStyles} from '../src/wristwear.js'

const pieces=Object.entries(wristStyles).flatMap(([kind,styles])=>
 Object.keys(styles).map(style=>newWristPiece(kind,undefined,style)))

// Project a triangle into the normalized elliptical opening. Each face stays
// in a single half-plane away from the origin, so the closest point is on
// one of its edges. Testing just the vertices can miss a chord through skin.
function checkMesh(piece,rx,rz){
 const group=buildWrist(piece,rx,rz)
 assert(group.children.length>=2&&group.children.length<=6)
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),n=new Vector3()
 let nearest=Infinity,halfWidth=0,top=0,facing=1,lengthError=0,triangles=0
 for(const {geometry} of group.children){
  const {position:p,normal}=geometry.attributes,ix=geometry.index.array
  assert.equal(normal.count,p.count)
  assert.equal(ix.length%3,0)
  triangles+=ix.length/3
  for(let k=0;k<ix.length;k+=3){
   a.fromBufferAttribute(p,ix[k])
   b.fromBufferAttribute(p,ix[k+1]).sub(a)
   c.fromBufferAttribute(p,ix[k+2]).sub(a)
   b.cross(c).normalize()
   for(let i=0;i<3;i++){
    const j=ix[k+i],next=ix[k+(i+1)%3]
    n.fromBufferAttribute(normal,j)
    facing=Math.min(facing,b.dot(n))
    lengthError=Math.max(lengthError,Math.abs(n.length()-1))
    halfWidth=Math.max(halfWidth,Math.abs(p.getY(j)))
    top=Math.max(top,p.getZ(j)-rz)
    const x=p.getX(j)/rx,z=p.getZ(j)/rz
    assert(x*a.x/rx+z*a.z/rz>0,piece.style)
    const u=p.getX(next)/rx-x,v=p.getZ(next)/rz-z
    const t=Math.min(1,Math.max(0,-(x*u+z*v)/(u*u+v*v||1)))
    nearest=Math.min(nearest,(x+t*u)**2+(z+t*v)**2)
   }
  }
 }
 const watch=piece.kind==='watch'
 assert(triangles>0&&triangles<25000,piece.style)
 assert(facing>.75&&lengthError<1e-5,piece.style)
 assert(nearest>=1,piece.style+' inside wrist ellipse')
 assert(halfWidth<=(watch?.019:.005),piece.style)
 assert(top<=(watch?.009:.006),piece.style)
}

test('all wrist styles leave an open, fitted bore with outward faces on bare wrists and sleeves',()=>{
 for(const piece of pieces)for(const [rx,rz] of [[.034,.029],[.032,.026],[.046,.043],[.026,.022]])
  checkMesh(piece,rx,rz)
 assert.throws(()=>buildWrist(pieces[0],NaN,.029))
 assert.throws(()=>buildWrist(pieces[0],.034,0))
})

test('switching wrists and finishes preserves the fit and readable face orientation',()=>{
 for(const piece of pieces){
  const custom={...piece,side:piece.side==='left'?'right':'left',metal:'#33aaff',band:'#232024',dial:'#889933',roughness:.47}
  const original=buildWrist(piece,.034,.029),edited=buildWrist(custom,.034,.029)
  for(const {name,geometry} of original.children){
   const mesh=edited.getObjectByName(name)
   assert.deepEqual(mesh.geometry.attributes.position.array,geometry.attributes.position.array)
   if(['Metal','Band','Dial'].includes(name))
    assert.equal(mesh.material.color.getHexString(),custom[name.toLowerCase()].slice(1))
  }
  assert.equal(edited.getObjectByName('Metal').material.roughness,.47)
  assert.equal(!!edited.getObjectByName('Dial'),piece.kind==='watch')
  assert(edited.getObjectByName('Band'))
 }
})

test('Blender bridge preserves every material, indexed triangle, vertex and normal in request order',()=>{
 const requests=pieces.map(piece=>({piece,rx:.034,rz:.029}))
 const result=spawnSync(process.execPath,['tools/build_wrist.mjs'],{
  input:JSON.stringify(requests),maxBuffer:16*1024*1024,windowsHide:true
 })
 if(result.error)throw result.error
 assert.equal(result.status,0,String(result.stderr))
 const bytes=result.stdout
 let offset=bytes.indexOf(10)+1
 const header=JSON.parse(bytes.subarray(0,offset).toString())
 assert.equal(header.length,requests.length)
 for(const [i,{piece,rx,rz}] of requests.entries()){
  const parts=buildWrist(piece,rx,rz).children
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
