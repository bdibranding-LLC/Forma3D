import {MathUtils,Quaternion,Vector3} from 'three'
import {angles,bindTake,point,readRig,rotation,solveLimb} from './choreographyRig.js'
import {pathAt} from './choreography.js'

const up=new Vector3(0,1,0)
const sides=['Left','Right']
const identity=new Quaternion()
const clamp=MathUtils.clamp
const jointOf=(track,rig)=>rig.find(track.name.slice(0,track.name.lastIndexOf('.')))

// Keep the input take immutable. Estimate a sample from its neighbours in
// time (compressed holds are irregularly spaced), then reduce deviations.
// Treat isolated flips separately from ordinary movement and cap axial
// twist relative to the first pose, leaving swing and limb lengths alone.
export function filterMotion(clip,rig,settings,events,trim){
 if(!settings?.enabled||!settings.smooth&&!settings.twist)return clip
 const tracks=clip.tracks.map(track=>{
  const bone=jointOf(track,rig)
  const rotate=track.name.endsWith('.quaternion')
  if(!bone?.isBone||!rotate&&!track.name.endsWith('.position'))return track
  const {times,values}=track
  if(times.length<2||track.getValueSize()!==(rotate?4:3))return track
  const output=track.clone(),width=rotate?4:3
  const value=i=>rotate?new Quaternion().fromArray(values,i*width).normalize():new Vector3().fromArray(values,i*width)
  const axis=bone.children.find(n=>n.isBone&&n.position.lengthSq())?.position.clone().normalize()
  const limited=axis&&/arm|thigh|leg|fore|shin|wrist|neck/i.test(bone.name)
  const reference=value(0)
  function mark(type,i,severity){
   if(!events)return
   if(trim&&(times[i]<trim.in||times[i]>trim.out))return
   const event=events[type]
   event.count++
   if(severity>event.peak)Object.assign(event,{time:times[i],joint:bone.name,peak:severity})
  }
  for(let i=1;i<times.length;i++){
   const current=value(i)
   if(i<times.length-1&&times[i+1]>times[i-1]){
    const before=value(i-1),after=value(i+1)
    const t=(times[i]-times[i-1])/(times[i+1]-times[i-1])
    if(rotate){
     const shortArc=before.angleTo(after)<1
     const expected=before.slerp(after,t)
     const error=current.angleTo(expected)
     const flip=shortArc&&error>1.1
     if(flip)mark('twist',i,error)
     else if(error>.09&&times[i+1]-times[i-1]<.28)mark('jitter',i,error)
     const smooth=times[i+1]-times[i-1]<.28?settings.smooth*.6:0
     current.slerp(expected,Math.max(smooth,flip?settings.twist:0))
    }else if(times[i+1]-times[i-1]<.28){
     const expected=before.lerp(after,t)
     const error=current.distanceTo(expected)
     if(error>.014)mark('jitter',i,error)
     current.lerp(expected,settings.smooth*.6)
    }
   }
   if(rotate&&limited){
    const delta=reference.clone().invert().multiply(current)
    const dot=axis.x*delta.x+axis.y*delta.y+axis.z*delta.z
    const twist=new Quaternion(axis.x*dot,axis.y*dot,axis.z*dot,delta.w).normalize()
    const angle=identity.angleTo(twist),limit=Math.PI*2/3
    if(angle>limit){
     mark('twist',i,angle)
     const capped=twist.clone().slerp(identity,settings.twist*(angle-limit)/angle)
     current.multiply(twist.invert()).multiply(capped).normalize()
    }
   }
   current.toArray(output.values,i*width)
  }
  return output
 })
 return {tracks}
}

function spineInfo(rig){
 const base=rig.find('Spine')??rig.find('Chest'),head=rig.find('Neck')??rig.find('Head')
 if(!base||!head||!base.getObjectById(head.id))return null
 const axis=point(head).sub(point(base)).normalize()
 return {base,axis,lean:axis.angleTo(up)}
}
export function upright(rig,strength,save){
 if(!strength)return
 const info=spineInfo(rig)
 if(!info||info.lean<.025)return
 const {base,axis,lean}=info
 save(base)
 const delta=new Quaternion().setFromUnitVectors(axis,up).slerp(identity,1-strength*Math.min(1,.45/lean))
 base.quaternion.copy(rotation(base.parent).invert().multiply(delta).multiply(rotation(base))).normalize()
}

