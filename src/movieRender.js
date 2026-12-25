import {Zip,ZipPassThrough} from 'fflate'
import {movieEncoder} from './movieWebm.js'
import {activeScope} from './workspaceSession.js'
import {cameraCuts,shotAt} from './director.js'

function database(){
 return new Promise((resolve,reject)=>{
  const request=indexedDB.open('forma3d-render-frames',1)
  request.onupgradeneeded=()=>request.result.createObjectStore('png')
  request.onerror=()=>reject(request.error)
  request.onsuccess=()=>resolve(request.result)
 })
}
function transact(db,operation){
 return new Promise((resolve,reject)=>{
  const tx=db.transaction('png','readwrite')
  const action=operation(tx.objectStore('png'))
  tx.oncomplete=()=>resolve(action.result)
  tx.onabort=()=>reject(tx.error??Error('Could not store frames in this browser.'))
 })
}
export async function clearMovieCache(id){
 const db=await database()
 try{
  const scope=activeScope||'local'
  await transact(db,store=>store.delete(IDBKeyRange.bound([scope,id],[scope,id,[]])))
 }finally{db.close()}
}
export async function frameKey(scene,options,view){
 // Never include linked audio in saved frames. Mixing starts anew on resume.
 const {width,height,start,frames,fps,samples,shutter,background,directed}=options
 const data=JSON.stringify([4,options.ai===true,scene.instances,scene.cameraViews,scene.lighting,scene.director,scene.atmosphere,view.hdr,
  width,height,start,frames,fps,samples,shutter,background,directed,
  directed?[view.wire,view.lighting,view.antialias,view.shadows]:view])
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(data))
 return Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
}
const png=canvas=>new Promise((resolve,reject)=>canvas.toBlob(blob=>
 blob?resolve(blob):reject(Error('Could not encode a movie frame.')),'image/png'))
export function sequence(){
 const chunks=[]
 let written=0
 const zip=new Zip((error,data)=>{
  if(error)throw error
  chunks.push(new Blob([data]))
 })
 return {
  async push(blob,i,name){
   // Classic ZIP offsets are limited to 32 bits. Reserve room for entry
   // headers and the central directory, even at the maximum frame count.
   written+=blob.size+256
   if(written>=0xffffffff)throw Error('This ZIP would exceed 4 GiB. Export shorter frame ranges or reduce the size.')
   const frame=new ZipPassThrough(name??('Frame-'+String(i+1).padStart(6,'0')+'.png'))
   zip.add(frame)
   frame.push(new Uint8Array(await blob.arrayBuffer()),true)
  },
  finish(){zip.end();return new Blob(chunks,{type:'application/zip'})},
  close(){zip.terminate()}
 }
}

export function sampleTime(time,i,{fps,samples,shutter},cuts){
 const t=time+(i/samples)*shutter/fps
 const shot=shotAt(cuts,time)?.shot
 return shot&&time<shot.endSeconds?Math.min(t,shot.endSeconds-1e-7):t
}
export async function renderMovie(scene,controls,options,onProgress,signal){
 const {width,height,fps,frames,start,samples,directed,format,cache}=options
 if(!(Number.isInteger(frames)&&frames>=1&&frames<=36000&&Number.isFinite(start)&&start>=0&&
  [24,25,30,60].includes(fps)&&[1,4,8,16].includes(samples)&&[width,height].every(n=>Number.isInteger(n)&&n>0&&n<=4096)))throw Error('Check frame range and resolution.')
 const scope=activeScope||'local',cuts=directed?cameraCuts(scene):[]
 const check=()=>{
  signal.throwIfAborted()
  if((activeScope||'local')!==scope)throw Error('The workspace changed during render.')
 }
 const canvas=document.createElement('canvas')
 canvas.width=width;canvas.height=height
 const ctx=canvas.getContext('2d',{alpha:false})
 let db,encoder,session,restored=0,ai
 try{
  check()
  if(options.ai){
   if(Math.max(width,height)>2048)throw Error('For 2× AI choose a source size up to 2048 pixels.')
   ai=await (await import('./filmAI.js')).createFilmAI(width,height,signal)
   check()
  }
  const scale=ai?2:1
  encoder=format==='webm'?await movieEncoder({...options,width:width*scale,height:height*scale,signal}):sequence()
  if(format==='wan'){
   const {packageGuide}=await import('./wanGuide.js')
   await packageGuide(encoder,options)
  }
  check()
  session=controls.beginMovie(options)
  const key=await frameKey(scene,options,session.view)
  if(cache)db=await database()
  const prefix=[scope,scene.id,key]
  const range=()=>IDBKeyRange.bound([...prefix,0],[...prefix,frames])
  for(let i=0;i<frames;i++){
   check()
   const address=[...prefix,i]
   let blob=db&&await transact(db,s=>s.get(address))
   const reused=!!blob
   const time=start+i/fps
   if(!reused){
    ctx.globalAlpha=1
    ctx.fillStyle=options.background
    ctx.fillRect(0,0,width,height)
   }
   // Replaying dynamics without drawing reconstructs exactly the same
   // spring history when resuming midway through a shot.
   if(!reused||scene.director?.dynamics?.enabled){
    for(let j=0;j<samples;j++){
     check()
     const source=session.sample(sampleTime(time,j,options,cuts),j,samples,reused)
     if(!reused){
      ctx.globalAlpha=1/(j+1)
      ctx.drawImage(source,0,0,width,height)
     }
     if(samples>1)await new Promise(done=>setTimeout(done,0))
    }
   }
   const output=ai&&!reused?await ai.enhance(canvas):canvas
   if(reused)restored++
   else if(cache||format!=='webm'){
    blob=await png(output)
    if(db)await transact(db,s=>s.put(blob,address))
   }
   check()
   if(format!=='webm')await encoder.push(blob,i)
   else if(reused){
    const bitmap=await createImageBitmap(blob)
    try{await encoder.push(bitmap,i)}finally{bitmap.close()}
   }else await encoder.push(output,i)
   onProgress({done:i+1,frames,restored})
   await new Promise(done=>setTimeout(done,0))
  }
  check()
  const result=await encoder.finish()
  check()
  if(db)await transact(db,s=>s.delete(range())).catch(()=>{})
  return result
 }catch(e){
  if(e.name==='QuotaExceededError')throw Error('Browser storage is full. Clear the frame cache or turn off resume.')
  throw e
 }finally{
  session?.close()
  ai?.dispose()
  encoder?.close()
  db?.close()
  canvas.width=canvas.height=0
 }
}
