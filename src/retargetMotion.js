import {AnimationClip,Box3,LoadingManager,Matrix4,Quaternion,QuaternionKeyframeTrack,Vector3,VectorKeyframeTrack} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {rigBody} from './bodyRig.js'
import {addSkinMaps,separateSkinMaps} from './portraitGLB.js'
import {readMotionGLB,readSkeleton,animateRiggedGLB,compactFaceTargets} from './motionGLB.js'
import {compactMotionHolds} from './motionHolds.js'
import {expressionSupport,expressionTracks} from './expressionTracks.js'
import {armLayerTracks} from './armLayer.js'
import {scanSpeaker,speakingClip} from './scanDialogue.js'
import {prepareFace} from './faceMotion.js'
import {fingerTracks,prepareFingers,supportedHands} from './fingerMotion.js'
import {humanoid,unsupported} from './humanoidBones.js'

const sides=['Left','Right']
const point=bone=>bone.getWorldPosition(new Vector3())
const rotation=bone=>bone.getWorldQuaternion(new Quaternion())
const difference=(a,b)=>a.clone().sub(b)
const middle=(a,b)=>a.clone().lerp(b,.5)
const up=new Vector3(0,1,0)

// Quaternion of the anatomical axes (character left, up, forward).
function axes(across,vertical,fallback){
 const x=across.normalize(),z=x.clone().cross(vertical).normalize()
 if(!z.lengthSq())return fallback
 return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,z.clone().cross(x),z))
}

function solveRig(bones,root){
 const bind=new Map(Object.values(bones).map(b=>[b,{point:point(b),rotation:rotation(b)}]))
 const rest=name=>bind.get(bones[name]).point
 const lateral=name=>difference(rest('Left'+name),rest('Right'+name))
 const center=name=>middle(rest('Left'+name),rest('Right'+name))
 const vertical=difference(center('UpperArm'),center('UpperLeg'))
 const facing=axes(lateral('UpperLeg'),vertical)
 if(!facing)throw Error(unsupported)
 const forward=new Vector3(0,0,1).applyQuaternion(facing)
 const spans=new Map()
 for(const side of sides){
  for(const [parent,child] of [['UpperArm','LowerArm'],['LowerArm','Hand'],['UpperLeg','LowerLeg'],['LowerLeg','Foot']]){
   const span=difference(rest(side+child),rest(side+parent))
  if(!span.lengthSq()||!Number.isFinite(span.lengthSq()))throw Error(unsupported)
   spans.set(side+parent,span.normalize())
  }
 }

 // Build the exported local rotations from world-space deltas. This preserves
 // bone rolls, rotated armatures, non-standard axes and the original lengths.
 function orient(name,delta){
  const bone=bones[name]
  if(bone)bone.quaternion.copy(rotation(bone.parent)).invert().multiply(delta).multiply(bind.get(bone).rotation).normalize()
 }
 function aim(name,prior,direction){
  // Occluded joints hold their last *local* rotation, so they still move
  // naturally with their parent rather than snapping out to the bind pose.
  if(!direction)return rotation(bones[name]).multiply(bind.get(bones[name]).rotation.clone().invert())
  const from=spans.get(name).clone().applyQuaternion(prior)
  const delta=new Quaternion().setFromUnitVectors(from,direction.normalize()).multiply(prior)
  orient(name,delta)
  return delta
 }
 // A normalized Brandon walk can have its soles slightly below zero.
 // Measure the generated geometry once. Imported rigs use their own bind
 // height because their original mesh data stays packed in the source GLB.
 let ground=Infinity
 root?.traverse(node=>{
  if(!node.isSkinnedMesh)return
  const box=new Box3().setFromBufferAttribute(node.geometry.attributes.position).applyMatrix4(node.matrixWorld)
  ground=Math.min(ground,box.min.y)
 })
 function sole(side){
  const foot=side+'Foot',toes=side+'Toes'
  const offset=bones[toes]?difference(rest(toes),rest(foot)):new Vector3()
  if(ground<rest(foot).y)offset.y=ground-rest(foot).y
  return [1.4,-.6].map(factor=>new Vector3(offset.x*factor,offset.y,offset.z*factor))
 }
 const contacts=sides.map(sole)
 const floor=ground<rest('LeftFoot').y?0:Math.min(...sides.map((side,i)=>rest(side+'Foot').y+contacts[i][0].y))
 const {Hips}=bones,bindPosition=Hips.position.clone()
 return frame=>{
  // Input is hip-relative MediaPipe world landmarks, already Y up and +Z
  // towards the camera. Respect the source GLB's facing direction.
  const p=frame.map(([x,y,z])=>new Vector3(x,y,z).applyQuaternion(facing))
  const direction=(a,b)=>{
   if(frame[a][3]<.2||frame[b][3]<.2)return null
   const d=difference(p[b],p[a])
   return d.lengthSq()>1e-6?d.normalize():null
  }
  const torso=difference(middle(p[11],p[12]),middle(p[23],p[24]))
  const hips=axes(difference(p[23],p[24]),up,facing)
  const chest=axes(difference(p[11],p[12]),torso,hips)
  const inverse=facing.clone().invert()
  const pelvis=hips.clone().multiply(inverse),body=chest.clone().multiply(inverse)
  Hips.position.copy(bindPosition)
  orient('Hips',pelvis)
  orient('Spine',bones.Chest?pelvis.clone().slerp(body,.5):body)
  orient('Chest',body)
  const ears=direction(8,7)
  if(ears){
   const center=middle(p[7],p[8]),nose=difference(p[0],center)
   const vertical=frame[0][3]>=.4&&nose.length()>.04&&nose.length()<.22?
    nose.cross(ears):center.sub(middle(p[11],p[12]))
   const look=axes(ears,vertical,chest).clone().multiply(inverse)
   // Bound spurious neck flips if the tracked face turns out of view.
   const head=body.clone().rotateTowards(look,Math.PI*.55)
   orient('Neck',bones.Head?body.clone().slerp(head,.55):head)
   orient('Head',head)
  }
  let low=Infinity
  for(const [i,side] of sides.entries()){
   const arm=direction(11+i,13+i)
   let shoulder=body
   if(arm){
    // Let the clavicle rise with a raised arm. Keep hanging arms just
    // outside the hip when the estimated elbow overlaps the rib cage.
    arm.applyQuaternion(chest.clone().invert())
    const sign=i?-1:1
    if(arm.y<-.75&&Math.abs(arm.z)<.22)arm.x=sign*Math.max(sign*arm.x,.1)
    if(bones[side+'Shoulder']){
     const lift=new Quaternion().setFromAxisAngle(forward,sign*.32*Math.max(arm.y,0))
     shoulder=body.clone().multiply(lift)
    }
    arm.applyQuaternion(chest)
   }
   if(arm)orient(side+'Shoulder',shoulder)
   const upper=aim(side+'UpperArm',shoulder,arm)
   aim(side+'LowerArm',upper,direction(13+i,15+i))
   const thigh=aim(side+'UpperLeg',pelvis,direction(23+i,25+i))
   aim(side+'LowerLeg',thigh,direction(25+i,27+i))
   const toe=direction(29+i,31+i)
   if(toe&&Math.abs(toe.y)<.12)toe.setY(0).normalize()
   const foot=toe?new Quaternion().setFromUnitVectors(forward.clone().applyQuaternion(pelvis),toe).multiply(pelvis):pelvis
   orient(side+'Foot',foot)
   const ankle=point(bones[side+'Foot'])
   for(const offset of contacts[i])low=Math.min(low,ankle.y+offset.clone().applyQuaternion(foot).y)
  }
  // The take is in place. Drop the supporting sole to its bind height,
  // including during a crouch and on rigs with a scaled armature parent.
  Hips.position.copy(Hips.parent.worldToLocal(rest('Hips').clone().addScaledVector(up,floor-low)))
 }
}

