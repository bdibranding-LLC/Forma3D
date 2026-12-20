import {AnimationClip,Euler,Quaternion,QuaternionKeyframeTrack,Vector3,VectorKeyframeTrack} from 'three'

const tau=2*Math.PI
const {cos,sin,sqrt,min,max}=Math
const vec=(...v)=>new Vector3(...v)
const rotate=(x,y,z)=>new Quaternion().setFromEuler(new Euler(x,y,z,'YXZ'))
const world=bone=>bone.getWorldPosition(vec())

// Cubic Hermite curves. Each knot gives phase, value and slope per stride.
function sample(t,keys){
 for(let i=1;i<keys.length;i++){
  const [b,y,dy]=keys[i]
  if(t>b)continue
  const [a,x,dx]=keys[i-1],u=(t-a)/(b-a),v=1-u
  return x+(y-x)*u*u*(3-2*u)+(b-a)*u*v*(dx*v-dy*u)
 }
 return keys.at(-1)[1]
}

// One complete left-to-left stride. The support foot travels backwards
// exactly one belt speed. Pivot first around the heel, then the ball of the
// foot. During swing, lift the heel before bringing the toe through.
function footPath(t,side,scale){
 const pitch=sample(t,[
  [0,-.215,1.3],[.088,0,0],[.37,0,0],[.49,.245,4.7],[.6,.81,3.7],
  [.65,.92,0],[.76,.52,-5.8],[.86,-.04,-3.4],[.955,-.25,0],[1,-.215,1.3]
 ])
 const toe=sample(t,[[0,-.215,1.3],[.088,0,0],[.53,0,0],[.61,.36,6.4],
  [.68,.68,0],[.76,.48,-4.8],[.84,.04,-4],[.955,-.25,0],[1,-.215,1.3]])
 const pivot=pitch<0?-.081:.132
 const rise=sample(t,[[0,0,0],[.595,0,0],[.7,.052,0],[.8,.034,-.19],[.92,.014,-.12],[1,0,0]])
 const y=.089*cos(pitch)+pivot*sin(pitch)+max(0,.063*sin(toe)-.004)+rise
 const z=t<=.6?.30-1.22*t+pivot*(1-cos(pitch))+.089*sin(pitch):
  sample(t,[[.6,.30-1.22*.6+.132*(1-cos(.81))+.089*sin(.81),-.64],
   [.638,-.33,0],[.72,-.235,2.2],[.82,.042,2.95],[.91,.268,1.53],
   [.958,.306,0],[1,.30-.081*(1-cos(.215))-.089*sin(.215),-1.08]])
 const x=side*(.082+sample(t,[[0,0,0],[.58,0,0],[.78,.016,0],[1,0,0]]))
 return {ankle:vec(x,y,z).multiplyScalar(scale),pitch,toe}
}

function orient(bone,q){
 bone.quaternion.copy(bone.parent.getWorldQuaternion(new Quaternion())).invert().multiply(q)
}

// Solve the two rigid segments in a plane through the hip and ankle.
// The knee pole points slightly out, avoiding an inward snap at extension.
function legPose({upper,lower,foot,toes,side,ankle,pitch,toe}){
 const hip=world(upper)
 const line=ankle.clone().sub(hip),d=line.length()
 line.normalize()
 const a=lower.position.length(),b=foot.position.length()
 const along=(a*a-b*b+d*d)/(2*d)
 const pole=vec(.085*side,0,1)
 pole.addScaledVector(line,-line.dot(pole)).normalize()
 const knee=line.multiplyScalar(along).addScaledVector(pole,sqrt(max(0,a*a-along*along)))
 const point=(bone,rest,dir)=>orient(bone,new Quaternion().setFromUnitVectors(rest.clone().normalize(),dir.normalize()))
 point(upper,lower.position,knee.clone())
 point(lower,foot.position,ankle.clone().sub(hip).sub(knee))
 orient(foot,rotate(pitch,0,0))
 toes.quaternion.copy(rotate(toe-pitch,0,0))
}

function pose(bones,phase,scale){
 const theta=tau*phase
 const sway=sin(theta+.12),swing=cos(theta-.15)
 const {Hips,Spine,Chest,Neck,Head}=bones
 Hips.position.set(.033*sway,.873-.022*cos(2*theta-.82),-.009+.004*sin(2*theta)).multiplyScalar(scale)
 Hips.quaternion.copy(rotate(.035,-.095*cos(theta+.1),.044*sin(theta+.36)))
 orient(Spine,rotate(.06,-.016*cos(theta),.015*sway))
 orient(Chest,rotate(.046+.011*sin(2*theta),.108*swing,-.026*sway))
 orient(Neck,rotate(.055,.051*swing,-.012*sway))
 orient(Head,rotate(.003+.011*sin(2*theta-.56),.019*swing,.005*sway))
 const legs=[]
 for(const side of [1,-1]){
  const limb=name=>bones[(side>0?'Left':'Right')+name]
  const upper=limb('UpperLeg'),lower=limb('LowerLeg'),foot=limb('Foot'),toes=limb('Toes')
  const path=footPath((phase+(side>0?0:.5))%1,side,scale)
  legs.push({upper,lower,foot,toes,side,...path})
  // Leave a small bend on the forward leg, even on wide builds.
  const delta=world(upper).sub(path.ankle)
  const reach=lower.position.length()+foot.position.length()-.003*scale
  Hips.position.y-=max(0,delta.y-sqrt(reach*reach-delta.x**2-delta.z**2))

  const arm=side*cos(theta-.17)
  limb('Shoulder').quaternion.copy(rotate(0,.017*swing,.016*side*sin(2*theta-.15)))
  // Lower the arms out of the generated A-pose, keeping the elbow and
  // wrist clear of the torso as they pass through the middle of the stride.
  limb('UpperArm').quaternion.copy(rotate(.076+.34*arm,0,side*(-.55+.137+.016*arm)))
  limb('LowerArm').quaternion.copy(rotate(-.125+.122*side*cos(theta-.53),0,-side*.021))
  limb('Hand').quaternion.copy(rotate(.036*arm,-side*.095,side*.018))
 }
 legs.forEach(legPose)
}

export const walkDuration=1.1
export function walkClip(bones,height){
 const samples=66
 const times=[],positions=[],joints=Object.values(bones).filter(b=>b!==bones.Root)
 const rotations=joints.map(()=>[])
 const hips=bones.Hips.position.clone()
 for(let i=0;i<=samples;i++){
  pose(bones,(i%samples)/samples,height/1.78)
  times.push(i*walkDuration/samples)
  positions.push(...bones.Hips.position.toArray())
  joints.forEach((joint,j)=>rotations[j].push(...joint.quaternion.toArray()))
 }
 // Keep the rest pose intact for the static editor and bind matrices.
 bones.Hips.position.copy(hips)
 joints.forEach(b=>b.quaternion.identity())
 bones.Root.updateMatrixWorld(true)
 return new AnimationClip('Forma Walk',walkDuration,[
  new VectorKeyframeTrack('Hips.position',times,positions),
  ...joints.map((joint,i)=>new QuaternionKeyframeTrack(joint.name+'.quaternion',times,rotations[i]))
 ])
}
