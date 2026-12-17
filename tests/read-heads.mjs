import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Group,Mesh,MeshStandardMaterial} from 'three'
import {bodyFile} from '../src/poses.js'

// Exercise the actual split UVs of both surfaces, in triangle order.
export function readHeads(pose,preset){
 const path=bodyFile(pose,preset!=='previous',preset==='matched')
 const data=readFileSync(new URL('../public'+path,import.meta.url))
 const n=data.readUInt32LE(12),doc=JSON.parse(data.subarray(20,20+n))
 function read(id){
   const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
   const offset=data.byteOffset+28+n+(v.byteOffset||0)+(a.byteOffset||0)
   const size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type]
   const Type={5126:Float32Array,5123:Uint16Array,5125:Uint32Array,5121:Uint8Array}[a.componentType]
   return new BufferAttribute(new Type(data.buffer,offset,a.count*size).slice(),size,!!a.normalized)
 }
 const group=new Group()
 for(const name of ['Head','BareHead']){
   const node=doc.nodes.find(p=>p.name===name),part=doc.meshes[node.mesh].primitives[0]
   const g=new BufferGeometry()
   g.setIndex(read(part.indices))
   for(const [k,attr] of Object.entries({position:'POSITION',normal:'NORMAL',uv:'TEXCOORD_0',tangent:'TANGENT',color:'COLOR_0'})){
     if(part.attributes[attr]!==undefined)g.setAttribute(k,read(part.attributes[attr]))
   }
   const m=new Mesh(g,new MeshStandardMaterial())
   m.name=name
   group.add(m)
 }
 return group
}
