import {FaceLandmarker} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import {verifiedModel} from './trackingChannels.js'
import {fitLikeness} from './likeness.js'

const read=self.fetch.bind(self)
self.fetch=(input,init)=>{
 const request=new Request(input,init)
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)
  return Promise.resolve(Response.error())
 return read(request,{redirect:'error'})
}
self.onmessage=async({data:{front,side,path,previous}})=>{
 let tracker
 try{
  const response=await self.fetch(new URL(path,self.location.origin))
  const modelAssetBuffer=await verifiedModel('face',await response.arrayBuffer())
  self.ModuleFactory=(await import(/* @vite-ignore */ wasmLoaderPath)).default
  tracker=await FaceLandmarker.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
   baseOptions:{modelAssetBuffer,delegate:'CPU'},runningMode:'IMAGE',
   numFaces:2,minFaceDetectionConfidence:.36,minFacePresenceConfidence:.4
  })
  async function detect(file,view){
   let bitmap
   try{
    bitmap=await createImageBitmap(file)
    const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height))
    const width=Math.round(bitmap.width*scale),height=Math.round(bitmap.height*scale)
    const canvas=new OffscreenCanvas(width,height)
    canvas.getContext('2d',{alpha:false}).drawImage(bitmap,0,0,width,height)
    const faces=tracker.detect(canvas).faceLandmarks
    if(faces.length!==1)throw Error(view)
    return {points:faces[0],width,height}
   }catch{throw Error(view)}
   finally{bitmap?.close()}
  }
  const values=fitLikeness(await detect(front,'front'),side&&await detect(side,'side'),previous)
  self.postMessage({values})
 }catch(e){self.postMessage({error:e.message||'model'})}
 finally{tracker?.close()}
}