// Keep one bind-pose solve for an interactive preview. Baking still uses
// motionClip so a recording gets the same cleanup as a source video.
export function liveBodyPose(root){
 root.updateMatrixWorld(true)
 return solveRig(humanoid(root),root)
}

export function motionClip(root,{frames,fps,duration}){
 if(!Array.isArray(frames)||frames.length<2||!Number.isFinite(fps)||fps<=0||
    !Number.isFinite(duration)||duration<=(frames.length-2)/fps||
    frames.some(f=>!Array.isArray(f)||f.length!==33||f.some(p=>!Array.isArray(p)||p.length<3||!p.every(Number.isFinite))))
  throw Error('Could not read the captured pose. Try a clearer full-body video.')
 root.updateMatrixWorld(true)
 const bones=humanoid(root)
 const pose=solveRig(bones,root)
 const joints=Object.entries(bones).filter(([name])=>!/(Hand|Toes)$/.test(name)).map(([,bone])=>({
  bone,rest:bone.quaternion.clone(),values:[]
 }))
 const times=[],positions=[],start=bones.Hips.position.clone()
 try{
  for(let i=0;i<frames.length;i++){
   pose(frames[i])
   times.push(Math.min(i/fps,duration))
   positions.push(...bones.Hips.position.toArray())
   for(const {bone,values} of joints){
    const q=bone.quaternion
    // Adjacent keys must stay in the same quaternion hemisphere.
    const flip=values.length&&q.dot(new Quaternion().fromArray(values,values.length-4))<0
    if(flip)values.push(-q.x,-q.y,-q.z,-q.w)
    else values.push(q.x,q.y,q.z,q.w)
   }
  }
 }finally{
  bones.Hips.position.copy(start)
  for(const {bone,rest} of joints)bone.quaternion.copy(rest)
  root.updateMatrixWorld(true)
 }
 if(times.at(-1)<duration-1e-6){
  times.push(duration)
  positions.push(...positions.slice(-3))
  for(const {values} of joints)values.push(...values.slice(-4))
 }
 return new AnimationClip('Video motion',duration,[
  new VectorKeyframeTrack(bones.Hips.name+'.position',times,positions),
  ...joints.map(({bone,values})=>new QuaternionKeyframeTrack(bone.name+'.quaternion',times,values))
 ])
}

