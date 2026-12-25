import {Euler,Quaternion,Vector3} from 'three'
import {acting} from './scanActing.js'
import {armMotion} from './slateArmMotion.js'
import {anatomy,joints,jointsFor,parentOf,ramp,sides,scanFootprint} from './scanAnatomy.js'
import {performanceSeconds,strideCycles,strideLength} from './scanPerformance.js'

const {min,max,sin,cos,sqrt,PI}=Math,rad=PI/180,tau=2*PI
const vec=(...xyz)=>new Vector3(...xyz)
const direction=(a,b)=>b.clone().sub(a).normalize()
const rotate=(x=0,y=0,z=0)=>new Quaternion().setFromEuler(new Euler(x*rad,y*rad,z*rad,'YXZ'))
const align=(a,b,c,d)=>new Quaternion().setFromUnitVectors(direction(a,b),direction(c,d))
const ease=x=>x*x*x*(x*(6*x-15)+10)
const window=(t,a,b,c,d)=>ramp(t,a,b)*ramp(t,d,c)

// The knee or elbow lies on the circle where the two segment spheres
// intersect. A pole in world space gives a stable bend near extension.
function hinge(a,b,upper,lower,pole){
 const d=a.distanceTo(b)
 const axis=direction(a,b)
 const projected=(upper*upper-lower*lower+d*d)/(2*d)
 const radius=sqrt(max(0,upper*upper-projected*projected))
 const bend=pole.clone().addScaledVector(axis,-axis.dot(pole)).normalize()
 return a.clone().addScaledVector(axis,projected).addScaledVector(bend,radius)
}

function footGoal(name,bind,side,i,t,walking,drive){
 const first=name==='Juniper',s=i?1:-1,ankle=bind[side+'Foot']
 const heel=first?(i?-375.84:-105.3):(i?-184.43:-169.56)
 const toe=first?(i?-128.67:134.45):(i?110.28:134.17)
 if(!walking){
  const tap=first?(i?window(t,3.49,4.35,4.7,5.64):0):(i?0:window(t,3.32,4.18,4.69,5.69))
  const tilt=rotate(tap*(first?14:10))
  const pivot=bind[side+'Toes'].clone()
  pivot.y=0
  pivot.z=toe
  return {position:ankle.clone().sub(pivot).applyQuaternion(tilt).add(pivot),tilt,curl:0}
 }
 const {speed=1,run=0,crouch=0,air=0}=drive??{}
 const u=((drive?.phase??t*strideCycles/performanceSeconds)+i*.5)%1
 const stance=drive ? .51-.22*run : .6
 const swing=max(0,(u-stance)/(1-stance))
 // Delay the vertical crest slightly so the swinging knee extends
 // gradually as the foot overtakes its stance partner.
 const flight=sin(PI*(swing-.2*swing*(1-swing)))**2
 const toeOff=drive?window(u,stance-.143,stance+.063,stance+.10,stance+.73*(1-stance)):
  window(u,.433,.656,.671,.899)
 const strike=1-ramp(u,0,.131)+ramp(u,drive ? .754 : .81,.99)
 const swingWeight=speed*(1-air)
 const pitch=((first?22:24)+12*run)*toeOff-(10-6*run)*strike
 const angle=pitch*swingWeight+air*(12+6*s)
 const yaw=first?s*2:-s*8
 const tilt=rotate(angle,yaw)
 // In stance, the shoe moves back at exactly the speed of the scene
 // path. Roll around the planted end of the sole. Swing uses a quintic
 // return so both velocity and acceleration agree at the loop boundary.
 const origin=vec(...scanFootprint(name,side,crouch))
 origin.x+=s*flight*15*swingWeight
 // Live and recorded control use a distance clock. Match the controller
 // stride through acceleration, stopping, running, and airborne poses.
 const distance=drive?1280+1120*run:strideLength(name)
 // A faster stride needs an earlier return. The short contact and
 // rounded swing keep the running heel within reach of the hip.
 const travel=drive?swing*swing*(3-2*swing)+(run-.5)*(swing*(1-swing))**2*(1-2*swing)
  -.03+.01*run:ease(swing)
 origin.z+=distance*swingWeight*(stance*.5-u+travel)+air*(s*85-45)
 // In flight the foot passes through level. Smoothly switch the
 // active pivot instead of snapping the ankle from toe to heel there.
 const lift=(toe-heel)*sin(angle*rad)
 const arc=Math.hypot(lift,flight*32*swingWeight)
 const pivot=arc ? .5+.5*lift/arc : 0
 const lever=vec(0,-ankle.y,heel+(toe-heel)*pivot-ankle.z)
 const roll=lever.clone().sub(lever.clone().applyQuaternion(rotate(angle)))
 roll.y+=.5*(arc-lift*(2*pivot-1))
 const offset=roll.applyQuaternion(rotate(0,yaw))
 origin.add(offset)
 origin.y+=flight*(drive?42+99*run:45)*swingWeight+air*(43+s*22)
 return {position:origin,tilt,curl:-6*flight*swingWeight}
}

