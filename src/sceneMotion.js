import {included} from './model.js'
import {asset,upload} from './storage.js'
import {captureVideo} from './videoCapture.js'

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
export function animatedCopy(item,file,{duration,fps,tracked,frames,body:useBody,coverage={},sync},bindings=new Set()){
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
 if(sync&&coverage.lips>0)motion.sync={
  audio:sync.audio&&bindings.has('lips'),tongue:sync.tongue?bindings.has('tongue'):null
 }
 return {project,motion}
}

export function clearMotion(item){
 return {project:item.motion.original,motion:null}
}

export async function generateMotion(item,options,getModels){
 const {signal,onProgress}=options
 // Re-solve from the original rig, including on body-only takes which
 // predate the finger joints and facial controls.
 const target=motionTarget(item.motion?.original.source==='import'?item.motion.original:item.project)
 if(!target||target.error)throw Error(target?.error||'Select a character in the scene.')
 const {body,studio}=target
 let bytes,rig
 if(body){
  const response=await fetch(asset(body),{signal,redirect:'error'})
  if(!response.ok)throw Error('Could not load the original body.')
  bytes=await response.arrayBuffer()
  rig=await import('./retargetMotion.js')
  signal.throwIfAborted()
  rig.checkMotionRig(bytes,body,options.body)
 }
 const capture=await captureVideo(options)
 onProgress({progress:.86,status:'Binding character…'})
 signal.throwIfAborted()
 let data,bindings
 const report=value=>{bindings=value}
 if(studio){
  const {studioMotion}=await import('./studioMotion.js')
  const models=getModels()
  if(!models)throw Error('Wait for the character to finish loading.')
  data=await studioMotion(item.project,capture,onProgress,signal,models,report)
 }else data=await rig.retargetMotion(bytes,body,capture,report)
 signal.throwIfAborted()
 onProgress({progress:.96,status:'Saving animated GLB…'})
 const name=item.name.replace(/[^\p{L}\p{N} ._-]/gu,'_').trim().slice(0,60)||'Character'
 const file=await upload(new File([data],name+' - motion.glb',{type:'model/gltf-binary'}),'Body',5)
 signal.throwIfAborted()
 return animatedCopy(item,file,capture,bindings)
}
