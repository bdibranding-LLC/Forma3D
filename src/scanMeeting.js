import {PerspectiveCamera,Vector3} from 'three'
import {scanProjects} from './scanPeople.js'
import {scanDefaults} from './scanPerformance.js'
import {addInstance} from './sceneModel.js'
import {cameraRecord} from './sceneCameras.js'
import {lensFov} from './directorCamera.js'
import {shotFor} from './director.js'
import {defaultBehavior} from './choreography.js'
import {pilot} from './playerControl.js'

const trailSpeed=1.018
function trailSteps(first){
 const warm=first?75:41
 const actor=pilot([0,0,0])
 const drive=[]
 let pos=0
 for(let i=-warm;i<=480;i++){
  // Use the same model as the keyboard/gamepad controller. A short
  // pre-roll lets the camera find both walkers already in motion.
  const t=i/60,sign=first?1:-1
  const z=(trailSpeed+sign*(.094*Math.sin(2*Math.PI*t/4+.43)+.045*Math.sin(2*Math.PI*t/8+.19)))/1.6
  const {position,yaw,pace,phase,air,crouch}=actor.tick(1/60,{z,x:0,turn:0,run:false,jump:false,crouch:false},()=>0,()=>false)
  if(i===0)pos=position[2]
  if(i>=0&&i%2===0)drive.push({time:t,position:[0,0,+(position[2]-pos).toFixed(5)],yaw,pace,phase,air,crouch})
 }
 return drive
}

function walkOnTrail(scene,a,woods,b){
 const distance=8*trailSpeed,z0=-distance/2
 scene.name='Juniper and Slate on the trail'
 for(const [i,item] of [a,b].entries()){
  const first=!i
  item.rotation=[0,0,0]
  item.position=[first?-.411:.447,0,z0+(first?-.092:.058)]
  item.performance.drive=trailSteps(first)
  item.performance.path=[]
  item.performance.ground=false
  Object.assign(item.performance.behavior,{gaze:first?.306:.34,start:first?.72:1.16,end:first?3.46:3.78})
 }
 const env=woods.project.environment
 env.depth=32
 const stations=[]
 for(let i=0;i<12;i++)for(const s of [-1,1]){
  const z=-8.7+1.33*i+.33*s, x=s*(1.65+.54*Math.cos(3.34*i+.48*s)**2+(z>-.2?.73:.1))
  stations.push([x,z],[x*1.85,z-.54])
 }
 stations.push([.12,-7.28],[-.65,-7.83],[.63,-8.2],[1.36,-9.35])
 env.grove=stations.map(([x,z])=>[Math.round(500+x*1000/env.width),Math.round(500+z*1000/env.depth)])
 scene.atmosphere.lights=scene.atmosphere.lights.map(l=>{
  const [x,y,z]=l.position
  const front=z>0,boost=z>.9?2.4:1.53
  return {...l,position:[x,y,z+z0+(front?.95:0)],end:[x,y,z-z0+(front?.16:0)],moving:true,
   radius:l.radius*(front?1.33:1),power:l.power*(front?boost:1),endPower:l.endPower*(front?1.2:1)}
 })
 scene.atmosphere.cinema.ev=-.37
 scene.atmosphere.hour=6.7
}

export const meetingMotion=conversation=>conversation?{...scanDefaults,mouth:'conversation'}:scanDefaults

