import {MathUtils,Quaternion,Vector3} from 'three'
import {choreographyFiles,keyInterval,pathAt,sampleClip} from './choreography.js'
import {bindTake,readRig,angles,point,rotation,solveLimb,heldPlacement} from './choreographyRig.js'
import {loadTakeClip} from './choreographyClips.js'
import {groundHeight} from './scenePlacement.js'
import {takeTime} from './takeTiming.js'
import {applyDrive} from './drive.js'
import {applyActorPhysics,flexMuscles,physicsSupport} from './actorPhysics.js'
import {filterMotion,pinFeet,upright} from './motionCleanup.js'
import {applyBehavior} from './actorBehavior.js'
import {alignPair,performPair,transferGrip} from './actorInteractions.js'

const up=new Vector3(0,1,0)
const yaw=degrees=>new Quaternion().setFromAxisAngle(up,MathUtils.degToRad(degrees))
const loaded=e=>e&&(!e.assembly?.loaded||e.assembly.loaded())

// Reversible changes are essential. A paused Three mixer may skip a repeated
// seek, and capture may jump backwards between any two samples.
function snapshot(){
 const saved=new Map()
 return {
  save(node){
   if(!saved.has(node))saved.set(node,{position:node.position.clone(),quaternion:node.quaternion.clone(),
    scale:node.scale.clone(),weights:node.morphTargetInfluences?.slice()})
  },
  restore(){
   for(const [node,value] of saved){
    node.position.copy(value.position)
    node.quaternion.copy(value.quaternion)
    node.scale.copy(value.scale)
    value.weights?.forEach((v,i)=>{node.morphTargetInfluences[i]=v})
   }
   saved.clear()
  }
 }
}

function moveActor(entry,rig,settings,seconds,entries,save){
 const {root}=entry
 const offset=pathAt(settings.path??[],seconds)
 save(root)
 root.position.add(new Vector3().fromArray(offset.position))
 root.quaternion.premultiply(yaw(offset.yaw))
 if(!settings.ground)return
 root.position.y=groundHeight(root.position.toArray(),entries)+offset.position[1]
 if(settings.physics?.enabled&&settings.physics.plant>0&&physicsSupport(rig).balance)return
 const contacts=[]
 let lowerBy=0
 for(const side of ['Left','Right']){
  const hip=rig.find(side+'UpperLeg'),knee=rig.find(side+'LowerLeg'),ankle=rig.find(side+'Foot')
  if(!hip||!knee||!ankle)continue
  const goal=point(ankle)
  // Preserve the lift of a swinging foot over the local surface. Lower the
  // pelvis only as needed when a downhill step would overextend the leg.
  const lift=Math.max((settings.ankleHeight??.09)*root.scale.y,goal.y-root.position.y)
  goal.y=groundHeight(goal.toArray(),entries)+lift+offset.position[1]
  const start=point(hip),joint=point(knee),length=joint.distanceTo(start)+joint.distanceTo(point(ankle))
  const span=Math.hypot(start.x-goal.x,start.z-goal.z)
  lowerBy=Math.max(lowerBy,Math.min(length*.25,start.y-goal.y-Math.sqrt(Math.max(0,length*length-span*span))))
  contacts.push({hip,knee,ankle,goal})
 }
 root.position.y-=lowerBy
 const pole=new Vector3(0,0,1).applyQuaternion(rotation(root))
 for(const {hip,knee,ankle,goal} of contacts)solveLimb(hip,knee,ankle,goal,pole,save)
}

function moveDoor(root,action,seconds,save){
 save(root)
 const local=new Vector3().fromArray(action.pivot).multiply(root.scale)
 const hinge=local.clone().applyQuaternion(root.quaternion).add(root.position)
 root.quaternion.multiply(yaw(action.angle*MathUtils.smoothstep(seconds,action.start,action.end)))
 root.position.copy(hinge).sub(local.applyQuaternion(root.quaternion))
}

function reach(root,rig,action,seconds,save){
 const {side,start,end,blend}=action
 const weight=blend?MathUtils.smoothstep(Math.min(seconds-start,end-seconds),0,Math.min(blend,(end-start)/2)):1
 const upper=rig.find(side+'UpperArm'),lower=rig.find(side+'LowerArm'),hand=rig.find(side+'Hand')
 if(!hand||!upper||!lower)return false
 if(weight===0)return true
 const goal=root.localToWorld(new Vector3().fromArray(action.offset))
 return solveLimb(upper,lower,hand,point(hand).lerp(goal,weight),new Vector3(0,-1,0),save)
}

