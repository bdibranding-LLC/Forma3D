import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Float32BufferAttribute,Group,Mesh,Raycaster,Texture,Vector3} from 'three'
import {bodyFile,poseOptions} from '../src/poses.js'
import {applySculpt} from '../src/liveSculpt.js'

function insert(pose){
 const bytes=readFileSync(new URL('../public'+bodyFile(pose,true,true),import.meta.url))
 const length=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+length))
 const node=doc.nodes.find(n=>n.name==='InnerEyelids')
 const part=doc.meshes[node.mesh].primitives[0]
 function read(id){
   const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
   const offset=bytes.byteOffset+28+length+(v.byteOffset||0)+(a.byteOffset||0)
   const ArrayType={5126:Float32Array,5123:Uint16Array,5125:Uint32Array}[a.componentType]
   return new ArrayType(bytes.buffer,offset,a.count*(a.type==='VEC3'?3:1)).slice()
 }
 const geo=new BufferGeometry()
 geo.setIndex(new BufferAttribute(read(part.indices),1))
 geo.setAttribute('position',new Float32BufferAttribute(read(part.attributes.POSITION),3))
 const mesh=new Mesh(geo)
 mesh.name=node.name
 const group=new Group()
 group.add(mesh)
 const eye=new Mesh(geo.clone())
 eye.name='Eye_L'
 eye.material.map=new Texture()
 group.add(eye)
 return {group,mesh}
}

for(const [pose] of poseOptions)test(pose+' fills both lower tear-duct pockets and preserves that fit on reset',()=>{
 const entry=insert(pose),geo=entry.mesh.geometry
 const xyz=geo.attributes.position.array,original=xyz.slice()
 const front=(x,y)=>new Raycaster(new Vector3(x/1000,y/1000,.15),new Vector3(0,0,-1))
   .intersectObject(entry.mesh)[0]?.point.z*1000
 applySculpt(entry,{})
 const neutral=xyz.slice()
 for(let i=0;i<xyz.length;i+=3){
   assert.equal(original[i],xyz[i])
   assert.equal(original[i+1],xyz[i+1])
   if(original[i+2]<.089)assert.equal(original[i+2],xyz[i+2])
   assert.ok(xyz[i+2]<.099)
 }
 const {color}=geo.attributes
 assert.ok(entry.mesh.material.vertexColors)
 assert.equal(entry.mesh.material.map,entry.group.getObjectByName('Eye_L').material.map)
 const uv=geo.attributes.uv
 const tissue=[0,0],sclera=[0,0]
 for(let i=0;i<color.count;i++){
   assert.ok(uv.getX(i)>.07&&uv.getX(i)<.19,'sample the white margin, away from the iris')
   assert.ok(uv.getY(i)>.22&&uv.getY(i)<.78)
   const x=xyz[3*i]*1000,side=x<0?0:1
   if(xyz[3*i+2]<.094)continue
   if(Math.abs(x)<15.2&&color.getX(i)-color.getY(i)>.17)tissue[side]++
   if(Math.abs(x)>20.5&&color.getY(i)>.99&&color.getX(i)-color.getY(i)<.01)sclera[side]++
 }
 assert.ok(tissue.every(n=>n>0)&&sclera.every(n=>n>0))
 for(const side of [-1,1]){
   assert.ok(front(side*22,1646.6)>97)
   assert.ok(front(side*22,1650)<96.9,'no raised panel covering the sclera')
 }
 applySculpt(entry,{sculpt:{eyeSpacing:46,eyeOpening:45,eyeWidth:45,eyeTilt:30}})
 for(const side of [-1,1])assert.ok(front(side*23.7,1646.2)>96)
 applySculpt(entry,{sculpt:{headSize:100,eyeOpening:-100,eyeTilt:100,eyeWidth:-100,eyeSpacing:-100}})
 assert.ok(xyz.every(Number.isFinite))
 applySculpt(entry,{})
 assert.deepEqual(xyz,neutral)
 assert.equal(geo.attributes.color,color)
})
