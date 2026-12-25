import {Euler,Quaternion,Vector3} from 'three'
import {ramp,sides} from './scanAnatomy.js'
import {digits,phalanges} from './slateDigits.js'
import {armPresets,manualParts,samplePose} from './slatePoses.js'

const {sin,cos,PI}=Math
const deg=PI/180
const rotate=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x*deg,y*deg,z*deg,'ZXY'))
const pulse=(t,a,b,c,d)=>ramp(t,a,b)*ramp(t,d,c)
const fingers=['thumb','index','middle','ring','pinky']

// Lead with the elbow, then present the palm. Relax the little finger
// last. No random state, so seeking, playback and recording agree.
function performance(hand,side,body,state){
 const {t,phase,step,moving,run,crouch,air,look,greet,answer,speech}=state
 const sign=side==='Left'?1:-1,choice=hand?.gesture??'auto'
 if(choice==='custom'){
  const pose=samplePose(hand,t*60)
  if(!hand.part)return pose
  const automatic=performance(null,side,body,state)
  for(const key of manualParts[hand.part])automatic[key]=pose[key]??0
  return automatic
 }
 if(choice!=='auto'&&choice!=='wave')return armPresets[choice]
 // A partial override writes into the automatic pose, even when still.
 const p={...armPresets.rest}
 const fixed=body==='still'&&choice==='auto'
 if(body==='walk'){
  const swing=sign*cos(step-.38)*moving
  p.reach=-5+(17+12*run)*swing-4*crouch
  p.lift+=2+11*crouch+16*air+1.4*cos(step*2-.42)
  p.bend+=5*sign*cos(step-.94)*moving+41*run+22*crouch+21*air
  p.turn+=4*swing
  p.wrist+=2.4*sign*sin(step-.8)
  for(const key of fingers)p[key]+=15*run+2*swing
 }else if(!fixed){
  p.reach+=1.6*sign*look-.9*sin(2*phase+.4*sign)
  p.bend+=2.3*greet+1.6*answer+1.2*sin(phase*3+.5*sign)
  p.turn+=3.5*sin(phase*2+.48*sign)
  p.lift+=.92*sin(phase*2+sign)
  for(const [i,key] of fingers.entries())p[key]+=2.6*sin(phase*3-i*.45+sign)-3*answer
 }
 // Voice-driven accents take the place of the silent greeting. A
 // selected gesture, keyed arm or keyed finger track keeps precedence.
 if(speech&&choice==='auto'){
  const weight=speech[side]??0
  for(const key of Object.keys(p))p[key]+=(armPresets.palm[key]-p[key])*weight
  return p
 }
 if(fixed)return p
 // Offset Juniper's reply so the two actors do not mirror each other.
 const reply=choice==='auto'&&state.reply
 const lead=reply?1:-1
 const wave=choice==='wave'||(body==='idle'&&sign===lead)
 const palm=choice==='auto'&&body==='idle'&&sign!==lead
 if(!wave&&!palm)return p
 const now=reply?t+(wave?-3.1:4.56):t
 const cue=wave?[1.36,2.3,3.51,4.56]:[5.14,6.01,6.63,7.78]
 const target=wave?armPresets.wave:armPresets.palm
 for(const key of Object.keys(p)){
  const i=fingers.indexOf(key)
  const delay=i>=0?.12+.035*i:key==='turn'||key==='wrist'?.11:key==='bend'?.046:0
  const mix=pulse(now-delay,...cue)
  p[key]+=(target[key]-p[key])*mix
 }
 if(wave){
  const weight=pulse(now,2.06,2.42,3.48,3.98)
  const cycle=(now-2.46)*PI*2.56
  p.swivel+=weight*(6.7*sin(cycle)+2.3)
  p.wrist+=weight*4.9*cos(cycle)
  p.tilt=weight*(13*sin(cycle-.56)+3)
  for(const [i,key] of fingers.entries())p[key]+=weight*3.8*(1+sin(cycle-.39*i))
 }else{
  const weight=pulse(now,5.6,6.09,6.72,7.4)
  p.bend+=weight*6.4*sin((now-5.86)*5)
  p.turn+=weight*9*sin((now-6.02)*4.3)
 }
 return p
}