export function createChoreography({draw=()=>{},report=()=>{},load=loadTakeClip}={}){
 const sources=new Map(),rigs=new WeakMap(),modified=new Set(),base=snapshot()
 let issue='',warning=''
 function rigOf(entry){
  let rig=rigs.get(entry)
  if(!rig||rig.project!==entry.item.project){
   rig={...readRig(entry.root),project:entry.item.project,bindings:new WeakMap(),cleaned:new WeakMap()}
   rigs.set(entry,rig)
  }
  return rig
 }
 function play(clip,rig,time,weight,layer,save){
  if(!rig.bindings.has(clip))rig.bindings.set(clip,bindTake(clip,rig))
  return rig.bindings.get(clip)(time,weight,layer,save)
 }
 function filtered(clip,rig,cleanup){
  if(!cleanup?.enabled||!cleanup.smooth&&!cleanup.twist)return clip
  const prev=rig.cleaned.get(clip)
  if(prev?.smooth===cleanup.smooth&&prev.twist===cleanup.twist)return prev.clip
  const version=filterMotion(clip,rig,cleanup)
  rig.cleaned.set(clip,{smooth:cleanup.smooth,twist:cleanup.twist,clip:version})
  return version
 }
 function sampleNative(entry,seconds,save){
  const rig=rigOf(entry),item=entry.item
  const clip=rig.animations.find(c=>c.name==='Forma Walk')??rig.animations[0]
  if(!clip)return
  const time=item.motion?takeTime(item.motion,seconds):
   item.project.files?.some(f=>f.walkCycle)&&clip.duration>0?seconds%clip.duration:null
  if(time!==null)play(filtered(clip,rig,item.performance?.cleanup),rig,time,1,'all',save)
 }
 function request(entries){
  const needed=new Map()
  for(const entry of entries.values()){
   for(const file of choreographyFiles(entry.item))needed.set(file.key,file)
  }
  for(const [key,source] of sources){
   if(!needed.has(key)){
    source.controller.abort()
    sources.delete(key)
   }
  }
  for(const [key,file] of needed){
   if(sources.has(key))continue
   const controller=new AbortController(),source={controller,pending:true}
   sources.set(key,source)
   source.ready=load(file,controller.signal).then(clip=>{source.clip=clip},error=>{source.error=file.name+' — '+error.message})
    .finally(()=>{
     source.pending=false
     if(!controller.signal.aborted)draw()
    })
  }
 }
 async function prepare(entries){
  request(entries)
  await Promise.all([...sources.values()].map(source=>source.ready))
  const error=[...sources.values()].find(source=>source.error)
  if(error)throw Error(error.error)
 }
 function perform(entry,seconds,entries,save){
  const settings=entry.item.performance
  if(!settings)return false
  const rig=rigOf(entry)
  let changed=false
  const cleanup=settings.cleanup
  if(cleanup?.enabled){
   if(cleanup.smooth||cleanup.twist)sampleNative(entry,seconds,save)
   changed=true
  }
  for(const clip of settings.clips??[]){
   const active=sampleClip(clip,seconds),animation=sources.get(clip.file.key)?.clip
   if(!active||!animation)continue
   if(play(filtered(animation,rig,cleanup),rig,active.time,active.weight,clip.layer,save))changed=true
   else warning=clip.name+' — No matching '+clip.layer+' tracks on '+entry.item.name+'.'
  }
  if(cleanup?.enabled)upright(rig,cleanup.posture,save)
  if(settings.poses?.length){
   const channels=new Map()
   for(const key of settings.poses){
    if(!channels.has(key.joint))channels.set(key.joint,[])
    channels.get(key.joint).push(key)
   }
   for(const [joint,keys] of channels){
    const node=rig.find(joint)
    if(!node?.isBone){
     warning=entry.item.name+' — No matching bone for '+joint+'.'
     continue
    }
    const {from,to,mix}=keyInterval(keys,seconds,{time:0,rotation:[0,0,0]})
    save(node)
    node.quaternion.multiply(angles(from.rotation).slerp(angles(to.rotation),mix))
    changed=true
   }
  }
  if(settings.path?.length||settings.ground){
   moveActor(entry,rig,settings,seconds,entries,save)
   changed=true
  }
  if(settings.drive?.length){
   applyDrive(entry,rig,settings.drive,seconds,save)
   changed=true
  }
  if(settings.physics?.enabled&&applyActorPhysics(entry,rig,entries,seconds,save))changed=true
  if(cleanup?.enabled&&cleanup.pins.length)pinFeet(entry.root,rig,cleanup.pins,seconds,save)
  return changed
 }
 function restore(change=()=>{}){
  base.restore()
  for(const entry of modified)change(entry)
  modified.clear()
 }
 function sampleScene(entries,seconds,save,touched,released){
  const props=[],pairs=[]
  for(const entry of entries.values()){
   if(!loaded(entry))continue
   if(perform(entry,seconds,entries,save))touched.add(entry)
   for(const pair of entry.item.performance?.pairs??[]){
    const partner=entries.get(pair.partnerId)
    if(seconds>=pair.start&&seconds<=pair.end&&loaded(partner))pairs.push({entry,partner,pair})
   }
   const action=entry.item.attachment
   if(!action||seconds<action.start)continue
   const actor=entries.get(action.actorId)
   if(action.actorId&&loaded(actor)&&!rigOf(actor).find(action.side+'Hand'))
    warning=actor.item.name+' — Choose an actor with a rigged hand.'
   props.push({entry,actor,action})
  }
  for(const {entry,partner,pair} of pairs){
   alignPair(entry,partner,rigOf(entry),rigOf(partner),pair,seconds,save)
   touched.add(entry)
   touched.add(partner)
  }
  // Resolve the eyeline against this frame's actor placements rather than
  // the last rendered frame. Hand-held props follow their current carrier.
  for(const entry of entries.values()){
   const b=entry.item.performance?.behavior
   if(!b||!loaded(entry))continue
   const target=entries.get(b.targetId)
   let goal
   if(loaded(target)){
    goal=point(rigOf(target).find('Head')??target.root)
    const a=target.item.attachment
    if(a?.mode==='hand'&&seconds>=a.start){
     const grip=a.transfer&&seconds>a.start+(a.end-a.start)*a.transfer.at?a.transfer:a
     const actor=entries.get(grip.actorId),hand=loaded(actor)&&rigOf(actor).find(grip.side+'Hand')
     if(hand)goal=released.get(target)?.position??heldPlacement(hand,grip).position
    }
   }
   if(applyBehavior(entry,rigOf(entry),b,seconds,goal,save))touched.add(entry)
  }
  for(const {entry,partner,pair} of pairs){
   if(!performPair(entry,partner,rigOf(entry),rigOf(partner),pair,seconds,save))
    warning=entry.item.name+' — Both actors need rigged arms and hands.'
  }
  for(const {entry,action,actor} of props){
   if(action.mode==='door'){
    moveDoor(entry.root,action,seconds,save)
    touched.add(entry)
   }
   if(action.mode==='hand'||seconds>action.end||!loaded(actor))continue
   if(reach(entry.root,rigOf(actor),action,seconds,save))touched.add(actor)
   else warning=actor.item.name+' — Choose an actor with a complete arm rig.'
  }
  for(const {entry,action,actor} of props){
   if(action.mode!=='hand'||!loaded(actor))continue
   const hand=rigOf(actor).find(action.side+'Hand')
   if(!hand)continue
   let grip=released.get(entry)
   const receiver=entries.get(action.transfer?.actorId)
   if(!grip&&loaded(receiver)){
    grip=transferGrip(rigOf(actor),rigOf(receiver),action,seconds,save)
    if(!grip)warning=receiver.item.name+' — Both carriers need rigged arms and hands.'
    touched.add(actor)
    touched.add(receiver)
   }
   const {position,quaternion}=grip??heldPlacement(hand,action)
   const {root}=entry
   save(root)
   root.position.copy(root.parent?root.parent.worldToLocal(position.clone()):position)
   root.quaternion.copy(root.parent?rotation(root.parent).invert().multiply(quaternion):quaternion)
   touched.add(entry)
  }
  for(const entry of entries.values()){
   const settings=entry.item.performance?.physics
   if(settings?.enabled&&loaded(entry)&&flexMuscles(rigOf(entry),settings.muscle,save))touched.add(entry)
  }
 }
 // Compute each release from the whole cast at the exact end time. The
 // temporary pose never advances a live mixer and is safe to seek backwards.
 const holds=new Map(),items=new Map()
 function releasedProps(entries,seconds){
  const released=new Map(),needed=[]
  // Never persist a provisional pose while the receiving rig is loading.
  const allLoaded=!pending()&&[...entries.values()].every(loaded)
  if(!allLoaded||items.size!==entries.size||[...entries.values()].some(e=>items.get(e)!==e.item)){
   holds.clear()
   items.clear()
   for(const e of entries.values())items.set(e,e.item)
  }
  for(const e of entries.values()){
   const a=e.item.attachment
   if(loaded(e)&&a?.mode==='hand'&&seconds>a.end&&loaded(entries.get(a.actorId)))needed.push(e)
  }
  needed.sort((a,b)=>a.item.attachment.end-b.item.attachment.end)
  for(const e of needed){
   if(!holds.has(e)){
    const temp=snapshot(),end=e.item.attachment.end
    try{
     for(const actor of entries.values()){
      if(loaded(actor)&&(actor.item.motion||actor.item.project.files?.some(f=>f.walkCycle)))sampleNative(actor,end,temp.save)
     }
     sampleScene(entries,end,temp.save,new Set(),released)
     const placement={position:point(e.root),quaternion:rotation(e.root)}
     if(allLoaded)holds.set(e,placement)
     else released.set(e,placement)
    }finally{temp.restore()}
   }
   if(holds.has(e))released.set(e,holds.get(e))
  }
  return released
 }
 function apply(entries,seconds,change=()=>{}){
  request(entries)
  warning=''
  sampleScene(entries,seconds,base.save,modified,releasedProps(entries,seconds))
  for(const entry of modified)change(entry)
  const message=[...sources.values()].find(s=>s.error)?.error??warning
  if(message!==issue)report(issue=message)
  return modified.size>0
 }
 const pending=()=>[...sources.values()].some(s=>s.pending)
 return {apply,restore,prepare,pending,ready:()=>!issue&&!pending(),dispose(){
  restore()
  holds.clear()
  items.clear()
  for(const source of sources.values())source.controller.abort()
  sources.clear()
 }}
}
