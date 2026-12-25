import {swatchSampler} from './materialPreview.js'

function startWorker(){
 return new Worker(new URL('./materialSampleWorker.js',import.meta.url),{type:'module'})
}

export function materialSwatches(present,fail,create=startWorker){
 let worker,active,queued,sent,timer,closed=false
 function complete(workerResult){
  if(closed||!active)return
  const request=active
  active=null
  if(queued)return send()
  if(workerResult)present(request,workerResult)
  else fail(request)
 }
 function fallback(){
  worker?.terminate()
  worker=null
  if(active){
   queued??=active
   active=null
   send()
  }
 }
 function send(){
  if(closed||active||!queued)return
  active=queued
  queued=null
  if(!worker){
   // An older browser or an inaccessible worker chunk must still allow
   // comparing scans. Wait a turn so a change or close can supersede it.
   timer=setTimeout(()=>{
    if(closed)return
    if(queued)return complete()
    let result
    try{result=swatchSampler()(active)}catch{}
    complete(result)
   },0)
   return
  }
  const {original,proposed,metres,reverse}=active
  const message={metres,reverse}
  if(sent?.original!==original)message.original=original
  if(sent?.proposed!==proposed)message.proposed=proposed
  // Structured clone keeps the source buffers attached for import/cancel.
  try{worker.postMessage(message);sent=active}catch{fallback()}
 }
 try{
  const instance=worker=create()
  instance.onmessage=event=>{if(worker===instance)complete(event.data)}
  instance.onmessageerror=instance.onerror=event=>{
   event.preventDefault?.()
   if(worker===instance)fallback()
  }
 }catch{fallback()}
 return {
  update(request){if(!closed){queued=request;send()}},
  dispose(){
   closed=true
   clearTimeout(timer)
   worker?.terminate()
   worker=active=queued=sent=null
  }
 }
}
