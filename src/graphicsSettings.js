export function viewportRatio(quality,deviceRatio,moving=false){
 if(quality==='low')return 1
 if(quality==='high')return 2.25
 if(moving&&quality==='auto')return Math.min(1.25,Math.max(1,deviceRatio||1))
 return Math.min(2,Math.max(1.65,deviceRatio||1))
}

// Keep the CSS size and camera framing unchanged. Only adjust the backing
// buffer immediately before a render, since changing its resolution clears it.
export function viewportResolution(renderer,quality,redraw){
 let settling=null
 function interact(){
  if(quality!=='auto')return
  clearTimeout(settling)
  settling=setTimeout(()=>{settling=null;redraw()},160)
 }
 function apply(playing=false,full=viewportRatio(quality,globalThis.devicePixelRatio)){
  const moving=quality==='auto'&&(playing||settling!==null)
  const ratio=moving?Math.min(full,viewportRatio(quality,globalThis.devicePixelRatio,true)):full
  if(renderer.getPixelRatio()!==ratio)renderer.setPixelRatio(ratio)
  // True while the lighter picture is in use, so a view can thin other detail with it.
  return moving
 }
 function settle(){clearTimeout(settling);settling=null}
 // A quality change keeps the renderer and its loaded models. The caller redraws.
 function setQuality(next){quality=next;settle()}
 return {interact,apply,settle,setQuality,dispose:settle}
}

// Based on RAF time, not the number of display refreshes. Carry ordinary
// timing drift forward, but reset after a pause rather than catching up.
export function frameGate(fps){
 let period=fps>0?1000/fps:0
 let next=-Infinity
 const ready=now=>{
  if(now+.25<next)return false
  next=(now-next>=period?now:next)+period
  return true
 }
 // Change the cap in place, so a running loop keeps its gate.
 ready.limit=fps=>{period=fps>0?1000/fps:0;next=-Infinity}
 return ready
}
