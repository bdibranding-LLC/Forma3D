import {PerspectiveCamera,Vector3} from 'three'
import {character} from './model.js'
import {addInstance,sceneProject} from './sceneModel.js'
import {environmentProject} from './environmentModel.js'
import {cameraRecord} from './sceneCameras.js'
import {shotFor} from './director.js'
import {outdoorDefaults,cinemaDefaults} from './atmosphereSettings.js'
import {lensFov} from './directorCamera.js'

import {scanPeople} from './scanPortrait.js'
import {scanSettings,performanceSeconds,walkDistance,scanName,scanLoop} from './scanPerformance.js'
export {scanPeople}

// Studio titles describe the wardrobe, not the identity of the sitters.
export function scanProjects(name,size,performance){
 if(!Object.hasOwn(scanPeople,name))throw new Error('Unknown scan')
 const juniper=name==='Juniper',actor=character(name),key=crypto.randomUUID()+'.glb'
 actor.files=[{key,name:scanPeople[name]+'.glb',type:'glb',kind:'Body',stage:3,enabled:true,size,position:[0,0,0],
  rotation:[0,0,0],scale:1}]
 actor.active=key
 actor.stage=3
 const motion=scanSettings(performance)
 if(motion){
  Object.assign(actor.files[0],{walkCycle:true,fingerRig:true,scanMotion:motion})
  actor.stage=5
 }
 const scene=sceneProject(name+' Portrait'),wood=environmentProject('Canopy','terrain')
 const sites=[[-.44,-1.2],[.5,-1.76],[-1.1,-2.3],[-.22,-3.05],[.35,-3.9],[-.87,-4.55],[-.608,.512],[.48,.736],
  [1.42,-2.85],[2.45,-3.4],[3.53,-4.16],[1.56,-1.75],[-1.53,-1.9],[-2.4,-3.86],[-3.26,-3.39]]
 Object.assign(wood.environment,{width:16,depth:16,filmSet:true,canopy:true,relief:2.1,trees:26,seed:41,
  groundColor:'#526330',treeColor:'#326443',rocks:false,grove:sites.map(p=>p.map(v=>Math.round(500+62.5*v)))})
 if(motion){
  // Keep the travelling camera and the full stride clear of trunks.
  const clear=sites.map(([x,z])=>[Math.sign(x)*Math.max(Math.abs(x),z>0?1.96:z> -2.8?1.18:.59),z])
  wood.environment.grove=clear.map(p=>p.map(v=>Math.round(500+62.5*v)))
 }
 for(const project of [actor,wood])Object.assign(scene,addInstance(scene,project,[0,0,0]))
 const lens=65,h=juniper?1.586:1.7
 const center=juniper?[-.082,1.509,.09]:[.068,1.625,.098]
 const eyes=juniper?[[-.036,h,.088],[.020,h,.097]]:[[-.032,h,.102],[.039,h,.097]]
 const points=juniper?[[.165,1.581,1.62],[-.69,1.595,1.37]]:[[-.27,1.75,1.79],[.72,1.69,1.43]]
 // Keep the first two angles directly selectable. Each shot travels a
 // short distance, then cuts instead of sweeping through the foliage.
 const path=[...points,...points.map(([x,y,z])=>[x-.11,y+.025,z-.12])]
 scene.cameraViews=path.map((position,i)=>{
  const target=i%2?[juniper?.065:-.068,h-.048,center[2]]:center
  const camera=new PerspectiveCamera()
  camera.position.fromArray(position)
  camera.lookAt(...target)
  return cameraRecord({position,quaternion:camera.quaternion.toArray(),target,width:1920,height:1080,fov:lensFov(lens)},
   ['Portrait','Three-quarter','Portrait end','Three-quarter end'][i])
 })
 scene.director={fps:24,shots:[0,2,1,3].map(i=>{
  const v=scene.cameraViews[i],axis=new Vector3(...v.target).sub(new Vector3(...v.position)).normalize()
  const focus=new Vector3(...eyes[Number(v.position[0]>0)]).sub(new Vector3(...v.position)).dot(axis)
  return {...shotFor(v.id),seconds:i<2?1.75:.25,move:i<2?'smooth':'cut',focus,aperture:25}
 })}
 const lamp=(x,y,z,color,power,radius=.075)=>({position:[x,h+y,z],end:[0,0,0],color,power,radius,endPower:power,moving:false})
 scene.atmosphere={...outdoorDefaults,enabled:true,sky:true,hour:6.58,fog:.009,clouds:.19,response:true,breeze:0,
  lights:[lamp(-.54,.44,.69,'#FFEFDD',juniper?4.7:7,.26),lamp(.63,.07,.62,'#B8D7FF',juniper?.46:.6,.39),
  lamp(.41,.56,-.42,'#FFDEAF',juniper?6:3,.18),lamp(-.47,.21,-.52,'#B6E4FF',3.2,.16),
  lamp(-1.25,1.4,-2.34,'#B5DFFF',11,.32),lamp(1.35,1.13,-2.1,'#ACD8FF',14,.26),
  lamp(-.15,.15,.69,'#E5F3FF',.092,.035)],
  cinema:{...cinemaDefaults,enabled:true,lens,handheld:0,distortion:0,grain:.18,grade:'neutral',vignette:.45,ev:-.24}}
 if(motion)stagePerformance(scene,name,motion)
 return {actor,scene}
}

