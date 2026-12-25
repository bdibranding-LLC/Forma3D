import {PoseLandmarker,FaceLandmarker,HandLandmarker} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import {readDetails} from './detailCapture.js'
import {verifiedModel} from './trackingChannels.js'

// Restrict the tracker worker to reading local assets, including when the
// SDK tries to report performance metrics. Leave the editor's fetch untouched.
const read=self.fetch.bind(self)
self.fetch=(input,init)=>{
 const request=new Request(input,init)
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)
  return Promise.resolve(Response.error())
 return read(request,{redirect:'error'})
}

let tracker,faceTracker,handTracker,crop,sync,handSides
async function create(Task,models,key,options){
 const path=models?.[key]
 if(!path)throw Error('Tracking model unavailable.')
 const response=await self.fetch(new URL(path,self.location.origin),{credentials:'same-origin'})
 if(!response.ok)throw Error('Tracking model unavailable.')
 const modelAssetBuffer=await verifiedModel(key,await response.arrayBuffer())
 // The SDK consumes the global factory on each instantiation. Reuse the
 // cached ES module without evaluating a fresh copy of the loader script.
 self.ModuleFactory=(await import(/* @vite-ignore */ wasmLoaderPath)).default
 return Task.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
  baseOptions:{modelAssetBuffer,delegate:'CPU'},...options
 })
}

self.onmessage=async({data:{frame,time,options}})=>{
 let result
 try{
  if(!frame){
   sync=options.lipSync&&{tongue:options.tongue}
   handSides=options.handSides
   if(options.body)tracker=await create(PoseLandmarker,options.models,'pose',{runningMode:'VIDEO',numPoses:1})
   if(options.face)faceTracker=await create(FaceLandmarker,options.models,'face',{
    runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,minFaceDetectionConfidence:.4
   })
   // Wrist crops alternate between hands. Keep each inference independent.
   if(options.fingers)handTracker=await create(HandLandmarker,options.models,'hand',{
    runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.38,minHandPresenceConfidence:.4
   })
   if(faceTracker||handTracker)crop=new OffscreenCanvas(384,384).getContext('2d',{alpha:false})
   self.postMessage({ready:true})
  }else{
   result=tracker?.detectForVideo(frame,time)
   const landmarks=result?.landmarks,worldLandmarks=result?.worldLandmarks
   const details=readDetails(frame,landmarks?.[0],time,crop,faceTracker,handTracker,sync,handSides)
   self.postMessage({landmarks,worldLandmarks,...details},details.facePoints?[details.facePoints.buffer]:[])
  }
 }catch(error){
  self.postMessage({error:error.message})
 }finally{
  frame?.close()
  result?.close()
 }
}
