import {AnimationClip,Euler,Quaternion,QuaternionKeyframeTrack} from 'three'
import {armStrides,armSolver,fitArms} from './armRig.js'
import {gaitTracks} from './armGait.js'
import {walkClip} from './bodyWalk.js'
import {armSettings,poseFrames} from './slatePoses.js'
import {performanceSeconds} from './scanPerformance.js'
import {animateRiggedGLB,readMotionGLB,readSkeleton} from './motionGLB.js'

// Play seven complete steps per side under the eight-second hand loop.
// Resample the existing foot solver instead of drifting at each loop seam.
function walkingTracks(fit,times,height){
 const {bones}=fit
 const clip=walkClip({...bones,Root:bones.Hips.parent},height)
 const arms=new Set([...fit.joints.values()].map(({bone})=>bone.name+'.quaternion'))
 return clip.tracks.filter(track=>!arms.has(track.name)).map(track=>{
  const at=track.createInterpolant(),width=track.getValueSize()
  const values=new Float32Array(width*times.length)
  for(const [i,t] of times.entries()){
   values.set(at.evaluate((t*armStrides/performanceSeconds%1)*clip.duration),i*width)
  }
  return new track.constructor(track.name,times,values)
 })
}

// Carry the arms on a breathing shoulder girdle. These curves are
// independent of the hand settings. A change on one side never changes
// the actor's weight shift or the world motion of the other arm.
function idleTracks(fit,times){
 const rows=[...fit.posture].map(([key,{bone,pre,post}])=>
  ({key,bone,pre,post,values:new Float32Array(times.length*4)}))
 const euler=new Euler(),q=new Quaternion()
 for(const [i,time] of times.entries()){
  const t=2*Math.PI*(time%performanceSeconds)/performanceSeconds
  const breath=Math.sin(2*t+.15*Math.sin(t)),turn=Math.sin(t+.59)
  const shift=Math.sin(t-.43),look=Math.sin(t+1.43)-.27*Math.sin(3*t-.1)
  const nod=Math.sin(3*t-.37)+.48*Math.sin(5*t+.23)
  const angles={
   Spine:[-.006*breath,.014*turn,.009*shift],
   Chest:[-.011*breath,.021*turn,.008*shift],
   Neck:[.009*breath+.012*nod,.031*look,-.012*shift],
   Head:[.008*breath+.022*nod,.048*look-.019*turn,.016*Math.sin(2*t-.4)],
   LeftShoulder:[0,.007*breath,.014*breath+.005*turn],
   RightShoulder:[0,-.007*breath,-.014*breath+.005*turn]
  }
  for(const {key,values,pre,post} of rows){
   q.setFromEuler(euler.set(...angles[key],'YXZ'))
   q.premultiply(pre).multiply(post).normalize().toArray(values,i*4)
  }
 }
 return rows.map(({bone,values})=>new QuaternionKeyframeTrack(bone.name+'.quaternion',times,values))
}

const schedule=()=>Float32Array.from({length:poseFrames+1},(_,i)=>i/60)
export function armBodyTracks(fit,settings,height,gait,times){
 if(settings.body==='idle')return idleTracks(fit,times??schedule())
 if(settings.body==='native')return gaitTracks(gait)
 if(settings.body!=='walk')return []
 if(!height)throw Error('Choose a local Forma3D walking body.')
 return walkingTracks(fit,times??schedule(),height)
}

export function armClip(fit,settings,height,gait){
 const sample=armSolver(fit,settings)
 const times=schedule()
 const data=new Map()
 for(const [i,t] of times.entries())sample(t,(bone,q)=>{
  if(!i)data.set(bone,new Float32Array(times.length*4))
  const a=data.get(bone),k=i*4
  if(i&&a[k-4]*q.x+a[k-3]*q.y+a[k-2]*q.z+a[k-1]*q.w<0)q.set(-q.x,-q.y,-q.z,-q.w)
  q.toArray(a,k)
 })
 const tracks=[...data].map(([bone,values])=>new QuaternionKeyframeTrack(bone.name+'.quaternion',times,values))
 tracks.push(...armBodyTracks(fit,settings,height,gait,times))
 return new AnimationClip('Forma Performance',performanceSeconds,tracks)
}

// Edits operate on bone transforms only. Leave original inverse bind
// matrices, morphs, vertex data and image payloads byte-for-byte intact.
export function animateArms(bytes,value,height,gait){
 const settings=armSettings(value)
 if(!settings)throw Error('Check the gesture and pose keys.')
 const {json,bin}=readMotionGLB(bytes)
 const skeleton=readSkeleton(json)
 if(gait)json.asset.extras={...json.asset.extras,formaGait:gait}
 const clip=armClip(fitArms(skeleton.root),settings,height,json.asset.extras?.formaGait)
 json.asset.extras={...json.asset.extras,armMotion:settings}
 return animateRiggedGLB({json,bin,skeleton},clip,true)
}