// Two close angles bookend a full-length shot. Use the existing Director
// path, lens, lighting and camera records so every key remains editable.
function stagePerformance(scene,name,motion){
 const first=name==='Juniper',actor=scene.instances[0],walk=motion.body==='walk'
 const distance=walk?walkDistance(name):0
 scene.active=actor.id
 // The full-body shot needs a softer bounce below the portrait lights,
 // especially on Slate's dark trousers. Keep it editable with the set.
 const fill=first?.68:1.68
 scene.atmosphere.lights.push({position:[.81,.94,1.13],end:[0,0,0],color:'#FFF0DF',radius:.63,
  power:fill,endPower:fill,moving:false})
 if(walk){
  actor.performance={path:[{time:0,position:[0,0,-distance/2],yaw:0},
   {time:performanceSeconds,position:[0,0,distance/2],yaw:0}]}
  scene.atmosphere.lights=scene.atmosphere.lights.map(light=>{
   const [x,y,z]=light.position
   return {...light,position:[x,y,z-distance/2],end:[x,y,z+distance/2],moving:true}
  })
 }
 const floor=first?.847:.921
 const lens=scene.atmosphere.cinema.lens
 const z=first?6.66:7.15
 const views=scene.cameraViews
 const frames=[0,6,2.875,7.875,3,5.875]
 // The cut at three seconds starts with the full figure. End each
 // travelling shot on a short hold before changing the camera angle.
 const full=(x,label)=>{
  const position=[x,floor+.25,z],target=[0,floor,-.035]
  const camera=new PerspectiveCamera()
  camera.position.fromArray(position);camera.lookAt(...target)
  return cameraRecord({position,quaternion:camera.quaternion.toArray(),target,width:1920,height:1080,fov:lensFov(lens)},label)
 }
 views.push(full(first?1.64:-1.62,'Full body'),full(first?.48:-.44,'Full body end'))
 for(const [index,view] of views.entries()){
  const offset=distance*(frames[index]/performanceSeconds-.5)
  view.position[2]+=offset
  view.target[2]+=offset
  if(index<4){
   const lift=first?(index%2?0:.012):.016
   view.position[1]+=lift
   view.target[1]+=lift
  }
 }
 const shots=scene.director.shots
 scene.director.shots=[0,2,4,5,1,3].map((i,k)=>{
  const v=views[i]
  const pull=walk?(i>=2?.014:.004):0
  const focus=i<4?shots.find(s=>s.cameraId===v.id).focus-pull:
   new Vector3(...v.position).distanceTo(new Vector3(...v.target))
  return {...shotFor(v.id),seconds:k%2?.125:k===4?1.875:2.875,move:k%2?'cut':walk?'linear':'smooth',
   focus,aperture:i<4?16:29}
 })
}