// The trailing hip and lifted heel in Juniper's capture make the leg
// chains differ by 47 mm in extension. Balance them once for walking
// so the stance knee can straighten equally on both sides. These local
// lengths stay constant throughout the clip, including the swing.
const balanceLegs=(name,settings)=>name==='Juniper'&&settings.body==='walk'
export function motionSolver(name,settings,clasped=false){
 const first=name==='Juniper',walking=settings.body==='walk',still=settings.body==='still'
 const bind=Object.fromEntries(Object.entries(anatomy(name,clasped)).map(([k,v])=>[k,vec(...v)]))
 const moveArms=clasped?null:armMotion(bind,settings,first)
 const lengths=sides.map(side=>{
  const chain=keys=>keys.slice(1).map((key,i)=>bind[side+key].distanceTo(bind[side+keys[i]]))
  const leg=balanceLegs(name,settings)?[371,410]:chain(['UpperLeg','LowerLeg','Foot'])
  return {leg,arm:chain(['UpperArm','LowerArm','Hand'])}
 })
 return (seconds,drive,speech)=>{
  const t=seconds%performanceSeconds,phase=t*tau/performanceSeconds
  const {speed=1,run=0,crouch=0,air=0}=drive??{}
  const step=drive?drive.phase*tau:strideCycles*phase,moving=speed*(1-air)
  const {breath,interest,glance,look,nod,greet,answer,weights,lids,oral}=acting(name,settings,t)
  const pose={}
  function set(key,q=rotate(),absolute=false,scale=vec(1,1,1),length){
   const p=parentOf[key],parent=pose[p]
   const translation=p?bind[key].clone().sub(bind[p]):hips.clone()
   if(length)translation.setLength(length)
   const position=p?translation.clone().applyQuaternion(parent.world).add(parent.position):translation.clone()
   const rotation=p&&absolute?parent.world.clone().invert().multiply(q):q
   const world=p?parent.world.clone().multiply(rotation):rotation.clone()
   pose[key]={translation,position,rotation,world,scale}
  }
  const hips=bind.Hips.clone()
  const sign=first?1:-1
  const shift=first?.83*window(t,.28,1.64,2.08,3.39)-window(t,3.14,4.29,4.86,6.23)+.39*window(t,5.95,6.9,7.06,8):
    -.87*window(t,.2,1.52,2.19,3.45)+window(t,3.16,4.25,4.9,6.3)-.53*window(t,5.98,6.79,7.2,8)
  const sway=still?0:walking?-sin(step-.35)*moving:shift
  const turn=still?0:walking?cos(step-.21)*moving:look
  const goals=sides.map((side,i)=>footGoal(name,bind,side,i,t,walking,drive))
  const pelvis=still?rotate():rotate(walking?1.4:.7*glance,(walking?5.35:3.28)*turn,(walking?2.8:1.45)*sway)
  if(!still){
   hips.x+=sway*(walking?(first?27:39):(first?31:45))
   const bounce=(13+11*run)*cos(2*step-.28-.4*run)*moving
   hips.y-=walking?(first?-7:9)+bounce:5+6*glance+3*(1-cos(2*phase))
   hips.z+=walking?(first?-16:-21)+3*sin(2*step)*moving:sign*(-19*shift+4*sin(phase*2))
   if(drive){
    hips.y-=225*crouch+64*air+30*moving+30*run
    hips.z-=100*crouch
   }
   // A soft reach limit lowers the pelvis before either knee could
   // snap straight. Both shoe transforms stay on their targets.
   for(let i=0;i<2;i++){
    const upper=bind[sides[i]+'UpperLeg'].clone().sub(bind.Hips).applyQuaternion(pelvis).add(hips)
    const target=goals[i].position
    const reach=lengths[i].leg[0]+lengths[i].leg[1]-1.9
    const maxY=target.y+sqrt(max(0,reach**2-(target.x-upper.x)**2-(target.z-upper.z)**2))
    const delta=upper.y-maxY
    hips.y-=.5*(delta+sqrt(delta*delta+16))
   }
  }
  set('Hips',pelvis)
  const laugh=still?0:(oral.grin??0)
  const accent=still?0:(oral.emphasis??0)
  const yaw=walking?-8.6*turn:3.5*turn
  const lean=still?0:walking?1.65+.44*sin(step*2)*moving+18*crouch+7*run+4*air:.97*glance+.68*nod
  set('Spine',rotate(.47*lean,.44*yaw,-.73*sway))
  set('Chest',rotate(.41*lean-.61*breath,.37*yaw,-.54*sway))
  set('UpperChest',rotate(.12*lean-.32*breath-.76*laugh,.19*yaw,-.32*sway))
  set('Belly',rotate(),false,vec(1+.012*breath,1,1+.029*breath))
  set('Ribs',rotate(),false,vec(1+.018*breath,1+.008*breath,1+.035*breath))
  const headYaw=still?0:11.8*look+1.26*sin(phase)+.58*sin(phase*3)
  const headPitch=(still?0:2.88*glance-2.05*interest+6.32*nod-1.23*answer+.74*sin(phase*3)-4.15*laugh+1.4*accent)+9*(speech?.nod??0)
  const roll=still?0:sign*(-3.65*greet+2.8*glance-1.9*answer)+.36*sin(phase*2)
  set('Neck',rotate(.33*headPitch,.37*(headYaw-yaw),.42*roll))
  set('Head',rotate(headPitch-.32*breath,headYaw,roll),true)
  for(let i=0;i<2;i++){
   const side=sides[i],s=i?1:-1
   const {position:target,tilt,curl}=goals[i]
   const thigh=side+'UpperLeg',shin=side+'LowerLeg',foot=side+'Foot'
   set(thigh)
   if(!still){
    const top=pose[thigh].position
    const knee=hinge(top,target,...lengths[i].leg,vec(s*(first?.08:.21),0,1))
    set(thigh,align(bind[thigh],bind[shin],top,knee),true)
    set(shin,align(bind[shin],bind[foot],knee,target),true,undefined,lengths[i].leg[0])
    set(foot,tilt,true,undefined,lengths[i].leg[1])
   }else{
    set(shin);set(foot)
   }
   set(side+'Toes',rotate(curl))
   const shoulder=side+'Shoulder',arm=side+'UpperArm',fore=side+'LowerArm',hand=side+'Hand'
   const swing=still?0:walking?-s*turn:s*look
   set(shoulder,rotate(0,walking?-1.2*turn:0,s*(1.55*breath+2.73*laugh+(still?0:.84*swing+.74*greet))))
   if(first&&!moveArms){
    // The bent left arm starts in front of the torso. Return the
    // walking arms toward neutral before applying the opposing swing.
    const amplitude=drive?16.5+8*run:11.5
    const stride=walking?9.2*s-amplitude*s*cos(step-.38)*moving:0
    const free=still?0:walking?2.8+10*crouch+18*air:1.43+1.73*glance+.86*answer
    const cue=speech?.[side]??0
    set(arm,rotate(stride+(walking?0:2.84*swing)-14*cue,0,s*(free+12*cue)))
    set(fore,rotate((still?0:walking?-4.1-2.5*s*cos(step-.88)*moving-31*run-17*crouch-18*air:
     -3.72*greet-1.61*glance)-54*cue,0,s*(walking?-.93:0)))
    set(hand,rotate(still?0:walking?1.99*s*sin(step-.44)*moving:2.3*swing,0,still?0:-s*2.85*greet))
   }else if(moveArms){
    moveArms(i,set,{t,phase,step,moving,run,crouch,air,look,greet,answer,speech})
   }else{
    // Legacy clasped-hand scans must keep their original bind pose.
    // Both wrists are solved against one moving clasp frame. The two
    // hands receive the same rigid transform even at a welded finger.
    const anchor=vec(1,965,144),q=rotate(still?0:-2.08*greet,.46*yaw,still?0:1.03*sway)
    const center=anchor.clone().sub(bind.Hips).applyQuaternion(pelvis).add(hips)
    center.y+=4.7*breath+(still?0:11*greet+5.3*glance)
    center.z+=4.2*breath+(still?0:6.6*greet)
    if(drive){
     center.y+=110*crouch+67*run+32*air
     center.z+=135*crouch+66*run+30*air
    }
    const grip=pelvis.clone().multiply(q)
    const wrist=bind[hand].clone().sub(anchor).applyQuaternion(grip).add(center)
    const elbowAxis=bind[fore].clone().sub(bind[arm]).applyQuaternion(pose.UpperChest.world)
    set(arm)
    const top=pose[arm].position
    const elbow=hinge(top,wrist,...lengths[i].arm,elbowAxis)
    set(arm,align(bind[arm],bind[fore],top,elbow),true)
    set(fore,align(bind[fore],bind[hand],elbow,wrist),true)
    set(hand,grip,true)
   }
  }
  return {pose,weights,lids,oral}
 }
}

