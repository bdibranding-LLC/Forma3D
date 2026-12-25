import {finishDetails} from './detailCapture.js'
import {speechAudio} from './speechAudio.js'
import {createTrackingWorker} from './trackingWorker.js'
export const captureFps=12
export const facialFps=24
const lowCoverage='Body tracking needs at least 65% coverage. Trim to a clearer section.'
const longGap='Body tracking was lost for more than 0.75 seconds. Trim around the gap.'
const seekError='Could not read this frame. Try a shorter clip or another video format.'

// Image points are for the overlay only. Retarget in metres, with the hips
// as the origin and camera-facing +Z in the editor's Y-up coordinate system.
export function poseFrame(result){
 const world=result.worldLandmarks?.[0],image=result.landmarks?.[0]
 if(world?.length!==33||image?.length!==33)return null
 if(![11,12,23,24].every(i=>{
  const {x,y,visibility=1}=image[i]
  return visibility>=.35&&x>=0&&x<=1&&y>=0&&y<=1
 }))return null
 const points=world.map(({x,y,z,visibility=1})=>[x,-y,-z,visibility])
 if(points.some(p=>!p.every(Number.isFinite)))return null
 const origin=points[23].map((v,k)=>(v+points[24][k])*.5)
 for(const point of points)for(let k=0;k<3;k++)point[k]-=origin[k]
 return points
}

// A progress event needs only the newest sample. Published snapshots may
// still be in React when another frame extends the final gap.
export function trackingProgress(duration,fps=captureFps,start=0){
 const end=start+duration,gaps=[]
 let tracked=0,total=0,published=[]
 function add(frame){
  const index=total++
  if(frame){tracked++;return}
  const last=gaps.at(-1)
  const first=last&&last.first+last.count===index?last.first:index
  const count=total-first
  // A trim can end between two frame boundaries.
  gaps[count===1?gaps.length:gaps.length-1]={
   first,count,from:start+first/fps,to:Math.min(end,start+total/fps),long:count>fps*.75
  }
  published=null
 }
 function report(){
  published??=gaps.slice()
  return {start,end,fps,gaps:published,tracked,total,low:!tracked||tracked<total*.65}
 }
 return {add,report}
}

export function trackingReport(raw,duration,fps=captureFps,start=0){
 const progress=trackingProgress(duration,fps,start)
 for(const frame of raw)progress.add(frame)
 return progress.report()
}

export function finishCapture(raw,duration,fps=captureFps,start=0){
 return fillCapture(raw,duration,fps,trackingReport(raw,duration,fps,start))
}

function fillCapture(raw,duration,fps,report){
 const {tracked,gaps,low}=report
 if(low||gaps.some(g=>g.long))
  throw Object.assign(Error(low?lowCoverage:longGap),{tracking:report})
 // Fill brief dropouts without shortening the performance. Don't bridge a
 // long cut between unrelated poses or fabricate an extended missing take.
 const filled=raw.slice()
 for(const {first,count} of gaps){
  const a=raw[first-1]??raw[first+count],b=raw[first+count]??a
  for(let j=first;j<first+count;j++){
   const f=(j-first+1)/(count+1)
   filled[j]=a.map((p,n)=>p.map((v,k)=>v+(b[n][k]-v)*f))
  }
 }
 // A light, symmetric filter avoids adding a one-frame delay to fast gestures.
 const frames=filled.map((points,i)=>!i||i===filled.length-1?points:
  points.map((p,n)=>p.map((v,k)=>k===3?v:(filled[i-1][n][k]+4*v+filled[i+1][n][k])/6)))
 return {duration,fps,tracked,frames,filledGaps:gaps.map(({first,count})=>({first,count}))}
}

function seekFrame(video,time,signal){
 signal.throwIfAborted()
 if(!video.seeking&&video.readyState>=2&&Math.abs(video.currentTime-time)<.0001)return
 return new Promise((resolve,reject)=>{
  const listeners=new AbortController()
  const done=error=>{
   clearTimeout(timeout)
   listeners.abort()
   if(error)reject(error)
   else resolve()
  }
  const fail=()=>done(Error(seekError))
  const timeout=setTimeout(fail,10000)
  const options={signal:listeners.signal}
  signal.addEventListener('abort',()=>done(signal.reason),options)
  video.addEventListener('error',fail,options)
  video.addEventListener('seeked',()=>video.readyState>=2?done():fail(),options)
  try{video.currentTime=time}catch{fail()}
 })
}