const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b)
const frames=p=>p.cameraViews?.map(({name,position,target,quaternion,fov,width,height})=>
 [name,position,target,quaternion,fov,width,height])
const shots=p=>p.director.shots.map(({cameraId,seconds,move,focus,aperture,trackId})=>
 [p.cameraViews?.findIndex(c=>c.id===cameraId),seconds,move,focus,aperture,trackId])
const originalTransform=item=>!item.position.some(Boolean)&&!item.rotation.some(Boolean)&&item.scale===1
const templates=new Map()
function matchingPortrait(project,item,file){
 const name=scanName(file),old=scanLoop(file)
 if(!name||!project.director||project.instances.length!==2||!originalTransform(item))return
 const key=name+(old?.body??'static')
 if(!templates.has(key))templates.set(key,scanProjects(name,file.size,old).scene)
 const template=templates.get(key)
 if(same(frames(template),frames(project))&&same(shots(template),shots(project))&&
    same(item.performance?.path,template.instances[0].performance?.path))return template
}
export const followsPortrait=(project,item,file)=>!!matchingPortrait(project,item,file)

// Only update the staging of an untouched portrait. Preserve custom edits
// and all independent copies, including the standalone character project.
export function replacePerformance(project,itemId,oldKey,asset,motion){
 const item=itemId?project.instances.find(i=>i.id===itemId):null
 const source=itemId?item?.project:project
 const previous=source?.files.find(f=>f.key===oldKey&&f.enabled)
 const name=scanName(previous)
 if(!name||item?.motion||(motion&&!scanSettings(motion)))return {}
 const file={...previous,...asset}
 delete file.walkCycle
 delete file.scanMotion
 delete file.fingerRig
 if(motion)Object.assign(file,{walkCycle:true,fingerRig:true,scanMotion:scanSettings(motion)})
 const files=source.files.map(f=>f===previous?file:f)
 const stage=motion?5:3
 if(!itemId)return {files,stage,active:asset.key}
 const next={...item,project:{...source,files,stage}}
 const patch={instances:project.instances.map(i=>i===item?next:i)}
 const old=scanLoop(previous)
 if(old?.body===motion?.body)return patch
 const template=matchingPortrait(project,item,previous)
 if(!template)return patch
 const target=scanProjects(name,asset.size,motion).scene
 const path=target.instances[0].performance?.path
 if(path||item.performance?.path)next.performance={...item.performance,path}
 const ids=new Map()
 patch.cameraViews=target.cameraViews.map(view=>{
  const id=project.cameraViews.find(c=>c.name===view.name)?.id??view.id
  ids.set(view.id,id)
  return {...view,id}
 })
 patch.director={...project.director,shots:target.director.shots.map(s=>({...s,cameraId:ids.get(s.cameraId)}))}
 const lights=p=>p.atmosphere?.lights?.map(l=>[l.position,l.end,l.color,l.power,l.endPower,l.moving,l.radius])
 if(same(lights(template),lights(project)))patch.atmosphere={...project.atmosphere,lights:target.atmosphere.lights}
 // The older still portrait has two trunks inside the travelling shot.
 // Move only the stock grove and only on this copy of the forest.
 const woods=patch.instances.find(i=>i.project.mode==='environment')
 if(woods&&originalTransform(woods)&&same(woods.project.environment.grove,template.instances[1].project.environment.grove)){
  const grove=target.instances[1].project.environment.grove
  const environment={...woods.project.environment,grove}
  patch.instances=patch.instances.map(i=>i===woods?{...i,project:{...i.project,environment}}:i)
 }
 return patch
}
