import {fitGarment,readGarmentReference} from './garmentFit.js'

self.onmessage=async ({data:{slot,positions}})=>{
  try {
    const response=await fetch('/studio/garment-reference.bin')
    if (!response.ok) throw Error('Brandon’s garment reference is unavailable.')
    const ref=readGarmentReference(await response.arrayBuffer())
    const result=fitGarment(positions,slot,['a','t','relaxed'],ref)
    const buffers=new Set([result.a.buffer,result.t.buffer,result.relaxed.buffer])
    self.postMessage(result,[...buffers])
  } catch(error) {
    self.postMessage({error:error.message})
  }
}
