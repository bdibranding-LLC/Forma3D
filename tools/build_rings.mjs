// Header and material-separated binary geometry in the local finger frame.
import {readFileSync} from 'node:fs'
import {buildRing} from '../src/ringMesh.js'

const requests=JSON.parse(readFileSync(0,'utf8'))
if(!Array.isArray(requests)||requests.length>128)throw Error('Invalid ring requests.')
const blocks=[]
const bytes=array=>Buffer.from(array.buffer,array.byteOffset,array.byteLength)
const header=requests.map(({piece,rx,rz})=>buildRing(piece,rx,rz).children.map(({name,geometry,material})=>{
 const {position,normal}=geometry.attributes
 const indices=Uint32Array.from(geometry.index.array)
 blocks.push(bytes(position.array),bytes(normal.array),bytes(indices))
 return {name,color:material.color.toArray(),metalness:material.metalness,roughness:material.roughness,
  vertices:position.count,triangles:indices.length/3}
}))
process.stdout.write(Buffer.concat([Buffer.from(JSON.stringify(header)+'\n'),...blocks]))
