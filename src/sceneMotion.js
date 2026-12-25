import {included} from './model.js'
import {asset,upload} from './storage.js'
import {captureVideo} from './videoCapture.js'
import {takeStart,validTakeTiming} from './takeTiming.js'
import {dialogueRecord} from './dialogueSettings.js'

export function motionTarget(project){
 if(project.mode==='object'||project.mode==='environment'||project.mode==='scene')return null
 if(project.source==='brandon')return {studio:true,
  hint:'Studio hair and joint bends are approximated on the animated copy.'}
 const parts=included(project),bodies=parts.filter(f=>f.kind==='Body'&&f.type==='glb')
 if(bodies.length!==1)return {error:'Use one visible GLB body. Choose a local Forma3D body or a rigged humanoid.'}
 return {body:bodies[0],hint:parts.length>1||typeof project.hair==='string'?
  'Only the body GLB and its built-in clothing will appear during this take. Remove the animation to restore separate pieces.':''}
}

// The active project is a normal self-contained scene snapshot. Existing
// Blender, autosave and history paths can use it even without the studio.
export function animatedCopy(item,file,{duration,fps,tracked,frames,body:useBody,coverage={},sync,trim,filledGaps,dialogue,webcam},bindings=new Set()){
 const original=item.motion?.original??item.project
 const {id,name}=original
 const {body}=motionTarget(item.project)
 const part={...file,videoMotion:true}
 if(body){
  for(const k of ['position','rotation','scale','outfitColors','hiddenLayers'])
   if(body[k]!=null)part[k]=body[k]
 }
 const project={id,name,source:'import',stage:5,hair:0,move:2,files:[part]}
 const channels=useBody===false?{}:{body:tracked}
 // Distinguish a missed detection (0) from an unsupported rig (null).
 for(const [key,count] of Object.entries(coverage))channels[key]=count&&!bindings.has(key)?null:count
 const motion={original,duration,fps,tracked,samples:frames.length,channels}
 if(filledGaps?.length)motion.filledGaps=filledGaps.map(({first,count})=>({first,count}))
 if(takeStart(item.motion))motion.startSeconds=takeStart(item.motion)
 if(trim){
  motion.trim={start:trim.start,end:trim.end}
  if(!validTakeTiming(motion))throw Error('Check the source clip range.')
 }
 if(sync&&coverage.lips>0)motion.sync={
  audio:sync.audio&&bindings.has('lips'),tongue:sync.tongue?bindings.has('tongue'):null
 }
 if(webcam)motion.webcam=true
 if(dialogue){
  motion.dialogue=dialogueRecord(dialogue)
  motion.sync={...motion.sync,audio:true}
 }
 return {project,motion}
}

export function clearMotion(item){
 return {project:item.motion.original,motion:null}
}

export function supportedTracking({body=true,face=true,fingers=true,lipSync=face,tongue=lipSync,useAudio=true},support){
 const sync=lipSync&&support.lipSync
 return {body:body&&support.body,face:face&&support.face,fingers:fingers&&support.fingers,handSides:support.handSides,
  lipSync:sync,tongue:sync&&tongue&&support.tongue,useAudio:sync&&useAudio&&support.useAudio}
}

export async function prepareMotion(item,signal){
 // Re-solve from the original rig, including on body-only takes which
 // predate the finger joints and facial controls.
 const target=motionTarget(item.motion?.original.source==='import'?item.motion.original:item.project)
 if(!target||target.error)throw Error(target?.error||'Select a character in the scene.')
 const {body}=target
 if(!body)return {item,support:{body:true,face:true,fingers:true,lipSync:true,tongue:true,useAudio:true}}
 const response=await fetch(asset(body),{signal,redirect:'error'})
 if(!response.ok)throw Error('Could not load the original body.')
 const [bytes,rig]=await Promise.all([response.arrayBuffer(),import('./retargetMotion.js')])
 signal.throwIfAborted()
 return {item,body,bytes,support:rig.inspectMotionRig(bytes,body)}
}

export async function generateMotion(item,options,getModels){
 const {signal,onProgress,prepared}=options
 // Bind the exact asset inspected by the dialog, even on a replacement take.
 const {body,bytes,support}=prepared?.item===item?prepared:await prepareMotion(item,signal)
 const tracking=supportedTracking(options,support)
 if(!tracking.body&&!tracking.face&&!tracking.fingers&&!tracking.lipSync)
  throw Error('Choose at least one type of movement.')
 const capture=options.capture??await captureVideo({...options,...tracking})
 onProgress({progress:.86,status:'Binding character…'})
 signal.throwIfAborted()
 let data,bindings
 const report=value=>{bindings=value}
 if(!body){
  const {studioMotion}=await import('./studioMotion.js')
  const models=getModels()
  if(!models)throw Error('Wait for the character to finish loading.')
  data=await studioMotion(item.project,capture,onProgress,signal,models,report)
 }else{
  const {retargetMotion}=await import('./retargetMotion.js')
  data=await retargetMotion(bytes,body,capture,report)
 }
 signal.throwIfAborted()
 onProgress({progress:.96,status:'Saving animated GLB…'})
 const name=item.name.replace(/[^\p{L}\p{N} ._-]/gu,'_').trim().slice(0,60)||'Character'
 const file=await upload(new File([data],name+' - motion.glb',{type:'model/gltf-binary'}),'Body',5)
 signal.throwIfAborted()
 return animatedCopy(item,file,capture,bindings)
}
