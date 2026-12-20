import {PoseLandmarker,FaceLandmarker,HandLandmarker} from '@mediapipe/tasks-vision'
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.js?url'
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_module_internal.wasm?url'
import modelAssetPath from './pose_landmarker_lite.task?url'
import facePath from './face_landmarker.task?url'
import handPath from './hand_landmarker.task?url'
import {readDetails} from './detailCapture.js'

// Restrict the tracker worker to reading bundled assets, including when the
// SDK tries to report performance metrics. Leave the editor's fetch untouched.
const read=self.fetch.bind(self)
self.fetch=(input,init)=>{
 const request=new Request(input,init)
 if(request.method!=='GET'||new URL(request.url).origin!==self.location.origin)
  return Promise.resolve(Response.error())
 return read(request)
}

let tracker,faceTracker,handTracker,crop,sync
async function create(Task,path,options){
 // The SDK consumes the global factory on each instantiation. Reuse the
 // cached ES module without evaluating a fresh copy of the loader script.
 self.ModuleFactory=(await import(/* @vite-ignore */ wasmLoaderPath)).default
 return Task.createFromOptions({wasmLoaderPath,wasmBinaryPath},{
  baseOptions:{modelAssetPath:path,delegate:'CPU'},...options
 })
}

self.onmessage=async({data:{frame,time,options}})=>{
 let result
 try{
  if(!frame){
   sync=options.lipSync&&{tongue:options.tongue}
   if(options.body)tracker=await create(PoseLandmarker,modelAssetPath,{runningMode:'VIDEO',numPoses:1})
   if(options.face)faceTracker=await create(FaceLandmarker,facePath,{
    runningMode:'VIDEO',numFaces:1,outputFaceBlendshapes:true,minFaceDetectionConfidence:.4
   })
   // Wrist crops alternate between hands. Keep each inference independent.
   if(options.fingers)handTracker=await create(HandLandmarker,handPath,{
    runningMode:'IMAGE',numHands:2,minHandDetectionConfidence:.38,minHandPresenceConfidence:.4
   })
   if(faceTracker||handTracker)crop=new OffscreenCanvas(384,384).getContext('2d',{alpha:false})
   self.postMessage({ready:true})
  }else{
   result=tracker?.detectForVideo(frame,time)
   const landmarks=result?.landmarks,worldLandmarks=result?.worldLandmarks
   const details=readDetails(frame,landmarks?.[0],time,crop,faceTracker,handTracker,sync)
   self.postMessage({landmarks,worldLandmarks,...details})
  }
 }catch(error){
  self.postMessage({error:error.message})
 }finally{
  frame?.close()
  result?.close()
 }
}
