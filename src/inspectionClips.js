import {AnimationMixer,LoopOnce} from 'three'

export function inspectionClips(model,draw=()=>{}){
 const clips=model.animations.filter(c=>c.tracks.length&&Number.isFinite(c.duration)&&c.duration>0)
 if(!clips.length)return null
 const mixer=new AnimationMixer(model)
 let action,time=0,duration
 function seek(seconds){
  if(!action)return 0
  time=Math.max(0,Math.min(duration,seconds))
  // Loop manually during playback so seeking to the endpoint shows the last
  // pose. Unpause to allow reverse scrubbing after reaching that endpoint.
  action.paused=false
  mixer.setTime(time)
  draw()
  return time
 }
 return {
  clips,
  select(index){
   mixer.stopAllAction()
   const clip=clips[index]
   duration=clip.duration
   action=mixer.clipAction(clip).reset().setLoop(LoopOnce,1).play()
   action.clampWhenFinished=true
   return seek(0)
  },
  seek,
  advance:delta=>seek((time+delta)%duration),
  dispose(){
   mixer.stopAllAction()
   mixer.uncacheRoot(model)
   action=null
  }
 }
}
