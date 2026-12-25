import {MathUtils,Quaternion,Vector3} from 'three'
import {pathAt,sampleClip} from './choreography.js'
import {point,rotation,solveLimb} from './choreographyRig.js'
import {driveSample} from './drive.js'
import {groundHeight} from './scenePlacement.js'
import {armStrides} from './armRig.js'
import {scanFile,scanLoop,scanName,strideCycles,performanceSeconds} from './scanPerformance.js'
import {scanFootprint} from './scanAnatomy.js'

const {clamp,smoothstep,degToRad}=MathUtils
const up=new Vector3(0,1,0)
const sides=['Left','Right']
const mod=t=>t-Math.floor(t)
const horizontal=(v,q)=>v.applyQuaternion(q).setY(0).normalize()
const lerp=MathUtils.lerp

function legs(rig){
 return sides.map(side=>({
  side,hip:rig.find(side+'UpperLeg'),knee:rig.find(side+'LowerLeg'),ankle:rig.find(side+'Foot')
 })).filter(({hip,knee,ankle})=>hip?.isBone&&knee?.isBone&&ankle?.isBone&&
  hip.getObjectById(knee.id)&&knee.getObjectById(ankle.id))
}

export function physicsSupport(rig){
 const hips=rig.find('Hips'),chains=legs(rig)
 const balance=!!hips?.isBone&&chains.length===2&&chains.every(({hip})=>hips.getObjectById(hip.id))
 const arms=sides.some(side=>['UpperArm','LowerArm','Hand'].every(name=>rig.find(side+name)?.isBone))
 return {balance,muscles:arms||chains.length>0}
}

// A recorded step has a monotonic distance phase. Re-evaluate its start,
// even when rendering out of order. The same lookup works for live play.
function strike(frames,phase){
 if(phase<=frames[0].phase)return frames[0]
 let lo=0,hi=frames.length-1
 while(lo+1<hi){
  const mid=(lo+hi)>>1
  if(frames[mid].phase<phase)lo=mid
  else hi=mid
 }
 const a=frames[lo],b=frames[hi]
 const f=b.phase>a.phase?clamp((phase-a.phase)/(b.phase-a.phase),0,1):0
 return driveSample(frames,lerp(a.time,b.time,f))
}

function driveContact(item,drive,side,width,scale,sole){
 const phase=mod(drive.phase+(side==='Left'?-.25:.25))
 const run=clamp(drive.pace-1,0,1),speed=clamp(drive.pace,0,1)
 const start=drive.phase-phase
 const lead=strike(item.performance.drive,start)
 // Advance the contact point by half the support distance. Keep the
 // landing fixed as the actor changes heading over the planted foot.
 const gait=sole?smoothstep(lead.pace,1.04,2):clamp(lead.pace-1,0,1)
 const stride=(1.28+1.12*gait)*scale
 const depth=sole?.z??0
 // Fitted shoes roll at the heel and toe. Anchor the flat interval at
 // its native distance from the body instead of pulling it to the hips.
 const ahead=depth+(start+(sole ? .225-.10*gait : .25)-lead.phase)*stride
 const turn=degToRad(item.rotation[1]+lead.yaw)
 const target=new Vector3(width,0,ahead).applyAxisAngle(up,turn)
  .add(new Vector3().fromArray(item.position)).add(new Vector3().fromArray(lead.position))
 const rest=new Vector3(width,0,depth).applyAxisAngle(up,degToRad(item.rotation[1]+drive.yaw))
  .add(new Vector3().fromArray(item.position)).add(new Vector3().fromArray(drive.position))
 const support=sole?smoothstep(Math.min(phase,.51-.22*gait-phase),.055,.135):
  smoothstep(Math.min(phase,.5-phase),.055*run,.09+.055*run)
 const planted=lerp(1,support,speed)
 // The idle part of the blend always uses the current rest position.
 // A stale anchor must disappear entirely before the next strike.
 return {target:rest.lerp(target,planted?speed*support/planted:0),planted}
}

