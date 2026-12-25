import {armSolver,playbackArms} from './armRig.js'
import {armStride,driveSample,scanStride} from './drive.js'
import {motionSolver} from './scanMotion.js'
import {scanLoop,scanName} from './scanPerformance.js'
import {sides} from './scanAnatomy.js'

// Transient editor state only. A paused frame can be redrawn without
// rebaking the GLB or changing the playback/undo/export state.
let draft
const players=new Map()
// The standalone Motion player and its inspector are siblings. Register
// the active playhead only while its matching GLB is mounted.
export function connectScanPlayer(key,controls){
 players.set(key,controls)
 return ()=>{if(players.get(key)===controls)players.delete(key)}
}
export const scanPlayer=key=>players.get(key)
const listeners=new Set()
const notify=()=>listeners.forEach(redraw=>redraw())
export function watchScanDraft(redraw){
 listeners.add(redraw)
 return ()=>listeners.delete(redraw)
}

export function previewScan(file,itemId,value,recorded){
 const saved=scanLoop(file),name=scanName(file)
 if(!saved?.mouth||!value)return
 const settings={...value,body:recorded?'walk':saved.body}
 const hands=changedHands(saved,value)
 const face=['expression','mouth','blink'].some(k=>saved[k]!==value[k])
 const breathe=saved.breathe!==value.breathe
 if(!Object.keys(hands).length&&!face&&!breathe)return
 const accent=!recorded&&saved.mouth!==value.mouth
 return showDraft({key:file.key,itemId,solve:motionSolver(name,settings),hands,face,breathe,accent})
}

function changedHands(saved,value){
 const hands={}
 for(const side of sides){
  const a=saved.hands?.[side],b=value.hands?.[side]
  if(JSON.stringify(a)===JSON.stringify(b))continue
  const affects=(hand,part)=>hand&&(!hand.part||hand.part===part||hand.part==='hand'||hand.part==='wrist'&&part==='arm')
  hands[side]={arm:affects(a,'arm')||affects(b,'arm'),fingers:affects(a,'fingers')||affects(b,'fingers')}
 }
 return hands
}

export function previewArms(file,itemId,value,recorded){
 const saved=file.armMotion
 if(!saved)return
 const hands=changedHands(saved,value)
 if(saved.body!==value.body)for(const side of sides)hands[side]={arm:true,fingers:true}
 if(!Object.keys(hands).length)return
 const armMotion=recorded?{...value,body:'walk'}:value
 return showDraft({key:file.key,itemId,armMotion,hands})
}

function showDraft(entry){
 draft=entry
 notify()
 return ()=>{
  if(draft!==entry)return
  draft=null
  notify()
 }
}

export function scanDraft(inScene){
 return draft&&!!draft.itemId===inScene?draft:null
}

// Paint with local rotations and morph weights on this placement only.
// Restore immediately, even on renderer errors or a stationary playhead.
export function paintScan(draft,root,seconds,paint,frames){
 if(!draft||!root)return paint()
 const frame=frames?.length?driveSample(frames,seconds??0):undefined
 const restore=[]
 try{
  if(draft.armMotion){
   const fit=playbackArms(root)
   if(!fit)return paint()
   if(draft.fit!==fit){
    draft.fit=fit
    draft.sample=armSolver(fit,draft.armMotion)
   }
   draft.sample(seconds??0,(bone,q,key)=>{
    const part=draft.hands[sides.find(side=>key.startsWith(side))]
    if(!part||!part[/Hand.+/.test(key)?'fingers':'arm'])return
    const old=bone.quaternion.clone()
    restore.push(()=>bone.quaternion.copy(old))
    bone.quaternion.copy(q)
   },frame&&armStride(frame))
   root.updateMatrixWorld(true)
   return paint()
  }
  const {pose,weights,lids,oral}=draft.solve(seconds??0,frame&&scanStride(frame))
  for(const [key,state] of Object.entries(pose)){
   const size=key==='Ribs'||key==='Belly'
   const expression=draft.accent&&['Head','Neck','UpperChest','RightShoulder','LeftShoulder'].includes(key)
   const part=draft.hands[sides.find(side=>key.startsWith(side))]
   const arm=part&&(/Hand.+/.test(key)?part.fingers:part.arm&&/(Arm|Hand)$/.test(key))
   if(!expression&&!(size&&draft.breathe)&&!arm)continue
   const bone=root.getObjectByName(key)
   if(!bone?.isBone)continue
   const value=size?bone.scale:bone.quaternion
   const previous=value.clone()
   restore.push(()=>value.copy(previous))
   value.copy(size?state.scale:state.rotation)
  }
  if(draft.face)for(const name of ['Expression','Eyelids','OralRim','OralInterior']){
   const mesh=root.getObjectByName(name),old=mesh?.morphTargetInfluences
   if(!old)continue
   const data=name==='Eyelids'?lids:name==='OralInterior'?
    Object.keys(mesh.morphTargetDictionary).map(k=>oral[k]??0):weights
   if(old.length!==data.length)continue
   restore.push(()=>{mesh.morphTargetInfluences=old})
   mesh.morphTargetInfluences=data
  }
  root.updateMatrixWorld(true)
  return paint()
 }finally{
  for(const reset of restore)reset()
  root.updateMatrixWorld(true)
 }
}
