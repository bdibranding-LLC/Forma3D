import {decodeStrands} from './denseGeometry.js'
import {adaptDrape} from './poseDrape.js'

self.onmessage=({data})=>{
 try{
  const {buffer,drape,key}=data
  const model=decodeStrands(drape?adaptDrape(buffer,drape,key):buffer,key)
  const transfer=[model.roots.buffer]
  for(const {positions,colors,vectors,bindings,indices} of model.chunks)
   transfer.push(positions.buffer,colors.buffer,vectors.buffer,bindings.buffer,indices.buffer)
  self.postMessage({model},transfer)
 }catch(e){self.postMessage({error:e.message})}
}
