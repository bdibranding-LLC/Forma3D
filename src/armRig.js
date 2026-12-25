import {Matrix4,Quaternion,Vector3} from 'three'
import {handRig} from './fingerMotion.js'
import {humanoid} from './humanoidBones.js'
import {armMotion} from './slateArmMotion.js'
import {digits,phalanges} from './slateDigits.js'
import {sides} from './scanAnatomy.js'
import {performanceSeconds} from './scanPerformance.js'

const position=b=>b.getWorldPosition(new Vector3())
const rotation=b=>b.getWorldQuaternion(new Quaternion()).normalize()
const axes=(x,y,z)=>new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x,y,z)).normalize()
const tau=2*Math.PI
export const armStrides=7

// Capture once in bind pose. The shoulder line defines the actor's left,
// while each wrist has its own flexion plane. This also works with rolled
// local axes, a rotated skeleton root and intermediate twist bones.
export function fitArms(root){
 root.updateWorldMatrix(true,true)
 const bones=humanoid(root)
 const points=Object.fromEntries(Object.entries(bones).map(([k,b])=>[k,position(b)]))
 const x=points.LeftUpperArm.clone().sub(points.RightUpperArm).normalize()
 const up=points.LeftUpperArm.clone().lerp(points.RightUpperArm,.5).sub(points.Hips)
 const z=x.clone().cross(up).normalize()
 if(z.lengthSq()<.5)throw Error('Check shoulder and hip positions on the humanoid rig.')
 const body=axes(x,z.clone().cross(x),z),inverse=body.clone().invert()
 for(const p of Object.values(points))p.applyQuaternion(inverse)
 const joints=new Map(),posture=new Map()
 function add(key,bone,from,to,group=joints){
  // Convert canonical relative motion to this joint's local bind axes.
  const pre=rotation(bone.parent).invert().multiply(from)
  const post=to.clone().invert().multiply(rotation(bone))
  group.set(key,{bone,pre,post})
 }
 for(const side of sides){
  const hand=handRig(root,side),sign=side==='Left'?1:-1
  if(!hand||hand.wrist!==bones[side+'Hand']||hand.chains.some(c=>c.length<2))
   throw Error('Check both wrists and finger chains. For a static body, choose Auto-rig body → Build new hands.')
  const {forward,inward,across}=hand.basis
  const palm=axes(inward.clone().multiplyScalar(-sign),forward.clone().negate(),across)
  for(const part of ['UpperArm','LowerArm']){
   const key=side+part
   add(key,bones[key],body,body)
  }
  add(side+'Hand',hand.wrist,body,palm)
  for(const [i,chain] of hand.chains.entries()){
   const ray=phalanges[digits[i]]
   let previous=palm
   for(const [j,{bone,dir}] of chain.entries()){
    if(j>=3)break
    // Remove pre-existing bend and fan from the rest shape before
    // applying a curl. Keep the artist's bone lengths and twist.
    const rest=new Vector3(...ray[j+1]).sub(new Vector3(...ray[j]))
     .multiply(new Vector3(sign,-1,1)).normalize().applyQuaternion(palm)
    const frame=new Quaternion().setFromUnitVectors(rest,dir).multiply(palm)
    add(side+'Hand'+digits[i]+(j+1),bone,previous,frame)
    previous=frame
   }
  }
 }
 for(const key of ['Spine','Chest','Neck','Head','LeftShoulder','RightShoulder']){
  if(bones[key])add(key,bones[key],body,body,posture)
 }
 return {points,bones,joints,posture}
}

export function armSolver(fit,settings){
 const native=settings.body==='native'
 const move=armMotion(fit.points,native?{...settings,body:'walk'}:settings)
 return (seconds,apply,drive)=>{
  const t=seconds%performanceSeconds,phase=t*tau/performanceSeconds
  const state={t,phase,step:native?6*phase-1.46:armStrides*phase+Math.PI,moving:1,run:0,crouch:0,air:0,
   look:Math.sin(phase),greet:0,answer:0,...drive}
  function set(key,q){
   const entry=fit.joints.get(key)
   if(!entry)return
   const {bone,pre,post}=entry
   apply(bone,pre.clone().multiply(q).multiply(post).normalize(),key)
  }
  for(let i=0;i<sides.length;i++)move(i,set,state)
 }
}

// Associate the fitted axes with the loaded bones, independent of scene
// wrappers. Nothing is written to the project or the source skeleton.
const rigs=new WeakMap()
export function rememberArms(root){
 const fit=fitArms(root)
 for(const {bone} of fit.joints.values())rigs.set(bone,fit)
 return fit
}

const byRoot=new WeakMap()
export function playbackArms(root){
 let fit=byRoot.get(root)
 if(!fit||!root.getObjectById(fit.bones.LeftHand.id)){
  fit=null
  root.traverse(node=>{if(!fit&&node.isBone)fit=rigs.get(node)})
  if(fit)byRoot.set(root,fit)
 }
 return fit
}