// Forma Walk uses a 60% stance interval, including heel strike and toe
// roll. Pin only the flat part of the step and let the toe roll through.
function scanClock(file,time,rate,strength){
 if(scanLoop(file)?.body!=='walk')return null
 const period=performanceSeconds/strideCycles
 // Scans start on the right foot. A full take contains six strides.
 return {phase:time/period+.5,duration:period/rate,strength,scan:scanName(file)}
}
function armClock(file,time,rate,strength){
 if(file.armMotion.body==='native'){
  const duration=performanceSeconds/6
  return {phase:time/duration+.25,duration:duration/rate,strength}
 }
 if(file.armMotion.body!=='walk')return null
 const duration=performanceSeconds/armStrides
 return {phase:time/duration,duration:duration/rate,strength}
}
function walkClock(item,rig,seconds){
 let clock
 const file=scanFile(item.project)
 const arms=item.project.files?.find(f=>f.enabled&&f.armMotion)
 if(arms)clock=armClock(arms,seconds,1,1)
 else if(scanLoop(file))clock=scanClock(file,seconds,1,1)
 else if(item.project.files?.some(f=>f.walkCycle&&f.rigSource!=='brandon')){
  const walk=rig.animations.find(c=>c.name==='Forma Walk')
  if(walk?.duration>0)clock={phase:seconds/walk.duration,duration:walk.duration,strength:1}
 }
 for(const c of item.performance.clips??[]){
  if(!['body','all'].includes(c.layer))continue
  const sample=sampleClip(c,seconds)
  if(!sample)continue
  clock=c.file.armMotion?armClock(c.file,sample.time,c.rate,sample.weight):scanLoop(c.file)?scanClock(c.file,sample.time,c.rate,sample.weight):c.file.walkCycle&&c.file.rigSource!=='brandon'?
   {phase:sample.time/c.duration,duration:c.duration/c.rate,strength:sample.weight}:null
 }
 return clock
}
function walkContact(item,clock,seconds,side,width,scale){
 const phase=mod(clock.phase+(side==='Left'?0:.5))
 const center=seconds+((clock.scan ? .30 : .25)-phase)*clock.duration
 const at=t=>pathAt(item.performance.path,Math.max(t,0))
 const pose=at(center),a=at(center-.12),b=at(center+.12)
 const distance=Math.hypot(b.position[0]-a.position[0],b.position[2]-a.position[2])
 const travel=smoothstep(distance,.015*scale,.08*scale)
 const offset=clock.scan?new Vector3(...scanFootprint(clock.scan,side)).multiplyScalar(scale*.001):
  new Vector3(width,0,-.005*scale)
 const target=offset.applyAxisAngle(up,degToRad(item.rotation[1]+pose.yaw))
  .add(new Vector3().fromArray(item.position)).add(new Vector3().fromArray(pose.position))
 const support=clock.scan?smoothstep(Math.min(phase,.56-phase),.13,.18):smoothstep(Math.min(phase,.47-phase),.02,.105)
 return {target,planted:support*clock.strength*travel}
}

// Use a short history of the recorded altitude to drive the compression
// envelope. No frame accumulator, so pausing and camera sub-samples agree.
function landing(frames,time){
 const at=t=>driveSample(frames,time-t).air
 const airborne=at(0)
 return (1-smoothstep(airborne,0,.14))*smoothstep(at(.2)-airborne,0,.65)*(1-smoothstep(at(.075),0,.36))
}

// Estimate lateral and braking forces from three equally spaced samples.
// Lean into acceleration, easing to upright as a recording comes to rest.
function inertialLean(rig,frames,time,scale,amount,save){
 const spine=rig.find('Spine')??rig.find('Chest')
 if(!spine?.isBone||!amount)return
 const dt=.115
 const at=delay=>new Vector3().fromArray(driveSample(frames,time-delay).position)
 const a=at(0).addScaledVector(at(dt),-2).add(at(2*dt)).setY(0)
 a.multiplyScalar(1/(dt*dt*scale)).clampLength(0,5)
 if(a.lengthSq()<.0025)return
 const normal=up.clone().addScaledVector(a,.044*amount).normalize()
 const turn=new Quaternion().setFromUnitVectors(up,normal)
 save(spine)
 spine.quaternion.copy(rotation(spine.parent).invert().multiply(turn).multiply(rotation(spine))).normalize()
}

function ankleTilt(ankle,target,entries,forward,side,size,amount,save){
 if(!amount)return
 const slope=direction=>{
  const probe=target.clone()
  const high=groundHeight(probe.addScaledVector(direction,size).toArray(),entries)
  const low=groundHeight(probe.addScaledVector(direction,-2*size).toArray(),entries)
  return clamp((high-low)/(2*size),-.5,.5)
 }
 const normal=up.clone().addScaledVector(forward,-slope(forward)).addScaledVector(side,-slope(side)).normalize()
 if(normal.dot(up)>.999999)return
 const q=new Quaternion().setFromUnitVectors(up,normal)
 const tilt=new Quaternion().slerp(q,amount)
 save(ankle)
 ankle.quaternion.copy(rotation(ankle.parent).invert().multiply(tilt).multiply(rotation(ankle))).normalize()
}