// Solve every channel at the same times before compressing exact holds.
// Close-ups skip the body solve entirely, leaving the authored pose intact.
export function performanceClip(root,capture,{source,settings,json,onBindings,file}={}){
 const {face,hands,duration,frames,fps}=capture
 const useFace=face?.some(Boolean)
 const useHands=hands&&(hands.Left?.some(Boolean)||hands.Right?.some(Boolean))
 if(source){
  if(useHands)prepareFingers(root,source,settings)
  if(useFace)prepareFace(root,source,settings)
 }
 root.updateMatrixWorld(true)
 const speaker=capture.dialogue&&capture.accents?.length&&useFace&&scanSpeaker(root,file)
 const speech=speaker?speakingClip(speaker,capture):null
 const clip=speech?.clip??(capture.body===false?new AnimationClip('Video motion',duration,[]):motionClip(root,capture))
 const times=clip.tracks[0]?.times??Float32Array.from([...frames.map((_,i)=>i/fps),duration])
 const bound=new Set()
 // Speech already contains the scan's body and hand channels. Otherwise
 // layer the authored keys first and replace only measured finger samples.
 const base=speech?[]:armLayerTracks(root,file,json?.asset?.extras?.formaGait,capture,times)
 const pose=new Map(base.map(track=>[track.name,track]))
 if(useHands)for(const track of fingerTracks(root,capture,times,bound,pose))pose.set(track.name,track)
 if(useFace){
  const weights=expressionTracks(root,speech?.faces??face,times,json,capture.sync?bound:null)
  if(!capture.sync&&weights.length)bound.add('face')
  clip.tracks.push(...weights)
 }
 if(!clip.tracks.length&&!bound.size)
  throw Error('The tracked details do not match this rig. Use a Forma3D character or a GLB with named facial shapes or finger joints.')
 clip.tracks.push(...pose.values())
 onBindings?.(bound)
 return compactMotionHolds(clip,!!json)
}

function motionSource(bytes,file,body=true){
 const glb=readMotionGLB(bytes)
 if(file.rigSource==='brandon')return {...glb,native:true}
 if(glb.json.skins?.length||(!body&&file.generatedBy!=='local'))return {...glb,skeleton:readSkeleton(glb.json)}
 if(!file.bodySettings||file.generatedBy!=='local')throw Error(unsupported)
 return glb
}

export function checkMotionRig(bytes,file,body=true){
 const {skeleton}=motionSource(bytes,file,body)
 if(body&&skeleton)solveRig(humanoid(skeleton.root))
}

export function inspectMotionRig(bytes,file){
 const {json,skeleton}=motionSource(bytes,file,false)
 // Forma rigs generate facial controls and finger joints during binding.
 if(!skeleton||isLocalWalk(file)){
  if(skeleton)solveRig(humanoid(skeleton.root))
  return {body:true,face:true,fingers:true,lipSync:true,tongue:true,useAudio:true,handSides:sides}
 }
 const {root}=skeleton
 root.updateMatrixWorld(true)
 // Imported facial close-ups and hands can work without a full humanoid.
 let body=true
 try{solveRig(humanoid(root))}catch{body=false}
 const handSides=supportedHands(root),bound=expressionSupport(root,json)
 const lipSync=bound.has('lips')
 return {body,face:bound.has('face'),fingers:handSides.length>0,handSides,
  lipSync,tongue:lipSync&&bound.has('tongue'),useAudio:lipSync}
}

const isLocalWalk=file=>file.generatedBy==='local'&&file.walkCycle&&file.bodySettings

export async function retargetMotion(bytes,file,capture,onBindings){
 const glb=motionSource(bytes,file,capture.body)
 // Existing local walks carry the body skeleton but need newly bound
 // fingers and facial targets. Ordinary imports retain their binary assets.
 if(glb.skeleton&&!(isLocalWalk(file)&&(capture.face||capture.hands))){
  const clip=performanceClip(glb.skeleton.root,capture,{json:glb.json,onBindings,file})
  return animateRiggedGLB(glb,clip,file.videoMotion===true)
 }
 const manager=new LoadingManager().setURLModifier(()=>{throw Error('Choose a self-contained local Forma3D body.')})
 const {geometry,images}=file.bodySettings?.detail==='portrait'?separateSkinMaps(bytes):{geometry:bytes}
 const {scene}=await new GLTFLoader(manager).parseAsync(geometry,'')
 if(glb.native)(await import('./brandonWalkRig.js')).normalizeBrandonWalk(scene)
 const root=glb.native||glb.skeleton?scene:rigBody(scene,file.bodySettings).root
 const clip=performanceClip(root,capture,{source:glb.native?'brandon':'local',settings:file.bodySettings,onBindings,file})
 const data=await new GLTFExporter().parseAsync(root,{binary:true,animations:[clip]})
 return addSkinMaps(capture.face?.some(Boolean)?compactFaceTargets(data):data,images)
}
