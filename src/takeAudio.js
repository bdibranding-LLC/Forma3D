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
