import {driveRecord} from './driveSettings.js'
import {loopSeconds} from './scanPerformance.js'
// Scene animation recipes are deliberately independent of Three and the
// live rig. Times are scene seconds, path offsets are world metres.
export const layers=['all','body','face','hands']
export const clipLength=c=>(c.out-c.in)/c.rate
export const clipEnd=c=>c.start+clipLength(c)
export const choreographyFiles=item=>(item.performance?.clips??[]).map(c=>c.file)
export const hasChoreography=item=>!!(item.attachment||item.performance?.ground||item.performance?.physics?.enabled||
 item.performance?.drive?.length||item.performance?.cleanup?.enabled||item.performance?.behavior||item.performance?.pairs?.length||
 item.performance?.clips?.length||item.performance?.poses?.length||item.performance?.path?.length)

export function choreographyDuration(instances){
 let end=0
 for(const item of instances){
  if(item.enabled===false||!hasChoreography(item))continue
  const {clips=[],poses=[],path=[],drive=[],cleanup,behavior,pairs=[]}=item.performance??{}
  for(const clip of clips)end=Math.max(end,clipEnd(clip))
  for(const key of [...poses,...path])end=Math.max(end,key.time)
  if(drive.length)end=Math.max(end,drive.at(-1).time)
  if(behavior)end=Math.max(end,behavior.end)
  for(const pair of pairs)end=Math.max(end,pair.end)
  if(cleanup?.enabled)for(const pin of cleanup.pins)end=Math.max(end,pin.end)
  if(item.attachment)end=Math.max(end,item.attachment.end)
 }
 return end
}

export function makeTakeClip(file,duration,start=0){
 return {id:crypto.randomUUID(),file:{...file},name:file.name,start,in:0,out:duration,duration,
  rate:1,weight:1,layer:'all',fadeIn:0,fadeOut:0}
}

export function retainTake(item){
 const file=item.project.files.find(f=>f.videoMotion&&f.enabled)
 if(!file||!item.motion)return item.performance
 const clips=item.performance?.clips??[]
 if(clips.some(c=>c.file.key===file.key))return item.performance
 const clip=makeTakeClip(file,item.motion.duration,item.motion.startSeconds??0)
 return {...item.performance,clips:[...clips,clip]}
}

export function takeLibrary(item,instances,projects){
 const files=new Map()
 function add(file,duration,name){
  if(file?.type==='glb'&&file.kind==='Body'&&duration>0&&!files.has(file.key))
   files.set(file.key,{file,duration,name})
 }
 function actor(actor){
  for(const file of actor.project.files??[]){
   if(file.videoMotion)add(file,actor.motion?.duration,actor.name)
   if(file.walkCycle)add(file,loopSeconds(file),actor.name)
  }
  for(const clip of actor.performance?.clips??[])add(clip.file,clip.duration,clip.name)
 }
 actor(item)
 instances.forEach(actor)
 for(const project of projects){
  if(project.mode==='scene')project.instances.forEach(actor)
  else actor({project,name:project.name})
 }
 return [...files.values()]
}

export function upsertKey(keys,key,index){
 const result=keys.filter((k,i)=>i!==index&&(k.time!==key.time||k.joint!==key.joint))
 return [...result,key].sort((a,b)=>a.time-b.time)
}

// Blend in over the previous layer's final frames. The earlier layer stays
// at full weight underneath the transition, avoiding a dip to the base pose.
export function blendAfter(previous,next,seconds=.25){
 const fadeIn=Math.min(seconds,clipLength(previous),clipLength(next))
 return {...next,start:clipEnd(previous)-fadeIn,fadeIn}
}

