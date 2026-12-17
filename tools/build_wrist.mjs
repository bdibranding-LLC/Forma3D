// Emit the viewer geometry in local wrist coordinates. The Blender reader
// applies the wrist frame after reading each material's three binary blocks.
import {readFileSync} from 'node:fs'
import {buildWrist} from '../src/wristMesh.js'
import {validWristPiece} from '../src/wristwear.js'

const requests=JSON.parse(readFileSync(0,'utf8'))
if(!Array.isArray(requests)||requests.length>128)throw Error('Invalid wrist mesh requests.')
const blocks=[]
const bytes=array=>Buffer.from(array.buffer,array.byteOffset,array.byteLength)
const header=requests.map(({piece,rx,rz})=>{
 if(!validWristPiece(piece))throw Error('Invalid wrist accessory.')
 return buildWrist(piece,rx,rz).children.map(({name,geometry,material})=>{
  const {position,normal}=geometry.attributes
  const indices=Uint32Array.from(geometry.index.array)
  blocks.push(bytes(position.array),bytes(normal.array),bytes(indices))
  return {name,color:material.color.toArray(),metalness:material.metalness,roughness:material.roughness,
   vertices:position.count,triangles:indices.length/3}
 })
})
process.stdout.write(Buffer.concat([Buffer.from(JSON.stringify(header)+'\n'),...blocks]))