export function bodyChannels(name,settings,track,legacy=false){
 track('Hips.position',f=>f.pose.Hips.translation.clone().multiplyScalar(.001).toArray())
 if(balanceLegs(name,settings))for(const side of sides)for(const key of ['LowerLeg','Foot'])
  track(side+key+'.position',f=>f.pose[side+key].translation.clone().multiplyScalar(.001).toArray())
 for(const key of legacy?joints:jointsFor(name)){
  if(key==='Belly'||key==='Ribs')track(key+'.scale',f=>f.pose[key].scale.toArray())
  else track(key+'.quaternion',f=>f.pose[key].rotation.toArray())
 }
}

export function scanClip(name,settings,faceId,lidId,rimId,biteId,biteNames){
 const solve=motionSolver(name,settings)
 const times=Float32Array.from({length:60*performanceSeconds+1},(_,i)=>i/60)
 const frames=Array.from(times,t=>solve(t))
 const tracks=[]
 function track(name,sample){
  const values=Float32Array.from(frames.flatMap(sample))
  tracks.push({name,times,values})
 }
 bodyChannels(name,settings,track)
 track(faceId+'.morphTargetInfluences',f=>f.weights)
 track(lidId+'.morphTargetInfluences',f=>f.lids)
 track(rimId+'.morphTargetInfluences',f=>f.weights)
 track(biteId+'.morphTargetInfluences',f=>biteNames.map(k=>f.oral[k]??0))
 return {name:name+' • '+({walk:'Walk in place',idle:'At ease',still:'Portrait'})[settings.body],tracks}
}
