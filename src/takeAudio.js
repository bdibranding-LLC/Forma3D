import {takeStart} from './takeTiming.js'

// A temporary reference to the selected local file, never part of the
// scene snapshot. The scene owns transport and loop wraps. During normal
// playback, return the audible position so the face uses the same sample.
export function takeAudio(file,start,end,onError){
 const url=URL.createObjectURL(file)
 const player=new Audio(url)
 player.preload='metadata'
 let pending=false,disposed=false,timer
 function stop(){
  clearTimeout(timer)
  if(!player.paused)player.pause()
 }
 function limit(){
  clearTimeout(timer)
  if(!player.paused)timer=setTimeout(stop,Math.max(0,(end-player.currentTime)*1000))
 }
 player.onplaying=limit
 player.onseeked=limit
 return {
  sync(time,playing){
   if(!playing||time>=end-start||time<0||disposed)return stop()
   const target=start+time
   const actual=player.currentTime
   if(player.paused||(!player.seeking&&Math.abs(actual-target)>.085)){
    player.currentTime=target
    limit()
   }else if(!player.seeking&&player.readyState>=2&&actual>=start&&actual<end){
    return actual-start
   }
   if(!player.paused||pending)return
   pending=true
   player.play().catch(e=>{
    if(!disposed&&e.name!=='AbortError')onError()
   }).finally(()=>{pending=false})
  },
  stop,
  dispose(){
   disposed=true
   stop()
   player.onplaying=player.onseeked=null
   player.removeAttribute('src')
   player.load()
   URL.revokeObjectURL(url)
  }
 }
}

// Inspect the browser's local media timeline without running a tracker.
// Release even a rejected file immediately, keeping any current link intact.
export function checkAudioSource(file,end,signal){
 signal.throwIfAborted()
 return new Promise((resolve,reject)=>{
  const url=URL.createObjectURL(file),media=new Audio()
  const timer=setTimeout(invalid,15000)
  function finish(error){
   clearTimeout(timer)
   signal.removeEventListener('abort',cancel)
   media.onloadedmetadata=media.ondurationchange=media.onerror=null
   media.removeAttribute('src')
   media.load()
   URL.revokeObjectURL(url)
   if(error)reject(error)
   else resolve()
  }
  function invalid(){finish(Error('Choose a playable clip with audio.'))}
  function cancel(){finish(signal.reason)}
  function check(){
   if(media.readyState<1)return
   if(media.duration===Infinity){
    if(!media.seeking)media.currentTime=1e10
    return
   }
   if(!Number.isFinite(media.duration)||media.audioTracks?.length===0)return invalid()
   if(media.duration+.001<end)return finish(Error('This clip ends before the saved trim.'))
   finish()
  }
  signal.addEventListener('abort',cancel,{once:true})
  media.onloadedmetadata=media.ondurationchange=check
  media.onerror=invalid
  media.preload='metadata'
  media.src=url
 })
}

// A duplicate can share the same file but start later. Keep one player
// per distinct cue so coincident copies do not double the volume.
export function sceneAudio(){
 const links=new Map(),players=new Map()
 function unlink(key){
  links.delete(key)
  for(const [cue,entry] of players)if(entry.key===key){
   entry.player.dispose()
   players.delete(cue)
  }
 }
 return {
  has:key=>links.has(key),
  file:key=>links.get(key)?.file,
  // In-memory references only. Never serialize the user's dialogue sources.
  movieCues(){
   return [...players.values()].filter(p=>p.audible).map(({key,offset})=>{
    const {file,start,end}=links.get(key)
    return {file,start,end,offset}
   })
  },
  connect(key,file,{start,end},onError){
   unlink(key)
   links.set(key,{file,start,end,onError})
  },
  update(instances,running,soloId=null){
   const keys=new Set(),active=new Set()
   let soloCue
   for(const item of instances){
    if(!item.motion?.sync?.audio)continue
    const key=item.project.files[0].key
    keys.add(key)
    if(!item.enabled||!links.has(key))continue
    const offset=takeStart(item.motion),cue=key+'@'+offset
    if(soloId!=null&&item.id===soloId)soloCue=cue
    active.add(cue)
    if(!players.has(cue)){
     const {file,start,end,onError}=links.get(key)
     players.set(cue,{key,offset,player:takeAudio(file,start,end,onError)})
    }
   }
   for(const key of links.keys())if(!keys.has(key))unlink(key)
   for(const [cue,entry] of players){
    if(!active.has(cue)){entry.player.dispose();players.delete(cue);continue}
    // Keep the other voices loaded. Restoring the mix resumes them at the
    // current scene time without rebuilding players or changing the clock.
    entry.audible=!soloCue||cue===soloCue
    if(!running||!entry.audible)entry.player.stop()
   }
  },
  sync(seconds,running){
   let reference
   for(const {offset,player,audible} of players.values()){
    if(!audible)continue
    const sample=player.sync((reference??seconds)-offset,running)
    if(Number.isFinite(sample))reference??=offset+sample
   }
   return reference
  },
  dispose(){for(const key of links.keys())unlink(key)}
 }
}
