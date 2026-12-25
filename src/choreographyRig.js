import {Euler,MathUtils,Quaternion,Vector3} from 'three'

export const point=node=>node.getWorldPosition(new Vector3())
export const rotation=node=>node.getWorldQuaternion(new Quaternion())
export const angles=degrees=>new Quaternion().setFromEuler(new Euler(...degrees.map(MathUtils.degToRad)))
const normalize=name=>name.toLowerCase().replace(/^.*[:|]/,'').replace(/[^a-z0-9]/g,'').replace(/^(mixamorig\d*|def)/,'')
const aliases=new Map([['pelvis','hips'],['spine02','chest'],['spine2','chest']])
for(const side of ['left','right']){
 for(const group of [
  ['shoulder','clavicle'],['upperarm','arm'],['lowerarm','forearm'],
  ['hand','wrist'],['upperleg','upleg','thigh'],['lowerleg','leg','shin','calf'],
  ['foot','ankle'],['toes','toe','toebase','ball'],['eye','eyeball']
 ]){
  for(const part of group){
   aliases.set(side+part,side+group[0])
   aliases.set(part+side[0],side+group[0])
  }
 }
}
function canonical(name){
 const key=normalize(name)
 return aliases.get(key)??key
}

export function readRig(root){
 const names=new Map(),joints=new Map(),animations=[],faces=[]
 root.traverse(node=>{
  if(node.animations?.length)animations.push(...node.animations)
  if(node.morphTargetInfluences?.length)faces.push(node)
  if(!node.name)return
  if(node.isBone||!names.has(node.name))names.set(node.name,node)
  if(node.isBone)joints.set(canonical(node.name),node)
 })
 return {faces,animations,find:name=>names.get(name)??joints.get(canonical(name))}
}

// Grip offsets are metres in hand axes. Armature transforms can include
// a centimetre conversion that should not scale a user-entered offset.
export function heldPlacement(hand,action){
 const orientation=rotation(hand)
 const position=new Vector3().fromArray(action.offset).applyQuaternion(orientation).add(point(hand))
 return {position,quaternion:orientation.multiply(angles(action.rotation))}
}
export function captureGrip(hand,item){
 const inverse=rotation(hand).invert()
 const offset=new Vector3().fromArray(item.position).sub(point(hand)).applyQuaternion(inverse)
 const euler=new Euler().setFromQuaternion(inverse.multiply(angles(item.rotation)))
 return {offset:offset.toArray(),rotation:euler.toArray().slice(0,3).map(MathUtils.radToDeg)}
}

// Use the current pose as the bend reference. Clamp the goal to the limb's
// reach, keeping bone lengths and end orientation intact at extreme targets.
export function solveLimb(upper,lower,end,goal,pole,save=()=>{},usePole=false){
 if(!upper||!lower||!end||!upper.getObjectById(lower.id)||!lower.getObjectById(end.id))return false
 const origin=point(upper),elbow=point(lower),tip=point(end),orientation=rotation(end)
 const a=origin.distanceTo(elbow),b=elbow.distanceTo(tip),axis=goal.clone().sub(origin)
 if(Math.min(a,b,axis.length())<1e-7)return false
 const d=MathUtils.clamp(axis.length(),Math.abs(a-b)+1e-8,a+b-1e-8)
 axis.normalize()
 const mid=(a*a-b*b+d*d)/(2*d)
 const bend=usePole?pole.clone():elbow.sub(origin)
 bend.addScaledVector(axis,-bend.dot(axis))
 if(bend.lengthSq()<1e-8)bend.copy(pole).addScaledVector(axis,-pole.dot(axis))
 if(bend.lengthSq()<1e-8)bend.set(1,0,0).addScaledVector(axis,-axis.x)
 if(bend.lengthSq()<1e-8)bend.set(0,0,1)
 const joint=origin.clone().addScaledVector(axis,mid).addScaledVector(bend.normalize(),Math.sqrt(Math.max(0,a*a-mid*mid)))
 function aim(node,child,target){
  save(node)
  const pivot=point(node)
  const delta=new Quaternion().setFromUnitVectors(point(child).sub(pivot).normalize(),target.sub(pivot).normalize())
  node.quaternion.copy(rotation(node.parent).invert().multiply(delta).multiply(rotation(node))).normalize()
 }
 aim(upper,lower,joint)
 aim(lower,end,origin.addScaledVector(axis,d))
 save(end)
 end.quaternion.copy(rotation(end.parent).invert().multiply(orientation)).normalize()
 return true
}

function channel(name,property){
 if(property==='morphTargetInfluences'||/jaw|facial|brow|eye|lip|tongue|cheek/i.test(name))return 'face'
 return /finger|thumb|index|middle|ring|pinky|little|hand|wrist/i.test(name)?'hands':'body'
}

// Build one set of interpolants for each rig and take. Face shape ordering
// can differ even across two solves of the same character, so match by name.
export function bindTake(clip,rig){
 const bindings=[]
 for(const track of clip.tracks){
  const dot=track.name.lastIndexOf('.'),name=track.name.slice(0,dot),property=track.name.slice(dot+1)
  const layer=channel(name,property),sample=track.createInterpolant(),node=rig.find(name)
  if(property==='morphTargetInfluences'){
   const labels=track.targets
   const targets=node?.morphTargetInfluences?[node]:rig.faces
   for(const mesh of targets){
    const weights=mesh.morphTargetInfluences
    const indices=labels?.length?labels.map(label=>mesh.morphTargetDictionary?.[label]):
     weights.length===track.getValueSize()?weights.map((_,i)=>i):[]
    if(!indices.some(Number.isInteger))continue
    bindings.push({node:mesh,layer,apply(time,weight){
     const values=sample.evaluate(time)
     indices.forEach((index,i)=>{
      if(Number.isInteger(index)&&i<values.length)weights[index]+=(values[i]-weights[index])*weight
     })
    }})
   }
  }else if(node&&property==='quaternion'){
   const value=new Quaternion()
   bindings.push({node,layer,apply:(time,weight)=>node.quaternion.slerp(value.fromArray(sample.evaluate(time)),weight)})
  }else if(node&&['position','scale'].includes(property)){
   const value=new Vector3()
   bindings.push({node,layer,apply:(time,weight)=>node[property].lerp(value.fromArray(sample.evaluate(time)),weight)})
  }
 }
 return (time,weight,layer,save)=>{
  let applied=false
  for(const binding of bindings){
   if(layer!=='all'&&layer!==binding.layer)continue
   save(binding.node)
   binding.apply(time,weight)
   applied=true
  }
  return applied
 }
}
