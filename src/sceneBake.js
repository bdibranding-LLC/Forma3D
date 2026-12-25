import {AnimationMixer,Group,PerspectiveCamera,Quaternion,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {readTakeClip} from './choreographyClips.js'
import {createChoreography} from './sceneChoreography.js'
import {sceneDynamics} from './sceneDynamics.js'
import {directCamera} from './directorCamera.js'
import {createEnvironment} from './environmentGeometry.js'
import {animateRiggedGLB,readMotionGLB,readSkeleton,writeMotionGLB} from './motionGLB.js'
import {scenePlayback} from './sceneBuild.js'
import {place,placementBounds} from './scenePlacement.js'
import {packageTransform} from './scenePackageChecks.js'
import {takeTime} from './takeTiming.js'
import {walkPlayback} from './walkPlayback.js'

// Preserve the original GLB payload and address nodes by glTF index, even
// when names collide. Skip textures in the sampling copy. No renderer,
// browser image decoder or mutable editor state participates in a bake.
async function loadGeometry(bytes,part,surfaces){
 const {json,bin}=readMotionGLB(bytes.buffer)
 delete json.images
 delete json.textures
 // Retain material names and cloth/hair markers for the spring solver
 // without decoding any of the source image data.
 if(json.materials)json.materials=json.materials.map(({name,extras})=>({name,extras}))
 const geometry=writeMotionGLB(json,[bin],bin.byteLength)
 const {scene,animations,parser}=await new GLTFLoader().parseAsync(geometry,'')
 scene.animations=animations
 const nodes=[]
 scene.traverse(node=>{
  const id=parser.associations.get(node)?.nodes
  if(id==null)return
  // Multiple materials can split a glTF node into several Three meshes.
  const face=node.morphTargetInfluences?node:node.children.find(n=>n.morphTargetInfluences)
  nodes.push({id,node,face:json.nodes[id].mesh!=null?face:null})
  if(json.nodes[id].mesh!=null)for(const mesh of node.isMesh?[node]:node.children.filter(m=>m.isMesh))
   surfaces.set(mesh,{part,id,slot:parser.associations.get(mesh)?.primitives??0})
 })
 return {scene,nodes,parts:json.animations?.map(a=>a.extras?.forma3d?.part)}
}

// Each region is a weighted combination of eight guides. Keep the 24 scalar
// tracks per region rather than duplicating every mesh vertex on every frame.
// Blender reconstructs the same deformation before applying the armature.
function annotateGuides(bytes,part){
 const {json,bin}=readMotionGLB(bytes.buffer)
 for(const {id} of part.guides){
  const node=json.nodes[id]
  node.extras={...node.extras,formaGuideNode:id}
 }
 return new Uint8Array(writeMotionGLB(json,[bin],bin.length))
}

// Allocate each sampled channel only on the first change. Most accessory
// meshes and many helper joints never move relative to their parent.
function recorder(nodes,times,reserve){
 const channels=[],tracks=[]
 function watch(node,id,key){
  const initial=key==='morphTargetInfluences'?node[key].slice():node[key].toArray()
  const size=initial.length,values=initial.slice()
  let samples
  channels.push(frame=>{
   const current=key==='morphTargetInfluences'?node[key]:node[key].toArray(values)
   if(!samples){
    if(!initial.some((x,i)=>Math.abs(current[i]-x)>1e-8||!Number.isFinite(current[i])))return
    reserve(times.length*size*4)
    samples=new Float32Array(times.length*size)
    tracks.push({name:id+'.'+key,times,values:samples})
    for(let i=0;i<frame;i++)samples.set(initial,i*size)
   }
   if(key==='quaternion'&&frame){
    const offset=(frame-1)*size
    if(current.reduce((sum,v,i)=>sum+v*samples[offset+i],0)<0)
     for(let i=0;i<size;i++)current[i]=-current[i]
   }
   samples.set(current,frame*size)
  })
 }
 for(const {id,node,face} of nodes){
  for(const key of ['position','quaternion','scale'])watch(node,id,key)
  if(face)watch(face,id,'morphTargetInfluences')
 }
 return {
  sample(frame){for(const channel of channels)channel(frame)},
  finish(){channels.length=0;return tracks.length?this.encode:null},
  encode(bytes){
   if(!tracks.length)return bytes
   if(tracks.some(t=>!t.values.every(Number.isFinite)))throw Error('A motion track contains invalid values.')
   const {json,bin}=readMotionGLB(bytes.buffer)
   const {root}=readSkeleton(json),byName=new Map()
   root.traverse(node=>byName.set(String(node.userData.index),node))
   return new Uint8Array(animateRiggedGLB({json,bin,skeleton:{byName}},{name:'Forma Scene',tracks},true))
  }
 }
}

function worldRecorder(group,times,reserve){
 const position=new Vector3(),rotation=new Quaternion()
 function pose(){
  group.getWorldPosition(position)
  group.getWorldQuaternion(rotation)
  return [...position.toArray(),...rotation.toArray()]
 }
 const initial=pose()
 let keys
 return frame=>{
  const next=pose()
  if(!next.every(Number.isFinite))throw Error('Check the sampled movement path and actor placement.')
  if(!keys&&next.some((v,i)=>Math.abs(v-initial[i])>1e-8)){
   reserve(times.length*128)
   keys=Array(frame).fill(initial)
  }
  keys?.push(next)
  return keys
 }
}

// A single shared scene clock is necessary for handoffs, ground contacts
// and camera targets. Sample in the same order as SceneCanvas.samplePose.
export async function bakeScene(scene,plans,manifest,{bytesFor,read,signal,check,onSample,onPrepare}){
 const entries=new Map(),players=[],components=[]
 let warning='',memory=0
 const reserve=bytes=>{
  memory+=bytes
  if(memory>256*1024**2)throw Error('This animation is too large. Shorten it or lower the Director frame rate.')
 }
 const actions=createChoreography({report:message=>{warning=message},load:async file=>{
  const bytes=await read(file.key,signal)
  check()
  return readTakeClip(bytes)
 }})
 const fps=manifest.fps,cuts=manifest.cameraCuts??[]
 const duration=Math.max(scenePlayback(scene).duration,manifest.durationSeconds??0)
 const frames=Math.max(1,Math.ceil(duration*fps-1e-8))
 if(!Number.isSafeInteger(frames)||frames>216000)throw Error('Shorten the scene or lower the Director frame rate before baking.')
 const times=Float32Array.from({length:frames+1},(_,i)=>i/fps)
 manifest.durationSeconds=frames/fps
 const camera=new PerspectiveCamera(),target=new Vector3(),cameras=[]
 const needsGround=plans.some(({item})=>item.performance?.ground||item.performance?.physics?.enabled)
 const surfaces=new WeakMap(),tracks=new WeakMap()
 const dynamics=sceneDynamics((mesh,region,ring)=>{
  const surface=surfaces.get(mesh)
  if(!surface)return
  let track=tracks.get(region)
  if(!track){
   reserve(times.length*280)
   const {part,id,slot}=surface
   track={id,slot,kind:region.kind,scale:Math.max(.001,mesh.getWorldScale(new Vector3()).length()/Math.sqrt(3)),keys:[]}
   ;(part.guides??=[]).push(track)
   tracks.set(region,track)
  }
  track.keys.push(ring.flatMap(p=>p.toArray().map(v=>Math.round(v*1e6))))
 })
 manifest.baked={frames,...(cuts.length?{cameras}:{})}
 if(cuts.length)reserve(times.length*180)
 try{
  for(const [index,{item,parts}] of plans.entries()){
   onPrepare(index+1,plans.length)
   check()
   const root=new Group()
   place(root,item)
   entries.set(item.id,{item,root,bounds:placementBounds(root)})
   if(item.project.mode==='environment'){
    if(needsGround||cuts.some(c=>c.trackId===item.id))root.add(createEnvironment(item.project.environment))
    continue
   }
   for(const part of parts){
    check()
    const bytes=await bytesFor(item,part)
    const {scene:model,nodes,parts:clipParts}=await loadGeometry(bytes,part,surfaces)
    check()
    const group=new Group().add(model)
    place(group,packageTransform(part.file))
    root.add(group)
    const record=recorder(nodes,times,reserve)
    components.push({part,world:worldRecorder(group,times,reserve),record})
    if(part.file?.videoMotion||part.file?.walkCycle){
     const player=walkPlayback(model,null)
     players.push({dispose:player.dispose,sample:time=>player.sample(item.motion?takeTime(item.motion,time):time,part.file.videoMotion)})
    }else if(part.kind==='prop'&&model.animations.length){
     // Independent doors and other moving parts share the scene clock.
     // Each part's first clip holds its end pose. Spin continues to loop.
     const selected=new Set()
     for(const [index,clip] of model.animations.entries()){
      const spin=clip.name==='Rotation loop',id=clipParts?.[index]
      if(!spin&&selected.has(id))continue
      if(!spin)selected.add(id)
      const mixer=new AnimationMixer(model)
      mixer.clipAction(clip).play()
      players.push({sample:time=>mixer.setTime(spin?time:Math.min(time,Math.max(0,clip.duration-1e-7))),
       dispose:()=>mixer.stopAllAction()})
     }
    }
   }
  }
  await actions.prepare(entries)
  check()
  for(let frame=0;frame<=frames;frame++){
   const time=frame/fps
   if(frame%16===0){
    onSample(frame,frames)
    if(frame)await new Promise(resolve=>setTimeout(resolve,0))
    check()
   }
   actions.restore()
   for(const player of players)player.sample(time)
   for(const entry of entries.values())entry.bounds.invalidate()
   actions.apply(entries,time)
   if(warning||!actions.ready())throw Error(warning||'Unable to sample the motion layers.')
   dynamics.apply(entries,time,scene.director?.dynamics,()=>{})
   for(const {part,world,record} of components){
    record.sample(frame)
    part.worldKeys=world(frame)
   }
   if(cuts.length){
    for(const entry of entries.values())entry.bounds.invalidate()
    const view=directCamera(camera,target,scene.cameraViews,cuts,entries,time,scene.atmosphere?.cinema)
    const row=[...view.eye.toArray(),...view.rotation.toArray(),view.fov,view.focus,view.aperture]
    if(!row.every(Number.isFinite))throw Error('Check the Director shots and lens settings.')
    cameras.push(row)
   }
  }
  for(const {part,record} of components){
   const encode=record.finish()
   part.encode=part.guides?source=>annotateGuides(encode?encode(source):source,part):encode
  }
 }finally{
  dynamics.clear()
  actions.dispose()
  for(const player of players)player.dispose()
  for(const {root} of entries.values())root.traverse(node=>{
   node.geometry?.dispose()
   node.skeleton?.dispose()
   for(const material of [node.material].flat())material?.dispose()
  })
 }
}
