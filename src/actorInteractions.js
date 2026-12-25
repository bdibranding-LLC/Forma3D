import {MathUtils,Quaternion,Vector3} from 'three'
import {heldPlacement,point,rotation,solveLimb} from './choreographyRig.js'

const up=new Vector3(0,1,0)
const sides=['Left','Right']
const down=new Vector3(0,-1,0)
function arm(rig,side){
 const upper=rig.find(side+'UpperArm'),lower=rig.find(side+'LowerArm'),hand=rig.find(side+'Hand')
 if(!upper?.isBone||!lower?.isBone||!hand?.isBone)return
 const start=point(upper),joint=point(lower),end=point(hand)
 return {upper,lower,hand,start,end,length:start.distanceTo(joint)+joint.distanceTo(end)}
}
function reach(chain,goal,weight,save){
 const {upper,lower,hand,end}=chain
 return solveLimb(upper,lower,hand,end.clone().lerp(goal,weight),down,save)
}
function horizontal(a,b){
 const axis=b.clone().sub(a).setY(0)
 return axis.lengthSq()>1e-8?axis.normalize():new Vector3(0,0,1)
}
function envelope(pair,t){
 return pair.blend?MathUtils.smoothstep(Math.min(t-pair.start,pair.end-t),0,Math.min(pair.blend,(pair.end-pair.start)/2)):1
}

// Stage both performers as a single timed role pair. Their original
// placements remain untouched and the approach is eased at either end.
export function alignPair(a,b,rigA,rigB,pair,time,save){
 if(!pair.align)return
 const first=arm(rigA,pair.side),second=arm(rigB,pair.otherSide)
 if(!first||!second)return
 const p=point(a.root),q=point(b.root),axis=horizontal(p,q),center=p.clone().lerp(q,.5)
 const spacing=(pair.mode==='handshake'?.67:.255)*(first.length+second.length)
 const amount=envelope(pair,time)
 for(const [entry,sign,pos] of [[a,-1,p],[b,1,q]]){
  const {root}=entry
  save(root)
  const target=center.clone().addScaledVector(axis,sign*spacing/2).setY(pos.y)
  const face=new Quaternion().setFromAxisAngle(up,Math.atan2(-sign*axis.x,-sign*axis.z))
  root.position.lerp(root.parent?root.parent.worldToLocal(target):target,amount)
  root.quaternion.slerp(root.parent?rotation(root.parent).invert().multiply(face):face,amount)
 }
}

export function performPair(a,b,rigA,rigB,pair,time,save){
 const amount=envelope(pair,time),axis=horizontal(point(a.root),point(b.root))
 if(pair.mode==='handshake'){
  const first=arm(rigA,pair.side),second=arm(rigB,pair.otherSide)
  if(!first||!second)return false
  const target=first.start.clone().lerp(second.start,first.length/(first.length+second.length))
  target.y+=Math.min(first.length,second.length)*(-.35+.055*Math.sin((time-pair.start)*13))
  const ok=reach(first,target,amount,save)&&reach(second,target,amount,save)
  if(!ok)return false
  // Both wrists turn inward around a shared vertical palm plane.
  for(const [chain,sign] of [[first,1],[second,-1]]){
   const facing=new Quaternion().setFromAxisAngle(up,Math.atan2(axis.x*sign,axis.z*sign))
   chain.hand.quaternion.slerp(rotation(chain.hand.parent).invert().multiply(facing),amount)
  }
  return true
 }
 for(const [self,other,sign] of [[rigA,rigB,1],[rigB,rigA,-1]]){
  for(const side of sides){
   const chain=arm(self,side),shoulder=other.find((side==='Right'?'Left':'Right')+'UpperArm')
   if(!chain||!shoulder)return false
   const target=point(shoulder).addScaledVector(axis,.15*sign*chain.length)
   target.y-=chain.length*(side==='Right'?.04:.32)
   if(!reach(chain,target,amount,save))return false
  }
 }
 return true
}

// One contact frame drives both wrists and the prop. Interpolate through a
// shared grip, never switching parents at an arbitrary rendered frame.
export function transferGrip(firstRig,nextRig,action,seconds,save){
 const t=action.transfer
 const first=arm(firstRig,action.side),second=arm(nextRig,t.side)
 if(!first||!second)return
 const a=heldPlacement(first.hand,action),b=heldPlacement(second.hand,t)
 const middle=action.start+(action.end-action.start)*t.at
 const width=Math.min(t.blend,middle-action.start,action.end-middle)
 if(t.mode==='pass'&&seconds<=middle-width)return a
 if(t.mode==='pass'&&seconds>=middle+width)return b
 const mix=t.mode==='carry'?.5:MathUtils.smoothstep(seconds,middle-width,middle+width)
 const strength=t.mode==='carry'?1:Math.sin(mix*Math.PI)
 const center=first.start.clone().lerp(second.start,.5)
 center.y-=Math.min(first.length,second.length)*.36
 const separation=horizontal(first.start,second.start).multiplyScalar(t.span/2)
 const position=a.position.clone().lerp(b.position,mix).lerp(center,strength)
 const quaternion=a.quaternion.clone().slerp(b.quaternion,mix)
 const goal=(chain,grip,sign)=>position.clone().addScaledVector(separation,sign*strength)
  .sub(new Vector3().fromArray(grip.offset).applyQuaternion(rotation(chain.hand)))
 // The giver maintains contact until the midpoint, then the receiver
 // maintains it through release. The free arm returns to its base pose.
 reach(first,goal(first,action,-1),mix<.5?1:strength,save)
 reach(second,goal(second,t,1),mix>.5?1:strength,save)
 return {position,quaternion}
}
