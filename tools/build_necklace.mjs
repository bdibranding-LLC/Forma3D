// Private Blender bridge. A JSON line describes packed little-endian vertex
// and triangle buffers following it. The fitting math lives in the viewport.
import {readFileSync} from 'node:fs'
import {BufferGeometry,BufferAttribute,Mesh} from 'three'
import {buildNecklace,pendantTransform} from '../src/necklaceMesh.js'

const input=readFileSync(0)
const end=input.indexOf(10)
const {settings,surfaces,bounds}=JSON.parse(input.toString('utf8',0,end))
const data=input.buffer.slice(input.byteOffset+end+1,input.byteOffset+input.length)
const groups={skin:[],shirt:[],jacket:[]}
let offset=0
for(const {layer,vertices,triangles} of surfaces) {
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new BufferAttribute(new Float32Array(data,offset,3*vertices),3))
  offset+=12*vertices
  geometry.setIndex(new BufferAttribute(new Uint32Array(data,offset,3*triangles),1))
  offset+=12*triangles
  groups[layer].push(new Mesh(geometry))
}
if(offset!==data.byteLength)throw Error('Unexpected necklace surface data.')
const group=buildNecklace(settings,groups)
const meshes=[],blocks=[]
group.updateMatrixWorld(true)
group.traverse(obj=>{
  if(!obj.isMesh)return
  const {material,name}=obj
  const geometry=obj.geometry.clone().applyMatrix4(obj.matrixWorld)
  const positions=geometry.attributes.position.array
  const ids=geometry.index?Uint32Array.from(geometry.index.array):
    Uint32Array.from({length:positions.length/3},(_,i)=>i)
  meshes.push({name,color:material.color.toArray(),metalness:material.metalness,
    roughness:material.roughness,vertices:positions.length/3,triangles:ids.length/3})
  blocks.push(Buffer.from(positions.buffer,positions.byteOffset,positions.byteLength),Buffer.from(ids.buffer))
})
const charm=bounds?pendantTransform(group,...bounds).toArray():null
const header={meshes,linkStarts:group.userData.linkStarts,charm}
process.stdout.write(Buffer.concat([Buffer.from(JSON.stringify(header)+'\n'),...blocks]))
