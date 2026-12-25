// Load only when the user requests a neural render. Both the graph and its
// weights ship with the editor. Never resolve a checkpoint through a CDN.
import * as tf from '@tensorflow/tfjs'
import model from '../node_modules/@upscalerjs/default-model/models/model.json'
import weights from '../node_modules/@upscalerjs/default-model/models/group1-shard1of1.bin?url'
import {editorHeaders} from './editorSession.js'

export async function createFilmAI(width,height,signal){
 const response=await fetch(weights,{signal,headers:editorHeaders(),mode:'same-origin',redirect:'error'})
 if(!response.ok)throw Error('Could not load the local AI model. Reopen Forma3D.')
 const data=await response.arrayBuffer()
 await tf.ready()
 signal.throwIfAborted()
 const network=await tf.loadLayersModel(tf.io.fromMemory({
  modelTopology:model.modelTopology,weightData:data,weightSpecs:model.weightsManifest[0].weights
 }))
 const result=document.createElement('canvas')
 result.width=width*2
 result.height=height*2
 const ctx=result.getContext('2d',{alpha:false})
 // All convolutions are local. Retain a 16px halo around each interior
 // tile, then stitch only its core. Border pixels see true image edges.
 const step=192,pad=16
 async function enhance(input){
  const pixels=input.getContext('2d',{alpha:false})
  for(let y=0;y<height;y+=step)for(let x=0;x<width;x+=step){
   signal.throwIfAborted()
   const left=Math.max(0,x-pad),top=Math.max(0,y-pad)
   const w=Math.min(x+step+pad,width)-left,h=Math.min(y+step+pad,height)-top
   const dx=Math.min(step,width-x)*2,dy=Math.min(step,height-y)*2
   const src=pixels.getImageData(left,top,w,h)
   const prediction=tf.tidy(()=>{
    const image=tf.browser.fromPixels(src,3).toFloat().expandDims()
    const out=network.predict(image)
    return out.slice([0,(y-top)*2,(x-left)*2,0],[1,dy,dx,3]).clipByValue(0,255).round().toInt()
   })
   try{
    const rgb=await prediction.data()
    const patch=ctx.createImageData(dx,dy)
    for(let i=0,j=0;i<rgb.length;i+=3,j+=4){
     patch.data[j]=rgb[i];patch.data[j+1]=rgb[i+1];patch.data[j+2]=rgb[i+2];patch.data[j+3]=255
    }
    ctx.putImageData(patch,x*2,y*2)
   }finally{prediction.dispose()}
   if(signal.aborted)signal.throwIfAborted()
   await new Promise(done=>setTimeout(done,0))
  }
  return result
 }
 return {enhance,dispose(){network.dispose();result.width=result.height=0}}
}
