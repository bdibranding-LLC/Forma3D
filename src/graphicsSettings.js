export function viewportRatio(quality,deviceRatio){
 if(quality==='low')return 1
 if(quality==='high')return 2.25
 return Math.min(2,Math.max(1.65,deviceRatio||1))
}

// Based on RAF time, not the number of display refreshes. Carry ordinary
// timing drift forward, but reset after a pause rather than catching up.
export function frameGate(fps){
 const period=fps>0?1000/fps:0
 let next=-Infinity
 return now=>{
  if(now+.25<next)return false
  next=(now-next>=period?now:next)+period
  return true
 }
}