export function applyActorPhysics(entry,rig,entries,seconds,save){
 const {root,item}=entry
 const {physics:p,drive:frames,path,ankleHeight}=item.performance
 const hips=rig.find('Hips'),chains=legs(rig)
 if(!hips?.isBone||chains.length!==2||!chains.every(({hip})=>hips.getObjectById(hip.id)))return false
 const drive=frames?.length?driveSample(frames,seconds):null
 const clock=!drive&&path?.length?walkClock(item,rig,seconds):null
 const body=scanFile(item.project)
 const actor=scanLoop(body)&&scanName(body)
 const origin=point(root),orientation=rotation(root),scale=Math.max(.00001,root.scale.y)
 const forward=horizontal(new Vector3(0,0,1),orientation)
 const lateral=horizontal(new Vector3(1,0,0),orientation)
 const terrain=[...entries.values()].some(e=>e.item.project.mode==='environment')
 const floor=terrain?groundHeight(origin.toArray(),entries):0
 const contact=drive?1-smoothstep(drive.air,0,.15):1
 if(!contact)return false
 let lateralForce=0,load=0
 for(const leg of chains){
  const {side,hip,knee,ankle}=leg
  const joint=point(knee),start=point(hip),foot=point(ankle)
  const length=joint.distanceTo(start)+joint.distanceTo(foot)
  if(length<1e-6)return false
  const size=length/.825
  const sign=side==='Left'?1:-1
  const sole=actor?new Vector3(...scanFootprint(actor,side,drive?.crouch)).multiplyScalar(scale*.001):null
  const width=sole?.x??sign*(drive ? .11 : .082)*size
  const anchor=drive?driveContact(item,drive,side,width,scale,sole):
   clock?walkContact(item,clock,seconds,side,width,clock.scan?scale:size):null
  const clearance=ankleHeight==null ? (sole?.y??.089*size) : ankleHeight*scale
  const lift=foot.y-origin.y-clearance
  const near=1-smoothstep(lift,.008*size,.055*size)
  const support=(drive?anchor.planted:near)*contact
  const goal=foot.clone(),plant=p.plant*contact
  if(anchor){
   const correction=anchor.target.clone().sub(foot).setY(0).clampLength(0,.52*size)
   goal.addScaledVector(correction,plant*anchor.planted)
  }
  const y=origin.y+(terrain?groundHeight(goal.toArray(),entries)-floor:0)+clearance
  // Keep the native heel and toe roll during the transition to support.
  const settle=sole?0:drive?support:anchor?.planted??0
  goal.y=lerp(foot.y,y+Math.max(0,lift)*(1-settle),plant)
  lateralForce+=sign*support
  load+=support
  Object.assign(leg,{start,length,size,goal,support,sign})
 }
 const size=(chains[0].size+chains[1].size)*.5
 const impact=drive?p.landing*landing(frames,seconds):0
 // Shift the pelvis toward the loaded leg. Shorten the stance as needed
 // before solving either limb, so downhill contacts do not stretch a shin.
 const shift=lateral.clone().multiplyScalar(.033*size*lateralForce*p.weight)
 let drop=size*(.009*p.weight*Math.min(1,load)+.108*impact)
 for(const {start,length,goal} of chains){
  const x=start.x+shift.x-goal.x,z=start.z+shift.z-goal.z
  const reach=Math.sqrt(Math.max(0,length**2-x*x-z*z))
  drop=Math.max(drop,Math.min(.24*length,start.y-goal.y-reach))
 }
 shift.y=-drop
 save(hips)
 hips.position.copy(hips.parent.worldToLocal(point(hips).add(shift)))
 for(const {hip,knee,ankle,goal,support,sign,size} of chains){
  const pole=forward.clone().addScaledVector(lateral,sign*.09)
  solveLimb(hip,knee,ankle,goal,pole,save,!!drive)
  if(terrain)ankleTilt(ankle,goal,entries,forward,lateral,.105*size,p.slope*support,save)
 }
 if(drive)inertialLean(rig,frames,seconds,scale,p.weight*contact,save)
 return true
}

// Pose-space volume correction. Scale the weighted upper segment with
// flexion, then exactly undo that transform on its children. This keeps
// hands on props, feet on the floor and all joint lengths unchanged, and
// can travel in standard glTF scale/translation channels.
export function flexMuscles(rig,strength,save){
 if(!strength)return false
 let changed=false
 for(const side of sides){
  for(const [part,end,max] of [['Arm','Hand',.077],['Leg','Foot',.046]]){
   const upper=rig.find(side+'Upper'+part),joint=rig.find(side+'Lower'+part),tip=rig.find(side+end)
   if(!upper?.isBone||!joint?.isBone||!tip?.isBone||!upper.getObjectById(joint.id)||!joint.getObjectById(tip.id))continue
   const pivot=point(joint),a=pivot.clone().sub(point(upper)),b=point(tip).sub(pivot)
   if(Math.min(a.lengthSq(),b.lengthSq())<1e-10)continue
   const activation=smoothstep(a.angleTo(b),.14,1.8)
   if(!activation)continue
   const bulge=1+max*strength*activation
   save(upper)
   upper.scale.multiplyScalar(bulge)
   for(const child of upper.children){
    save(child)
    child.position.divideScalar(bulge)
    child.scale.divideScalar(bulge)
   }
   changed=true
  }
 }
 return changed
}