// Snapshot the current frame before seeking. Decode just one frame ahead
// while the worker reads the snapshot, keeping inference in timestamp order.
export async function sampleVideoFrames({video,signal,start,count,fps,read,receive}){
 const stop=new AbortController()
 const active=AbortSignal.any([signal,stop.signal])
 try{
  await seekFrame(video,start,active)
  for(let i=0;i<count;i++){
   active.throwIfAborted()
   const [result]=await Promise.all([
    read(i,active),
    i+1<count?seekFrame(video,start+(i+1)/fps,active):undefined
   ])
   active.throwIfAborted()
   receive(result,i,start+i/fps)
  }
 }finally{stop.abort()}
}

// Only one inference request and one transferred bitmap at a time.
export function track(worker,signal,frame,time,options){
 return new Promise((resolve,reject)=>{
  const finish=(error,value)=>{
   clearTimeout(timeout)
   signal.removeEventListener('abort',abort)
   worker.onmessage=worker.onerror=null
   if(error)reject(error)
   else resolve(value)
  }
  const abort=()=>finish(signal.reason)
  const timeout=setTimeout(()=>finish(Error(seekError)),30000)
  if(signal.aborted){frame?.close();return abort()}
  signal.addEventListener('abort',abort)
  worker.onerror=()=>finish(Error(seekError))
  worker.onmessage=({data})=>finish(data.error?Error(data.error):null,data)
  worker.postMessage({frame,time,options},frame?[frame]:[])
 })
}

export async function captureVideo({video,file,start,end,signal,onProgress,models,body=true,face=true,fingers=true,
 lipSync=face,tongue=lipSync,useAudio=true,handSides}){
 const duration=end-start
 if(!(start>=0&&end<=video.duration+.001&&duration>=.49999&&duration<=30.00001&&video.videoWidth&&video.videoHeight))
  throw Error('Choose a clip between 0.5 and 30 seconds.')
 video.pause()
 signal.throwIfAborted()
 const trackFace=face||lipSync
 if(!body&&!trackFace&&!fingers)throw Error('Choose at least one type of movement.')
 const fps=trackFace?facialFps:captureFps
 let audio=null
 if(lipSync&&useAudio&&file){
  onProgress({progress:0,status:'Analyzing speech…'})
  audio=await speechAudio(file,{start,end,fps,signal,duration:video.duration})
  signal.throwIfAborted()
 }
 onProgress({progress:0,status:'Loading trackers…'})
 const canvas=document.createElement('canvas')
 const scale=Math.min(1,(trackFace||fingers?1600:960)/Math.max(video.videoWidth,video.videoHeight))
 canvas.width=Math.max(1,Math.round(video.videoWidth*scale))
 canvas.height=Math.max(1,Math.round(video.videoHeight*scale))
 const ctx=canvas.getContext('2d',{alpha:false})
 const count=Math.ceil(duration*fps-1e-6),raw=[],details=[]
 let worker
 try{
  worker=createTrackingWorker()
  await track(worker,signal,null,0,{body,face:trackFace,fingers,handSides,lipSync,tongue,models})
 }catch(e){
  worker?.terminate()
  signal.throwIfAborted()
  throw Error('Could not start local tracking. Check the models in Settings → Assets and enable WebGL 2 and WebAssembly in your browser.',{cause:e})
 }
 try{
  const coverage=body?trackingProgress(duration,fps,start):null
  async function read(i,active){
   ctx.drawImage(video,0,0,canvas.width,canvas.height)
   return track(worker,active,await createImageBitmap(canvas),Math.round(i*1000/fps))
  }
  function receive(result,i,time){
   const frame=body?poseFrame(result):null
   raw.push(frame)
   coverage?.add(frame)
   const hands=Object.entries(result.hands??{}).filter(([side])=>!handSides||handSides.includes(side))
   details.push({face:result.face,mouth:result.mouth,hands:Object.fromEntries(hands.map(([side,{world}])=>[side,{world}]))})
   onProgress({progress:.84*(i+1)/count,time,landmarks:result.landmarks?.[0],
    tracking:coverage?.report(),
    facePoints:result.facePoints,handPoints:hands.map(([,hand])=>hand.points),
    status:body&&!frame?'Looking for a body…':lipSync?(audio?'Syncing speech and movement…':'Syncing visible movement…'):'Tracking movement…'},canvas)
  }
  await sampleVideoFrames({video,signal,start,count,fps,read,receive})
  signal.throwIfAborted()
  const base=body?fillCapture(raw,duration,fps,coverage.report()):{duration,fps,frames:raw,tracked:0}
  const extra=finishDetails(details,{face,fingers,lipSync,tongue,audio,handSides})
  if(!body&&!Object.values(extra.coverage).some(Boolean))
   throw Error('No selected details were detected. Try a clearer view of the face or hands.')
  return {...base,...extra,body,trim:{start,end}}
 }finally{worker.terminate()}
}
