import {AnimationClip,QuaternionKeyframeTrack,VectorKeyframeTrack} from 'three'
import {scanLoop,scanName} from './scanPerformance.js'
import {joints,jointsFor} from './scanAnatomy.js'
import {bodyChannels,motionSolver} from './scanMotion.js'
import {faceNames} from './scanFace.js'

// A dialogue take normally replaces the source clip. For the new scans,
// compose it with their own calibrated body, lid and hand animation. Never
// assume an older import or a similarly named third-party rig has the joints.
export function scanSpeaker(root,file){
 const settings=scanLoop(file)
 if(!settings?.mouth||!root.getObjectByName('OralInterior'))return
 const name=scanName(file)
 const legacy=name==='Juniper'&&!file.fingerRig&&!root.getObjectByName('RightHandIndex1')
 if(!(legacy?joints:jointsFor(name)).every(id=>root.getObjectByName(id)?.isBone))return
 const solve=motionSolver(name,{...settings,mouth:'closed'},legacy)
 function sample(t,accent,speech){
  const {pose,lids,weights}=solve(t,undefined,accent)
  // Keep real closures independent of the dialogue expression slider.
  // Speech alone supplies the jaw and lips, including rests and seals.
  const face={...speech,eyeBlinkRight:lids[0],eyeSquintRight:lids[2],
   eyeBlinkLeft:lids[3],eyeSquintLeft:lids[5]}
  for(const [i,key] of faceNames.entries())if(key.startsWith('eyeLook'))face[key]=weights[i]
  return {pose,face}
 }
 return {name,settings,sample,legacy,solve}
}

export function speakingClip(speaker,capture){
 const {duration,fps,accents,face}=capture
 const {name,settings,sample}=speaker
 const times=Float32Array.from({length:accents.length+1},(_,i)=>i===accents.length?duration:i/fps)
 const samples=accents.map((accent,i)=>sample(i/fps,accent,face[i]))
 samples.push(samples.at(-1))
 const tracks=[]
 bodyChannels(name,settings,(id,channel)=>{
  const Track=id.endsWith('.quaternion')?QuaternionKeyframeTrack:VectorKeyframeTrack
  tracks.push(new Track(id,times,Float32Array.from(samples.flatMap(channel))))
 },speaker.legacy)
 return {clip:new AnimationClip('Video motion',duration,tracks),faces:samples.map(s=>s.face)}
}