const number=(v,min=-10000,max=10000)=>Number.isFinite(v)&&v>=min&&v<=max
const time=v=>number(v,0,Number.MAX_SAFE_INTEGER/1000)
const vector=v=>Array.isArray(v)&&v.length===3&&v.every(n=>number(n))
const label=v=>typeof v==='string'&&v.length>0&&v.length<=255
const records=(rows,check)=>rows===undefined||Array.isArray(rows)&&rows.every(r=>r&&check(r))
const unit=n=>number(n,0,1)
const side=name=>['Left','Right'].includes(name)
const interval=r=>time(r.start)&&time(r.end)&&r.end>r.start
export const defaultCleanup=()=>({enabled:true,smooth:.45,twist:.9,posture:.25,pins:[]})
export const defaultPhysics=()=>({enabled:true,plant:1,slope:.85,weight:.65,landing:.85,muscle:.6})
export const defaultBehavior=start=>({start,end:start+5,breath:.6,blink:1,shift:.35,gaze:.75,
 targetId:'',reaction:'none',tempo:1,delay:.2})
export const defaultPair=(partnerId,start)=>({partnerId,start,end:start+2,mode:'handshake',side:'Right',
 otherSide:'Right',blend:.45,align:true})
export const defaultTransfer=actorId=>({actorId,side:'Left',mode:'pass',at:.5,blend:.35,span:.08,
 offset:[0,0,0],rotation:[0,0,0]})
function validActions(item){
 const {cleanup:c,behavior:b,pairs,physics}=item.performance??{},a=item.attachment,t=a?.transfer
 if(physics!=null&&(typeof physics.enabled!=='boolean'||
    ![physics.plant,physics.slope,physics.weight,physics.landing,physics.muscle].every(unit)))return false
 if(c!=null&&(typeof c.enabled!=='boolean'||![c.smooth,c.twist,c.posture].every(unit)||
    !Array.isArray(c.pins)||!records(c.pins,p=>interval(p)&&side(p.side)&&time(p.blend)&&vector(p.position))))return false
 if(b!=null&&(!interval(b)||![b.breath,b.blink,b.shift,b.gaze].every(unit)||!number(b.tempo,.25,4)||
    !number(b.delay,0,10)||!['none','nod','shake','surprise'].includes(b.reaction)||
    b.targetId!==''&&(!label(b.targetId)||b.targetId===item.id)))return false
 if(!records(pairs,p=>interval(p)&&label(p.partnerId)&&p.partnerId!==item.id&&side(p.side)&&side(p.otherSide)&&
    typeof p.align==='boolean'&&time(p.blend)&&['handshake','hug'].includes(p.mode)))return false
 if(t!=null&&(a.mode!=='hand'||!label(t.actorId)||t.actorId===a.actorId||t.actorId===item.id||
    !side(t.side)||!number(t.at,.05,.95)||!number(t.blend,.01,10)||!number(t.span,0,4)||
    !vector(t.offset)||!vector(t.rotation)||!['pass','carry'].includes(t.mode)))return false
 return true
}

