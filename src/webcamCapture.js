import {captureFps,finishCapture,poseFrame,track} from './videoCapture.js'
import {finishDetails} from './detailCapture.js'
import {createTrackingWorker} from './trackingWorker.js'

export function trackedSample(result,options){
 const hands={}
 if(options.fingers)for(const [key,hand] of Object.entries(result.hands??{})){
  if(!options.handSides||options.handSides.includes(key))hands[key]={world:hand.world}
 }
 return {body:options.body?poseFrame(result):null,face:result.face,mouth:result.mouth,hands}
}
export function liveDetails(sample,options){
 const {face,hands}=finishDetails([sample],options)
 return {body:sample.body,face:face?.[0],Left:hands?.Left?.[0],Right:hands?.Right?.[0]}
}

// Inference isn't a clock. Resample by capture timestamps, avoiding playback
// speed changes on slower hardware. Don't conceal long stalls with frozen poses.
export function webcamTake(samples,duration,options){
 const fps=captureFps
 if(!Number.isFinite(duration)||duration<.5||duration>30||samples.length<2)
  throw Error('Record at least half a second of visible movement.')
 const count=Math.ceil(duration*fps-1e-6),frames=[]
 let cursor=0
 for(let i=0;i<count;i++){
  const t=i/fps
  while(cursor+1<samples.length&&Math.abs(samples[cursor+1].time-t)<Math.abs(samples[cursor].time-t))cursor++
  const sample=samples[cursor]
  frames.push(Math.abs(sample.time-t)<=.28?sample:{body:null})
 }
 const raw=frames.map(f=>f.body)
 const base=options.body?finishCapture(raw,duration,fps):{frames:raw,tracked:0,duration,fps}
 const extra=finishDetails(frames,options)
 if(!options.body&&!Object.values(extra.coverage).some(Boolean))
  throw Error('No selected face or hands were detected. Try a clearer view.')
 return {...base,...extra,webcam:true,body:options.body}
}

export async function cameraStream(media,signal){
 signal.throwIfAborted()
 if(!media?.getUserMedia)throw Error('Camera access requires a local or secure browser window.')
 const stream=await media.getUserMedia({video:{facingMode:'user',width:{ideal:960},height:{ideal:720}},audio:false})
 const stop=()=>stream.getTracks().forEach(t=>t.stop())
 if(signal.aborted){stop();signal.throwIfAborted()}
 signal.addEventListener('abort',stop,{once:true})
 return stream
}

export async function followCamera({video,options,models,signal,onStart,receive}){
 const worker=createTrackingWorker()
 const release=()=>{worker.terminate();video.srcObject=null}
 signal.addEventListener('abort',release,{once:true})
 try{
  const stream=await cameraStream(navigator.mediaDevices,signal)
  video.srcObject=stream
  await video.play()
  signal.throwIfAborted()
  const {body,face,lipSync,handSides,tongue,fingers}=options
  await track(worker,signal,null,0,{models,body,face:face||lipSync,lipSync,tongue,fingers,handSides})
  signal.throwIfAborted()
  onStart()
  let previous=-Infinity
  while(!signal.aborted){
   await new Promise(resolve=>requestAnimationFrame(resolve))
   signal.throwIfAborted()
   if(!stream.active)throw Error('Camera disconnected.')
   const now=performance.now()
   if(video.readyState<2||now-previous<1000/24)continue
   previous=now
   const bitmap=await createImageBitmap(video)
   const result=await track(worker,signal,bitmap,Math.round(now))
   signal.throwIfAborted()
   receive(trackedSample(result,options),now)
  }
 }finally{
  signal.removeEventListener('abort',release)
  if(!signal.aborted)release()
 }
}
