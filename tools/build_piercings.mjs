// Private Blender bridge. Skin triangles keep the exact order of the two
// verified Brandon preview meshes. Split corners preserve their own normals.
import {readFileSync} from 'node:fs'
import {BufferAttribute,BufferGeometry,Mesh} from 'three'
import {buildPiercing} from '../src/piercingMesh.js'
import {validPiercings} from '../src/piercings.js'

const input=readFileSync(0)
const end=input.indexOf(10)
const {recipes,counts}=JSON.parse(input.toString('utf8',0,end))
if(!validPiercings(recipes))throw Error('Invalid piercing settings.')
let offset=input.byteOffset+end+1
const surfaces={}
for(const [key,corners] of Object.entries(counts)){
  const geometry=new BufferGeometry()
  for(const attribute of ['position','normal']){
    const data=new Float32Array(input.buffer.slice(offset,offset+12*corners))
    geometry.setAttribute(attribute,new BufferAttribute(data,3))
    offset+=12*corners
  }
  geometry.setIndex(new BufferAttribute(Uint32Array.from({length:corners},(_,i)=>i),1))
  surfaces[key]=new Mesh(geometry)
  surfaces[key].name=key==='head'?'Head':'Torso'
}
if(offset!==input.byteOffset+input.byteLength)throw Error('Unexpected piercing surface data.')

const pieces=[],blocks=[]
const bytes=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength)
for(const [i,recipe] of recipes.entries()){
  if(!recipe.enabled)continue
  const group=recipe.style==='import'
    ? await (await import('./import_piercing.mjs')).buildImportedPiercing(recipe,surfaces)
    : buildPiercing(recipe,surfaces)
  if(group.children.length!==(recipe.side==='both'?2:1))throw Error('Missing piercing mount.')
  group.updateMatrixWorld(true)
  for(const side of group.children){
    const parts=[]
    side.traverse(obj=>{
      if(!obj.isMesh)return
      const geometry=obj.geometry.clone().applyMatrix4(obj.matrixWorld)
      const {material}=obj
      const p=geometry.attributes.position
      if(!geometry.attributes.normal)geometry.computeVertexNormals()
      const normal=geometry.attributes.normal
      const indices=geometry.index?Uint32Array.from(geometry.index.array):Uint32Array.from({length:p.count},(_,j)=>j)
      const packed=attribute=>{
        if(attribute.array instanceof Float32Array&&!attribute.isInterleavedBufferAttribute)return bytes(attribute.array)
        return bytes(Float32Array.from({length:3*p.count},(_,j)=>attribute.getComponent(Math.floor(j/3),j%3)))
      }
      parts.push({name:obj.name||'Metal',cut:geometry.hasAttribute('gemPoint'),color:material.color.toArray(),metalness:material.metalness,
        roughness:material.roughness,flat:!!material.flatShading,vertices:p.count,triangles:indices.length/3})
      blocks.push(packed(p),packed(normal),bytes(indices))
    })
    if(!parts.length||!side.userData.anchor)throw Error('Incomplete piercing geometry.')
    pieces.push({recipe:i,anchor:side.userData.anchor,parts})
  }
}
process.stdout.write(Buffer.concat([Buffer.from(JSON.stringify(pieces)+'\n'),...blocks]))
