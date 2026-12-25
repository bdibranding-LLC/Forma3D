import {Quaternion,QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three'
import {armSolver,fitArms} from './armRig.js'
import {armBodyTracks} from './armClip.js'
import {performanceSeconds} from './scanPerformance.js'
import {bodyChannels} from './scanMotion.js'
import {scanSpeaker} from './scanDialogue.js'

// Body tracking stops at the forearms. Both wrists, and any finger
// without a usable tracking sample, keep their local authored rotations.
// A face or hands-only take also keeps the actor's original body motion.
export function armLayer(root,file,gait,speaker=scanSpeaker(root,file)){
 if(speaker&&!speaker.legacy){
  const tracks=[]
  bodyChannels(speaker.name,speaker.settings,(id,read)=>{
   const [key,field]=id.split('.')
   tracks.push({bone:root.getObjectByName(key),hand:key.includes('Hand'),field,read})
  })
  return (t,body,speech,write)=>{
   const frame=speaker.solve(t,undefined,speech)
   for(const {bone,hand,field,read} of tracks)if(!body||hand)write(bone,field,read(frame))
  }
 }
 if(!file?.armMotion)return
 const fit=fitArms(root)
 const hands=armSolver(fit,file.armMotion)
 const byName=new Map(Object.values(fit.bones).map(b=>[b.name,b]))
 const motion=armBodyTracks(fit,file.armMotion,file.bodySettings?.height,gait).map(track=>{
  const dot=track.name.lastIndexOf('.')
  const bone=byName.get(track.name.slice(0,dot))
  const field=track.name.slice(dot+1)
  return {bone,field,curve:track.createInterpolant()}
 })
 return (t,body,speech,write)=>{
  if(!body)for(const {bone,field,curve} of motion){
   write(bone,field,curve.evaluate(t%performanceSeconds))
  }
  hands(t,(bone,q,key)=>{
   if(body&&!key.includes('Hand'))return
   write(bone,'quaternion',q.toArray())
  },{speech})
 }
}

export function armLayerTracks(root,file,gait,capture,times){
 const sample=armLayer(root,file,gait),channels=new Map()
 if(!sample)return []
 const previous=new Quaternion(),q=new Quaternion()
 for(const [i,t] of times.entries()){
  const accent=capture.accents?.[Math.min(i,capture.accents.length-1)]
  sample(t,capture.body!==false,accent,(bone,field,value)=>{
   const name=bone.name+'.'+field,rotation=field==='quaternion'
   if(!channels.has(name))channels.set(name,{rotation,values:new Float32Array(times.length*value.length)})
   const {values}=channels.get(name),offset=i*value.length
   if(rotation&&i&&previous.fromArray(values,offset-4).dot(q.fromArray(value))<0)
    q.set(-q.x,-q.y,-q.z,-q.w).toArray(values,offset)
   else values.set(value,offset)
  })
 }
 return Array.from(channels,([name,{rotation,values}])=>rotation?
  new QuaternionKeyframeTrack(name,times,values):new VectorKeyframeTrack(name,times,values))
}
