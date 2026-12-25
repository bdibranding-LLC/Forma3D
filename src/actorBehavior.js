import {Euler,MathUtils,Quaternion,Vector3} from 'three'
import {point,rotation,solveLimb} from './choreographyRig.js'
import {lidArc} from './scanPerformance.js'

const {clamp,smoothstep}=MathUtils
const sides=['Left','Right']
const TAU=2*Math.PI
const cachedChannels=new WeakMap()

// Name matching also covers common Blender suffixes such as eyeBlink_L.
function faceChannels(mesh){
 if(!cachedChannels.has(mesh)){
  const channels=[]
  for(const [label,index] of Object.entries(mesh.morphTargetDictionary??{})){
   const name=label.toLowerCase().replace(/[^a-z]/g,'')
   let key
   if(/(?:eye)?blink(?:left|right|r|l)?$/.test(name))key='blink'
   else if(/browinnerup$|browup$/.test(name))key='brow'
   else if(/eyewide(?:left|right|l|r)?$/.test(name))key='wide'
   else{
    const match=name.match(/eyelook(up|down|left|right|in|out)(left|right|l|r)?$/)
    if(!match)continue
    key=match[1]
    if(key==='in'||key==='out')key=(key==='in')===match[2]?.startsWith('l')?'right':'left'
   }
   const arc=key==='blink'?mesh.morphTargetDictionary[label.replace('eyeBlink','lidArc')]:undefined
   channels.push({key,index,arc:arc!==index?arc:undefined})
  }
  cachedChannels.set(mesh,channels)
 }
 return cachedChannels.get(mesh)
}
function turn(bone,x,y,z,save){
 if(!bone?.isBone)return
 save(bone)
 bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(x,y,z,'YXZ')))
}
export function behaviorSupported(rig){
 return {blink:rig.faces.some(mesh=>faceChannels(mesh).some(c=>c.key==='blink')),
  eyes:!!rig.find('LeftEye')||rig.faces.some(mesh=>faceChannels(mesh).some(c=>['left','right','up','down'].includes(c.key))),
  body:!!rig.find('Spine')||!!rig.find('Chest'),head:!!rig.find('Head')}
}

// Generate absolute-time motion so pause, reverse seeks, slow renders and
// a baked handoff reproduce the same blink and reaction on the same frame.
export function applyBehavior(entry,rig,b,seconds,target,save){
 if(seconds<b.start||seconds>b.end)return false
 const time=seconds-b.start,phase=time*b.tempo
 const weight=smoothstep(Math.min(time,b.end-seconds),0,Math.min(.25,(b.end-b.start)/2))
 const inhale=Math.sin(TAU*phase/4.1-.5)*weight*b.breath
 const sway=Math.sin(TAU*phase/5.6)*weight*b.shift
 const hips=rig.find('Hips'),chest=rig.find('Chest')??rig.find('Spine'),head=rig.find('Head')
 if(sway&&hips?.isBone){
  const feet=sides.map(side=>rig.find(side+'Foot')).map(f=>f&&point(f))
  save(hips)
  // Shift along the actor's side axis, even on a rotated armature.
  const position=point(hips).add(new Vector3(.036*sway,0,0).applyQuaternion(rotation(entry.root)))
  hips.position.copy(hips.parent.worldToLocal(position))
  const pole=new Vector3(0,0,1).applyQuaternion(rotation(entry.root))
  sides.forEach((side,i)=>{
   if(feet[i])solveLimb(rig.find(side+'UpperLeg'),rig.find(side+'LowerLeg'),rig.find(side+'Foot'),feet[i],pole,save)
  })
 }
 turn(chest,-.027*inhale,0,.029*sway,save)
 turn(rig.find('Neck'),.012*inhale,0,-.018*sway,save)
 let pitch=0,yaw=0,wide=0
 const elapsed=time-b.delay
 if(target&&head&&elapsed>0){
  const direction=target.clone().sub(point(head)).applyQuaternion(rotation(head).invert())
  const amount=b.gaze*weight*smoothstep(elapsed,0,.22)
  yaw=clamp(Math.atan2(direction.x,direction.z),-1.3,1.3)*amount
  pitch=clamp(-Math.atan2(direction.y,Math.hypot(direction.x,direction.z)),-.63,.72)*amount
  const follow=.78*smoothstep(elapsed,0,.44)
  turn(head,pitch*follow,yaw*follow,0,save)
  yaw=clamp(yaw*(1-follow),-.38,.38)
  pitch=clamp(pitch*(1-follow),-.32,.32)
  for(const side of sides)turn(rig.find(side+'Eye'),pitch,yaw,0,save)
 }
 const u=clamp(elapsed*b.tempo/1.1,0,1)
 const pulse=Math.sin(Math.PI*u)**2*weight
 if(b.reaction==='nod')turn(head,.23*pulse*Math.sin(3*Math.PI*u-.6),0,0,save)
 if(b.reaction==='shake')turn(head,0,.29*pulse*Math.sin(4*Math.PI*u),0,save)
 if(b.reaction==='surprise'){
  wide=pulse
  turn(head,-.16*wide,0,0,save)
  turn(chest,-.07*wide,0,0,save)
 }
 const cycle=phase%6.7
 const blink=Math.max(0,1-Math.min(Math.abs(cycle-.85),Math.abs(cycle-4.34))/.11)
 const parameters={blink:smoothstep(blink,0,1)*b.blink*weight,brow:.85*wide,wide:.7*wide,
  left:yaw/.38,right:-yaw/.38,up:-pitch/.32,down:pitch/.32}
 for(const mesh of rig.faces){
  for(const {key,index,arc} of faceChannels(mesh)){
   const value=parameters[key]
   if(value>0&&value>mesh.morphTargetInfluences[index]){
    save(mesh)
    mesh.morphTargetInfluences[index]=value
    if(arc!=null)mesh.morphTargetInfluences[arc]=lidArc(value)
   }
  }
 }
 return true
}