// Keep the two original performance clips. Staging and attention are
// independent scene controls so that the actors remain reusable.
export function scanMeeting(juniperSize,slateSize,walkTogether=false,conversation=false){
 const {scene,actor:juniper}=scanProjects('Juniper',juniperSize,meetingMotion(conversation))
 const {actor:slate}=scanProjects('Slate',slateSize,meetingMotion(conversation))
 scene.name='Juniper and Slate'
 Object.assign(scene,addInstance(scene,slate,[.53,0,-.02]))
 const [a,wood,b]=scene.instances
 scene.active=a.id
 a.position=[-.52,0,.04]
 a.rotation[1]=45
 b.rotation[1]=-46
 const watch=(other,start,end,delay,gaze)=>({behavior:{...defaultBehavior(start),end,delay,gaze,
  shift:0,blink:0,breath:0,targetId:other.id}})
 a.performance=watch(b,.52,7.53,.37,.91)
 b.performance=watch(a,.89,7.78,.43,.96)
 const foliage=[[2.14,-.82],[2.8,-1.54],[3.35,-.79],[2.82,-.17],[-2.13,-.92],[-2.86,-.36],[-2.57,-1.40],[-3.74,-1.92],[-.68,-3.48],[.4,-3.09]]
 wood.project.environment.grove.push(...foliage.map(p=>p.map(x=>Math.round(500+x*62.5))))
 scene.atmosphere.hour=6.42
 scene.atmosphere.clouds=.23
 scene.atmosphere.fog=.006
 scene.atmosphere.cinema.ev=-.49
 // Keep both faces in the same plane for the opening shot. The response,
 // full-length shot and reverse angle have their own focus distances.
 const lens=walkTogether?55:59
 scene.atmosphere.cinema.lens=lens
 const lamp=(x,y,z,color,power,radius)=>({position:[x,y,z],end:[0,0,0],color,power,radius,endPower:power,moving:false})
 scene.atmosphere.lights=[
  lamp(-.43,2.19,.46,'#FFEDCF',7.3,.28),lamp(.14,1.79,.51,'#FFDAB4',2.18,.29),
  lamp(1.24,1.77,.76,'#A9CBFF',1.07,.45),lamp(1.06,2.17,-.62,'#FFE1BD',8.7,.21),
  lamp(-1.1,2.26,-.33,'#BEE0FF',8.02,.22),lamp(-1.35,2.83,-2.3,'#A9D6FF',13,.34),
  lamp(1.46,2.5,-1.91,'#B2DEFF',14,.27),lamp(.05,1.36,1.17,'#F2F3FF',.64,.42)]
 if(walkTogether)walkOnTrail(scene,a,wood,b)
 scene.cameraViews=[]
 scene.director.shots=[]
 const shot=(label,frames,aperture,start,finish,focus)=>{
  // Three frames at each destination prevent interpolating across a cut.
  for(const [k,[position,target]] of [start,finish].entries()){
   const camera=new PerspectiveCamera()
   camera.position.fromArray(position)
   camera.lookAt(...target)
   const record=cameraRecord({position,quaternion:camera.quaternion.toArray(),target,width:1920,height:1080,fov:lensFov(lens)},label+(k?' end':''))
   const direction=new Vector3(...target).sub(camera.position).normalize()
   const depth=new Vector3(...(focus??target)).sub(camera.position).dot(direction)
   scene.cameraViews.push(record)
   scene.director.shots.push({...shotFor(record.id),move:k?'cut':walkTogether?'linear':'smooth',seconds:(k?3:frames-3)/24,focus:depth,aperture})
  }
 }
 if(walkTogether){
  const track=(x,y,frame)=>{
   const z=trailSpeed*(frame/24-4)
   return [[x,y,z+5.93],[0,.924,z-.08]]
  }
  shot('Portrait',192,24,track(.41,1.475,0),track(-.97,1.24,189))
  return {scene,juniper,slate}
 }
 shot('Portrait',42,19,[[-.12,1.54,2.99],[0,1.399,.035]],[[.055,1.55,2.88],[0,1.418,.035]],[0,1.65,.10])
 shot('Slate',42,14,[[-.83,1.66,.93],[.395,1.635,.028]],[[-.94,1.682,.85],[.415,1.644,.026]],[.437,1.70,-.006])
 shot('Clearing',60,28,[[.93,1.195,6.54],[0,.90,0]],[[.34,1.135,6.21],[0,.90,0]],[0,1.1,.03])
 shot('Juniper',48,14,[[.88,1.627,1.04],[-.388,1.51,.07]],[[.89,1.638,.85],[-.38,1.53,.06]],[-.424,1.587,.07])
 return {scene,juniper,slate}
}
