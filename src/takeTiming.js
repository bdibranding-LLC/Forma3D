// The source trim and the placement on the scene clock are independent.
// Earlier projects have neither field. Their takes still start at zero.
export const validTakeStart=n=>Number.isFinite(n)&&n>=0&&n<=Number.MAX_SAFE_INTEGER/1000
export const takeStart=motion=>validTakeStart(motion?.startSeconds)?motion.startSeconds:0
export const takeTime=(motion,seconds)=>Math.max(0,Math.min(motion.duration,seconds-takeStart(motion)))

export function validTakeTiming(motion){
 if(motion.startSeconds!==undefined&&!validTakeStart(motion.startSeconds))return false
 if(motion.trim===undefined)return true
 const {start,end}=motion.trim??{}
 return validTakeStart(start)&&validTakeStart(end)&&end>start&&Math.abs(end-start-motion.duration)<1e-6
}