// The thumb rotates out of the plane of the other digits. Aim each
// segment along the opposition arc and roll the nail away from the palm.
// Normalizing directions preserves all three bone lengths.
const opposed=[[-11,31,23],[-42,62,41],[-62,81,22],[-62,89,-6]]
const wide=[[-11,31,23],[-26,52,65],[-32,73,89],[-35,94,109]]
function oppose(set,key,sign,c,spread){
 const ray=phalanges.Thumb
 const target=ray.map((p,i)=>new Vector3(...p.map((x,k)=>{
  const value=x+(opposed[i][k]-x)*c+(wide[i][k]-x)*spread*(1-c)
  return value*(k===0?sign:k===1?-1:1)
 })))
 let previous=new Quaternion()
 for(let j=1;j<=3;j++){
  const from=new Vector3(...ray[j]).sub(new Vector3(...ray[j-1])).multiply(new Vector3(sign,-1,1)).normalize()
  const to=target[j].clone().sub(target[j-1]).normalize()
  const turn=new Quaternion().setFromAxisAngle(to,deg*sign*(j*17*c+5*spread))
  const pose=turn.multiply(new Quaternion().setFromUnitVectors(from,to))
  set(key+j,previous.invert().multiply(pose))
  previous=pose
 }
}

function poseDigits(set,hand,sign,p){
 const splay=p.spread/100
 for(const [i,digit] of digits.entries()){
  const key=hand+digit,c=p[fingers[i]]/100
  if(!i){
   oppose(set,key,sign,c,splay)
  }else{
   const fan=[0,-10.7,-2.4,5.2,15.1][i]*splay
   const base=[0,76,79,81,83][i],tip=[0,54,56,58,61][i]
   const grip=ramp(c,.36,.94)
   const inward=[0,-6,-2,4.5,13.8][i]*grip
   const main=rotate(fan,sign*inward).multiply(rotate(0,0,-sign*(base*c+5.1*grip)))
   set(key+1,main)
   const close=rotate(0,sign*[0,-6,-1.9,3.6,10.3][i]*grip)
   set(key+2,close.multiply(rotate(0,0,-sign*(97*c+5.4*grip))))
   set(key+3,rotate(0,0,-sign*(tip*c+9*grip)))
  }
 }
}

// Express both limb directions in the measured rest frame. Splitting
// palm rotation between forearm and wrist keeps the knitted cuff round.
export function armMotion(bind,settings,reply=false){
 const down=new Vector3(0,-1,0)
 const inverse=(a,b)=>new Quaternion().setFromUnitVectors(bind[b].clone().sub(bind[a]).normalize(),down)
 const limbs=sides.map(side=>{
  const upper=side+'UpperArm',lower=side+'LowerArm',hand=side+'Hand'
  return {upper,lower,hand,a:inverse(upper,lower),b:inverse(lower,hand)}
 })
 return (i,set,state)=>{
  const side=sides[i],sign=i?1:-1
  const {upper,lower,hand,a,b}=limbs[i]
  const p=performance(settings.hands?.[side],side,settings.body,{...state,reply})
  const shoulder=rotate(-p.reach,sign*p.swivel,sign*p.lift)
  const elbow=shoulder.clone().multiply(rotate(-p.bend))
  const arm=shoulder.multiply(a)
  const fore=elbow.clone().multiply(rotate(0,sign*p.turn*.51)).multiply(b)
  const palm=elbow.multiply(rotate(0,sign*p.turn)).multiply(rotate(p.tilt,0,-sign*p.wrist))
  set(upper,arm)
  set(lower,arm.clone().invert().multiply(fore))
  set(hand,fore.clone().invert().multiply(palm))
  poseDigits(set,hand,sign,p)
 }
}