export function pinFeet(root,rig,pins,seconds,save){
 const pole=new Vector3(0,0,1).applyQuaternion(rotation(root))
 for(const p of pins){
  const within=Math.min(seconds-p.start,p.end-seconds)
  if(within<0)continue
  const foot=rig.find(p.side+'Foot')
  if(!foot)continue
  const amount=p.blend?MathUtils.smoothstep(within,0,Math.min(p.blend,(p.end-p.start)/2)):1
  if(!amount)continue
  const target=point(foot).lerp(new Vector3().fromArray(p.position),amount)
  solveLimb(rig.find(p.side+'UpperLeg'),rig.find(p.side+'LowerLeg'),foot,target,pole,save)
 }
}

// Sample the raw take synchronously. All writes are restored before the
// renderer can paint a frame. Detect drift only in near-ground intervals.
export function diagnoseMotion(models,item,selected){
 const rig=readRig(models),clip=selected?.animation??rig.animations.find(c=>c.name==='Forma Walk')??rig.animations[0]
 const report={jitter:{count:0,peak:0},twist:{count:0,peak:0},lean:0,slides:[],clip:!!clip}
 const fix={enabled:true,smooth:.5,twist:1}
 const fps=24,duration=selected?(selected.out-selected.in)/selected.rate:clip?.duration??0
 const start=selected?.start??item.motion?.startSeconds??0
 const samples=Math.min(900,Math.ceil(duration*fps))
 const feet=sides.map(side=>({side,foot:rig.find(side+'Foot'),points:[]})).filter(f=>f.foot)
 const saved=new Map(),rootQ=angles(item.rotation)
 const save=node=>{
  if(!saved.has(node))saved.set(node,{position:node.position.clone(),quaternion:node.quaternion.clone(),scale:node.scale.clone()})
 }
 if(clip)filterMotion(clip,rig,fix,report,selected)
 const play=clip&&bindTake(clip,rig)
 try{
  for(let i=0;i<=samples;i++){
   const time=samples?duration*i/samples:0
   play?.(selected?selected.in+time*selected.rate:time,1,'body',save)
   const lean=spineInfo(rig)?.lean??0
   if(lean>report.lean){report.lean=lean;report.leanTime=start+time}
   const path=pathAt(item.performance?.path??[],start+time)
   for(const f of feet){
    const pos=models.worldToLocal(point(f.foot)).multiplyScalar(item.scale).applyQuaternion(rootQ)
     .applyAxisAngle(up,MathUtils.degToRad(path.yaw)).add(new Vector3().fromArray(item.position))
     .add(new Vector3().fromArray(path.position))
    f.points.push({pos,time:start+time})
   }
  }
 }finally{
  for(const [node,s] of saved){
   node.position.copy(s.position)
   node.quaternion.copy(s.quaternion)
   node.scale.copy(s.scale)
  }
  models.updateWorldMatrix(true,true)
 }
 for(const category of ['jitter','twist']){
  const event=report[category]
  if(event.count)event.time=start+(selected?clamp((event.time-selected.in)/selected.rate,0,duration):event.time)
 }
 for(const {side,points} of feet){
  const floor=Math.min(...points.map(p=>p.pos.y))
  let run=[]
  for(const sample of [...points,null]){
   if(sample&&sample.pos.y-floor<=.025*item.scale){run.push(sample);continue}
   const first=run[0],last=run.at(-1)
   if(first&&last.time-first.time>=.12){
    const distance=Math.hypot(last.pos.x-first.pos.x,last.pos.z-first.pos.z)
    if(distance>.025*item.scale)report.slides.push({distance,side,start:first.time,end:last.time,
     position:run[Math.floor(run.length/2)].pos.toArray(),blend:.045})
   }
   run=[]
  }
 }
 report.lean=MathUtils.radToDeg(report.lean)
 return report
}
