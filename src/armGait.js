import {AnimationMixer,Matrix4,Quaternion,QuaternionKeyframeTrack,Vector3,VectorKeyframeTrack} from 'three'
import {performanceSeconds} from './scanPerformance.js'

// The Blender export bakes deform bones flat, each in its own local axes.
// Measure their skin transforms before rebuilding the joint hierarchy.
// Save only the torso, shoulders and lower body, not a second arm take.
const sourceNames={Hips:'spine',Spine:'spine.001',Chest:'spine.003',Neck:'spine.005',Head:'spine.006'}
for(const side of ['Left','Right']){
 for(const [joint,part] of Object.entries({Shoulder:'shoulder',UpperLeg:'thigh',LowerLeg:'shin',Foot:'foot',Toes:'toe'})){
  sourceNames[side+joint]=part+'.'+side[0]
 }
}
const frames=99
const invalid='Choose the original Brandon walk or a performance created from it.'

export function measureGait(root,clip){
 const skin=root.getObjectByProperty('isSkinnedMesh',true)?.skeleton
 if(clip?.name!=='walk_forward_in_place'||!Number.isFinite(clip.duration)||Math.abs(clip.duration-3.3)>.001||skin?.bones.length!==31)throw Error(invalid)
 const joints=Object.entries(sourceNames).map(([key,part])=>{
  const i=skin.bones.findIndex(b=>(b.userData.name||b.name)==='DEF-'+part)
  if(i<0)throw Error(invalid)
  return {key,bone:skin.bones[i],inverse:skin.boneInverses[i]}
 })
 const mixer=new AnimationMixer(root)
 mixer.clipAction(clip).play()
 const samples=Array.from({length:frames},(_,i)=>{
  mixer.setTime(i/30)
  root.updateMatrixWorld(true)
  return joints.map(({key,bone,inverse})=>[key,new Matrix4().multiplyMatrices(bone.matrixWorld,inverse)])
 })
 mixer.stopAllAction()
 mixer.uncacheRoot(root)
 return normalized=>{
  normalized.updateMatrixWorld(true)
  const rest=new Map(joints.map(({key})=>[key,normalized.getObjectByName(key)]))
  const rows=Object.fromEntries(joints.map(({key})=>[key,[]]))
  for(const sample of samples){
   const worlds=new Map()
   for(const [key,skin] of sample){
    const b=rest.get(key)
    const world=skin.multiply(b.matrixWorld)
    const p=new Vector3(),q=new Quaternion()
    world.decompose(p,q,new Vector3())
    world.compose(p,q.normalize(),new Vector3(1,1,1))
    worlds.set(key,world)
    const parent=worlds.get(b.parent.name)
    const local=parent?parent.clone().invert().multiply(world):world
    local.decompose(p,q,new Vector3())
    rows[key].push(...[...p.toArray(),...q.normalize().toArray()].map(v=>+v.toFixed(7)))
   }
  }
  return rows
 }
}

// Two whole repetitions of the three-stride action fill the hand loop.
// Keeping the bind-space samples in the GLB lets a later hand edit restore
// this gait even after a switch to a standing pose or a portable round trip.
export function gaitTracks(samples){
 // Retain the original contact samples exactly. The two animation clocks
 // share an end time without quantizing heel strike to the hand key grid.
 const times=Float32Array.from({length:2*frames+1},(_,i)=>i*performanceSeconds/(2*frames))
 const tracks=[]
 for(const joint of Object.keys(sourceNames)){
  const row=samples?.[joint]
  if(!Array.isArray(row)||row.length!==frames*7||!row.every(n=>Number.isFinite(n)&&Math.abs(n)<10))throw Error(invalid)
  const q=new Quaternion(),other=new Quaternion()
  const positions=[],rotations=[]
  for(let i=0;i<times.length;i++){
   const offset=(i%frames)*7
   q.fromArray(row,offset+3).normalize()
   if(rotations.length&&q.dot(other.fromArray(rotations,rotations.length-4))<0)q.set(-q.x,-q.y,-q.z,-q.w)
   positions.push(...row.slice(offset,offset+3))
   rotations.push(...q.toArray())
  }
  tracks.push(new VectorKeyframeTrack(joint+'.position',times,positions),
   new QuaternionKeyframeTrack(joint+'.quaternion',times,rotations))
 }
 return tracks
}
