// Binary bridge for Blender. No filenames or executable code come from the mesh.
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {fitGarment,readGarmentReference} from '../src/garmentFit.js'
import {fitStandaloneShirt,fitHoodFold} from '../src/standaloneShirt.js'

const [slot,pose]=process.argv.slice(2)
const raw=buffer=>buffer.buffer.slice(buffer.byteOffset,buffer.byteOffset+buffer.byteLength)
const positions=new Float32Array(raw(readFileSync(0)))
if(slot==='standalone-shirt' || slot==='hood-fold'){
  if(slot==='hood-fold') fitHoodFold(positions.subarray(0,8856*3),positions.subarray(8856*3))
  else fitStandaloneShirt(positions)
  process.stdout.write(Buffer.from(positions.buffer))
}else{
  const reference=readFileSync(process.env.FORMA_LIBRARY?join(process.env.FORMA_LIBRARY,'public/studio/garment-reference.bin'):new URL('../public/studio/garment-reference.bin',import.meta.url))
  const fit=fitGarment(positions,slot,[pose],readGarmentReference(raw(reference)))
  process.stdout.write(Buffer.from(fit[pose].buffer))
}
