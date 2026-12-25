import {Quaternion,Vector3,Euler,Matrix4,MathUtils} from 'three'
import {armSolver,playbackArms} from './armRig.js'
import {scanFile,scanName,scanLoop} from './scanPerformance.js'
import {motionSolver} from './scanMotion.js'

export function driveSample(frames,t){
 let lo=0,hi=frames.length-1
 while(lo<hi){
  const i=(lo+hi+1)>>1
  if(frames[i].time<=t)lo=i
  else hi=i-1
 }
 const a=frames[lo],b=frames[lo+1]
 if(!b||t<=a.time)return a
 const u=(t-a.time)/(b.time-a.time),frame={time:t}
 for(const k of ['yaw','crouch','phase','pace','air'])frame[k]=a[k]+(b[k]-a[k])*u
 frame.position=a.position.map((p,i)=>p+(b.position[i]-p)*u)
 return frame
}

// Playback and a pending hand edit must use the same recorded stride,
// including the transitions into a run, crouch or jump.
export function scanStride({phase,crouch,pace,air}){
 return {phase:phase+.25,crouch,air,
  speed:MathUtils.smoothstep(pace,0,.48),run:MathUtils.smoothstep(pace,1.04,2)}
}

export function armStride({phase,crouch,pace,air}){
 return {step:(phase+.25)*2*Math.PI,crouch,air,moving:Math.min(1,pace)*(1-air),
  run:MathUtils.smoothstep(pace,1.04,2)}
}

const rest=new WeakMap()
// Reconstruct local bind rotations for legs so a walk playing beneath the
// controller cannot double the stride. Retain the face and finger animation.
function reference(entry){
 const cached=rest.get(entry.root)
 if(cached?.project===entry.item.project)return cached.map
 const map=new Map()
 entry.root.traverse(node=>{
  if(!node.isSkinnedMesh)return
  const {bones,boneInverses}=node.skeleton
  const indices=new Map(bones.map((n,i)=>[n,i]))
  bones.forEach((bone,i)=>{
   const parent=indices.get(bone.parent)
   if(parent==null)return
   const matrix=new Matrix4().copy(boneInverses[i]).invert().premultiply(boneInverses[parent])
   const local={position:new Vector3(),quaternion:new Quaternion()}
   matrix.decompose(local.position,local.quaternion,new Vector3())
   map.set(bone,local)
  })
 })
 rest.set(entry.root,{project:entry.item.project,map})
 return map
}
// Replay a recorded drive with the same fitted joints used for the live
// controller. The face stays on its own clock when the player stops or
// changes speed. Respect any upper-body take layered over the movement.
const drivenScans=new WeakMap()
function driveScan(item,rig,frame,seconds,save){
 const file=scanFile(item.project)
 if(!scanLoop(file)||!rig.find('Ribs')?.isBone||!rig.find('Belly')?.isBone)return false
 let cached=drivenScans.get(rig)
 if(cached?.file!==file){
  cached={file,solve:motionSolver(scanName(file),{...file.scanMotion,body:'walk'},!rig.find('RightHandIndex1')?.isBone)}
  drivenScans.set(rig,cached)
 }
 const {pose}=cached.solve(seconds,scanStride(frame))
 const layered=item.performance?.clips?.some(c=>c.layer==='body'||c.layer==='all')
 for(const [name,state] of Object.entries(pose)){
  if(layered&&name!=='Hips'&&!/(Leg|Foot|Toes)$/.test(name))continue
  const node=rig.find(name)
  if(!node?.isBone)continue
  save(node)
  node.position.copy(state.translation).multiplyScalar(.001)
  node.quaternion.copy(state.rotation)
  node.scale.copy(state.scale)
 }
 return true
}

const drivenArms=new WeakMap()
function driveArms(entry,frame,seconds,save){
 const file=entry.item.project.files?.find(f=>f.enabled&&f.armMotion)
 if(!file)return false
 const fit=playbackArms(entry.root)
 if(!fit)return false
 let cached=drivenArms.get(fit)
 if(cached?.file!==file){
  cached={file,sample:armSolver(fit,{...file.armMotion,body:'walk'})}
  drivenArms.set(fit,cached)
 }
 cached.sample(seconds,(bone,q)=>{
  save(bone)
  bone.quaternion.copy(q)
 },armStride(frame))
 return true
}

const up=new Vector3(0,1,0)
export function applyDrive(entry,rig,frames,seconds,save){
 if(!frames?.length)return
 const frame=driveSample(frames,seconds)
 const {position,yaw,crouch,phase,pace,air}=frame
 const {root,item}=entry
 save(root)
 root.position.fromArray(item.position).add(new Vector3().fromArray(position))
 root.rotation.set(...item.rotation.map(MathUtils.degToRad),'XYZ')
 root.quaternion.premultiply(new Quaternion().setFromAxisAngle(up,yaw*Math.PI/180))
 if(driveScan(item,rig,frame,seconds,save))return
 const overridden=item.motion||item.performance?.clips?.some(c=>c.layer==='body'||c.layer==='all')||
  driveArms(entry,frame,seconds,save)
 const bind=reference(entry)
 const speed=Math.min(1,pace),run=Math.max(0,pace-1),theta=phase*2*Math.PI
 const lower=crouch*.84,step=speed*(.37+.22*run)*(1-air*.78)
 const turn=(name,x,y=0,z=0)=>{
  const joint=rig.find(name)
  if(!joint?.isBone)return
  save(joint)
  const origin=bind.get(joint)
  if(origin)joint.quaternion.copy(origin.quaternion)
  joint.quaternion.multiply(new Quaternion().setFromEuler(new Euler(x,y,z)))
  return joint
 }
 const hips=turn('Hips',0,-.11*speed*Math.sin(theta),.035*speed*Math.cos(theta))
 if(hips){
  const neutral=bind.get(hips)?.position
  if(neutral)hips.position.copy(neutral)
  hips.position.y-=Math.abs(hips.position.y)*(.33*crouch+.026*speed*(1+Math.cos(2*theta))+.1*air)
 }
 turn('Spine',.32*crouch+.18*run+.12*air,.085*speed*Math.sin(theta))
 for(const side of ['Left','Right']){
  const sign=side==='Left'?1:-1,swing=sign*Math.sin(theta),lift=Math.max(0,sign*Math.cos(theta))*speed
  const knee=1.7*lower+(.61+.47*run)*lift+.83*air
  const thigh=-step*swing-knee*.57-.16*air
  turn(side+'UpperLeg',thigh)
  turn(side+'LowerLeg',knee)
  turn(side+'Foot',-thigh-knee+.22*lift)
  if(!overridden){
   turn(side+'UpperArm',step*swing,.04*sign,-sign*(.41-.39*air))
   turn(side+'LowerArm',-.16-.57*run-.29*air)
  }
 }
}
