import {LoadingManager,QuaternionKeyframeTrack} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {rigBody} from './bodyRig.js'
import {fitArms,armSolver} from './armRig.js'
import {walkClip} from './bodyWalk.js'
import {addSkinMaps,separateSkinMaps} from './portraitGLB.js'

export async function walkingBody(bytes,settings,{native=false}={}){
 // Rig the saved geometry. A change to the body generator must not silently
 // change the face, proportions or clothing of a previously saved model.
 const manager=new LoadingManager()
 manager.setURLModifier(()=>{throw Error('Use a self-contained local Forma3D body.')})
 const {geometry,images}=settings?.detail==='portrait'?separateSkinMaps(bytes):{geometry:bytes}
 const {scene}=await new GLTFLoader(manager).parseAsync(geometry,'')
 const {root,bones}=rigBody(scene,settings,{fingers:!native})
 const clip=walkClip(bones,settings.height)
 if(!native){
  // Keep the measured walk and wrist trajectory. Give the fingers a
  // relaxed, offset curl that follows the same single stride.
  const sample=armSolver(fitArms(root),{body:'walk'})
  const times=clip.tracks[0].times,data=new Map()
  for(const [i,t] of times.entries()){
   const step=Math.PI+2*Math.PI*(t%clip.duration)/clip.duration
   sample(t,(bone,q,key)=>{
    if(!/Hand.+/.test(key))return
    if(!i)data.set(bone.name,new Float32Array(4*times.length))
    q.toArray(data.get(bone.name),4*i)
   },{step})
  }
  for(const [key,values] of data)clip.tracks.push(new QuaternionKeyframeTrack(key+'.quaternion',times,values))
 }
 const rigged=await new GLTFExporter().parseAsync(root,{binary:true,animations:[clip]})
 return addSkinMaps(rigged,images)
}
