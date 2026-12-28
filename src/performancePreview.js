import * as T from 'three'
import {createRenderer} from './gpuRenderer.js'
import {nodeSwap} from './nodeSwap.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {bindStudio} from './studioMotion.js'
import {rigBody} from './bodyRig.js'
import {prepareFace} from './faceMotion.js'
import {prepareFingers,fingerTracks} from './fingerMotion.js'
import {expressionTracks} from './expressionTracks.js'
import {liveBodyPose} from './retargetMotion.js'
import {armLayer} from './armLayer.js'
import {readMotionGLB} from './motionGLB.js'
import {scanSpeaker} from './scanDialogue.js'
import {normalizeBrandonWalk} from './brandonWalkRig.js'
import {disposeModel} from './sceneObjects.js'

async function readPreview(prepared,getModels,signal){
 const {item,body,bytes}=prepared
 if(!body){
  const models=getModels?.()
  if(!models)throw Error('Wait for the studio character to load before animating.')
  return {root:bindStudio(item.project,models),source:'studio',settings:item.project}
 }
 const manager=new T.LoadingManager()
 manager.setURLModifier(uri=>{
  if(!/^(blob:|data:)/i.test(uri))throw Error('Choose a self-contained GLB.')
  return uri
 })
 const {scene}=await new GLTFLoader(manager).parseAsync(bytes,'')
 if(signal.aborted){disposeModel(scene);signal.throwIfAborted()}
 try{
  const settings=body.bodySettings
  if(body.rigSource==='brandon'){
   normalizeBrandonWalk(scene)
   return {root:scene,source:'brandon',settings}
  }
  if(body.generatedBy==='local'&&settings){
   if(body.walkCycle)return {root:scene,source:'local',settings}
   const {root}=rigBody(scene,settings)
   // rigBody copies buffers and materials, retaining decoded texture maps.
   disposeModel(scene,true)
   return {root,source:'local',settings}
  }
  return {root:scene}
 }catch(e){disposeModel(scene);throw e}
}

// The solver and shape-key matcher are shared with GLB export. Reapply
// the authored rest state before solving a sample so scrubbing is reversible.
export function previewDriver(root,support,source,settings,file,gait){
 if(source){
  if(support.fingers)prepareFingers(root,source,settings)
  if(support.face||support.lipSync)prepareFace(root,source,settings)
 }
 const body=support.body?liveBodyPose(root):null
 const speaker=scanSpeaker(root,file)
 const arms=armLayer(root,file,gait,speaker)
 const bones=new Map(),rest=[],shapes=new Map()
 root.traverse(o=>{
  if(o.isMesh){
   o.frustumCulled=false
   if(o.morphTargetInfluences)shapes.set(o.uuid,{o,base:[...o.morphTargetInfluences]})
  }
  if(o.isBone){
   bones.set(o.name,o)
   rest.push({o,p:o.position.clone(),q:o.quaternion.clone(),scale:o.scale.clone()})
  }
 })
 const times=new Float32Array([0])
 return ({body:frame,face,Left,Right,time=0,accent}={})=>{
  for(const {o,p,q,scale} of rest){o.position.copy(p);o.quaternion.copy(q);o.scale.copy(scale)}
  for(const {o,base} of shapes.values())for(let i=0;i<base.length;i++)o.morphTargetInfluences[i]=base[i]
  // Solve in the unposed palm basis, then apply only measured channels
  // over the same wrist and finger keys as the exported take.
  const fingers=Left||Right?fingerTracks(root,{hands:{Left:[Left],Right:[Right]}},times):[]
  if(speaker&&accent){
   const sample=speaker.sample(time,accent,face)
   for(const [key,value] of Object.entries(sample.pose)){
    const bone=bones.get(key)
    bone.position.copy(value.translation).multiplyScalar(.001)
    bone.quaternion.copy(value.rotation)
    bone.scale.copy(value.scale)
   }
   face=sample.face
  }else{
   if(body&&frame)body(frame)
   arms?.(time,!!frame,accent,(bone,field,a)=>bone[field].fromArray(a))
  }
  for(const track of fingers)bones.get(track.name.slice(0,-11))?.quaternion.fromArray(track.values)
  if(face)for(const track of expressionTracks(root,[face],times)){
   const {o}=shapes.get(track.name.split('.')[0])
   for(let i=0;i<track.values.length;i++)o.morphTargetInfluences[i]=track.values[i]
  }
  root.updateMatrixWorld(true)
 }
}

// With `webgpu` the preview is drawn with WebGPU when the computer supports it.
export async function performancePreview(canvas,prepared,getModels,signal,{webgpu=false}={}){
 const {root,source,settings}=await readPreview(prepared,getModels,signal)
 let renderer,controls,observer,swap
 const dispose=()=>{
  observer?.disconnect()
  controls?.dispose()
  disposeModel(root,source==='studio')
  // Studio geometry is baked into private buffers. Only its textures belong
  // to the open scene and must survive closing a preview.
  if(source==='studio')root.traverse(o=>o.geometry?.dispose())
  swap?.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss?.()
 }
 try{
  signal.throwIfAborted()
  const gait=prepared.body?.armMotion?.body==='native'?readMotionGLB(prepared.bytes).json.asset.extras?.formaGait:null
  const pose=previewDriver(root,prepared.support,source,settings,prepared.body,gait)
  const made=await createRenderer({webgpu,canvas,alpha:true,antialias:true})
  renderer=made.renderer
  // The studio character's materials carry shader edits: draw their WebGPU versions.
  if(made.kind==='webgpu')swap=nodeSwap((await import('./nodeMaterials.js')).nodeMaterial)
  signal.throwIfAborted()
  renderer.setPixelRatio(Math.min(1.5,devicePixelRatio))
  const scene=new T.Scene()
  const key=new T.DirectionalLight(0xffead4,2.15)
  key.position.set(2,3,4)
  scene.add(root,key,new T.HemisphereLight(0xffffff,0xc3d6ef,1.65))
  const bounds=new T.Box3().setFromObject(root,true)
  if(bounds.isEmpty())throw Error('No character geometry to preview.')
  const center=bounds.getCenter(new T.Vector3()),size=bounds.getSize(new T.Vector3())
  const span=Math.max(size.y,size.x,.001)
  const camera=new T.OrthographicCamera(-1,1,1,-1,.001,span*20)
  camera.position.copy(center);camera.position.z+=span*4
  controls=new OrbitControls(camera,canvas)
  const draw=()=>swap?swap.draw(scene,()=>renderer.render(scene,camera)):renderer.render(scene,camera)
  let closeUp=false
  function resize(){
   const w=canvas.clientWidth,h=canvas.clientHeight
   if(!w||!h)return
   const proportion=w/h
   const target=center.clone()
   if(closeUp)target.y=bounds.max.y-.085*size.y
   camera.position.add(target).sub(controls.target)
   controls.target.copy(target);controls.update()
   const r=closeUp?.137*size.y*Math.max(1,.7/proportion):.58*Math.max(size.y,size.x/proportion)
   Object.assign(camera,{left:-r*proportion,right:r*proportion,top:r,bottom:-r})
   camera.updateProjectionMatrix()
   renderer.setSize(w,h,false);draw()
  }
  controls.target.copy(center);controls.update()
  controls.addEventListener('change',draw)
  observer=new ResizeObserver(resize)
  observer.observe(canvas);resize()
  return {
   show(sample){pose(sample);draw()},
   focus(head){closeUp=head;camera.zoom=1;resize()},
   dispose
  }
 }catch(e){dispose();throw e}
}