// Only whitelisted properties travel in a .forma3d snapshot. Disabled
// targets excluded by an export cannot leave dangling links in the copy.
export function copyPerformanceActions(item,copy,instances,hidden){
 const {cleanup:c,behavior:b,pairs,physics}=item.performance??{},t=item.attachment?.transfer
 if(physics){
  const {enabled,plant,slope,weight,landing,muscle}=physics
  copy.performance.physics={enabled,plant,slope,weight,landing,muscle}
 }
 const target=(id,actor=true)=>{
  if(!id)return ''
  const other=instances.find(i=>i.id===id)
  if(!other||actor&&['environment','object'].includes(other.project.mode))
   throw Object.assign(Error('Check the linked scene actor.'),{status:400})
  return other.enabled||hidden?other.id:''
 }
 if(c){
  const {enabled,smooth,twist,posture}=c
  copy.performance.cleanup={enabled,smooth,twist,posture,pins:c.pins.map(({side,start,end,position,blend})=>
    ({side,start,end,position:[...position],blend}))}
 }
 if(b){
  const {start,end,breath,blink,shift,gaze,reaction,tempo,delay}=b
  copy.performance.behavior={start,end,breath,blink,shift,gaze,reaction,tempo,delay,targetId:target(b.targetId,false)}
 }
 if(pairs)copy.performance.pairs=pairs.filter(p=>target(p.partnerId)).map(({partnerId,start,end,mode,side,otherSide,blend,align})=>
  ({partnerId,start,end,mode,side,otherSide,blend,align}))
 if(t&&copy.attachment&&target(t.actorId)){
  const {actorId,side,mode,at,blend,span,offset,rotation}=t
  copy.attachment.transfer={actorId,side,mode,at,blend,span,offset:[...offset],rotation:[...rotation]}
 }
}
export function remapPerformanceActions(item,ids){
 const b=item.performance?.behavior,t=item.attachment?.transfer
 if(b?.targetId)b.targetId=ids.get(b.targetId)
 for(const p of item.performance?.pairs??[])p.partnerId=ids.get(p.partnerId)
 if(t)t.actorId=ids.get(t.actorId)
}
export function removeActorLink(item,id){
 const p=item.performance,a=item.attachment
 let next=item
 if(a?.actorId===id)next={...item,attachment:null}
 else if(a?.transfer?.actorId===id)next={...item,attachment:{...a,transfer:null}}
 if(p?.behavior?.targetId===id||p?.pairs?.some(pair=>pair.partnerId===id)){
  const performance={...p}
  if(p.behavior?.targetId===id)performance.behavior={...p.behavior,targetId:''}
  if(p.pairs)performance.pairs=p.pairs.filter(pair=>pair.partnerId!==id)
  next={...next,performance}
 }
 return next
}
function validClip(c){
 return label(c.id)&&label(c.name)&&c.file?.type==='glb'&&c.file.kind==='Body'&&
  typeof c.file.key==='string'&&/^[0-9a-f-]{36}\.glb$/.test(c.file.key)&&
  time(c.start)&&time(c.duration)&&time(c.in)&&c.in<c.out&&number(c.out,0,c.duration)&&
  number(c.rate,.05,8)&&number(c.weight,0,1)&&layers.includes(c.layer)&&time(c.fadeIn)&&time(c.fadeOut)
}
export function validChoreography(item){
 const p=item.performance,a=item.attachment
 if(!validActions(item))return false
 if(item.performance?.drive!=null){
  try{driveRecord(item.performance.drive)}catch{return false}
 }
 if(p!=null){
  if(typeof p!=='object'||Array.isArray(p)||!records(p.clips,validClip)||
   !records(p.poses,r=>time(r.time)&&label(r.joint)&&vector(r.rotation))||
   !records(p.path,r=>time(r.time)&&vector(r.position)&&number(r.yaw))||
   p.ground!==undefined&&typeof p.ground!=='boolean'||
   p.ankleHeight!==undefined&&!number(p.ankleHeight,0,10))return false
 }
 if(a!=null&&(!['hand','reach','door'].includes(a.mode)||!time(a.start)||!time(a.end)||a.end<=a.start||
    !vector(a.offset)||!vector(a.rotation)||!vector(a.pivot)||!number(a.angle)||!time(a.blend)||
    !['Left','Right'].includes(a.side)||a.actorId===item.id||
    !(a.mode==='door'&&!a.actorId)&&!label(a.actorId)))return false
 return true
}

export function sampleClip(c,time){
 const elapsed=time-c.start,remaining=clipEnd(c)-time
 if(elapsed<0||remaining<0)return null
 const weight=c.weight*Math.min(1,c.fadeIn?elapsed/c.fadeIn:1,c.fadeOut?remaining/c.fadeOut:1)
 return weight>0?{time:Math.min(c.out,c.in+elapsed*c.rate),weight}:null
}

export function keyInterval(keys,time,initial){
 let from=initial,to=null
 for(const key of keys){
  if(key.time<=time&&key.time>=from.time)from=key
  if(key.time>time&&(!to||key.time<to.time))to=key
 }
 return {from,to:to??from,mix:to?(time-from.time)/(to.time-from.time):0}
}

export function pathAt(path,time){
 const {from,to,mix}=keyInterval(path,time,{time:0,position:[0,0,0],yaw:0})
 return {position:from.position.map((v,i)=>v+(to.position[i]-v)*mix),yaw:from.yaw+(to.yaw-from.yaw)*mix}
}
