import {Raycaster,Vector3} from 'three'
import {groundHeight} from './scenePlacement.js'
import {scanFile,scanLoop} from './scanPerformance.js'

const clamp=(v,min,max)=>Math.max(min,Math.min(v,max))
const rounded=n=>+n.toFixed(5)
const stick=v=>Math.abs(v)>.16?v:0
const tau=Math.PI*2
export function pilot(origin,yaw=0,scale=1){
 let x=origin[0],y=origin[1],z=origin[2],phase=0,crouch=0,velocity=0,altitude=0,held=false
 let heading=yaw,aim=yaw,time=0,pace=0
 function tick(dt,input,height,blocked){
  dt=clamp(dt,0,.05)
  time+=dt
  aim+=input.turn*dt*2.6
  const m=Math.min(1,Math.hypot(input.x,input.z))
  const forward=Math.atan2(-input.x,input.z)+aim
  if(m>.01)heading+=clamp(Math.atan2(Math.sin(forward-heading),Math.cos(forward-heading)),-dt*8,dt*8)
  crouch+=clamp((input.crouch?1:0)-crouch,-dt*6,dt*6)
  const speed=m*(input.run?4.55:1.6)*(1-.57*crouch)*scale
  const dx=Math.sin(forward)*speed*dt,dz=Math.cos(forward)*speed*dt
  const ox=x,oz=z
  function free(a,b){
   return Math.abs(a)<9999&&Math.abs(b)<9999&&height(a,b)<=y+.32*scale&&!blocked(x,y,z,a,b)
  }
  if(Math.abs(dx)>1e-8&&free(x+dx,z))x+=dx
  if(Math.abs(dz)>1e-8&&free(x,z+dz))z+=dz
  const distance=Math.hypot(x-ox,z-oz)
  const floor=height(x,z)
  if(input.jump&&!held&&altitude<.001)velocity=4.5*scale
  held=input.jump
  velocity-=dt*11.2*scale
  y=Math.max(floor,y+velocity*dt)
  altitude=y-floor
  if(!altitude)velocity=0
  if(altitude<.02&&dt>0)phase+=distance/((input.run?2.4:1.28)*scale)
  const drive=distance&&dt?Math.min(2,distance/dt/scale/(input.run?2.25:1.55)):0
  pace+=clamp(drive-pace,-dt*8,dt*8)
  return {time:rounded(time),position:[x- origin[0],y-origin[1],z-origin[2]].map(rounded),
   yaw:rounded((heading-yaw)*360/tau),pace:rounded(pace),phase:rounded(phase),air:rounded(Math.min(1,altitude/(.55*scale))),crouch:rounded(crouch)}
 }
 return {tick,location:()=>({x,y,z,aim})}
}
export function gameInput(keys,pad){
 const axis=i=>stick(pad?.axes[i]??0),down=(key,i)=>keys.has(key)||!!pad?.buttons[i]?.pressed
 return {x:clamp(+keys.has('KeyD')-keys.has('KeyA')+axis(0),-1,1),
  z:clamp(+keys.has('KeyW')-keys.has('KeyS')-axis(1),-1,1),
  turn:clamp(+keys.has('ArrowLeft')-keys.has('ArrowRight')-axis(2),-1,1),
  run:down('ShiftLeft',5)||keys.has('ShiftRight'),jump:down('Space',0),crouch:down('KeyC',1)}
}
export function playerControl(entry,entries){
 const item=entry.item,scale=clamp(item.scale,.15,8)
 const scan=!!scanLoop(scanFile(item.project))
 const actor=pilot(item.position,item.rotation[1]*Math.PI/180,scale)
 const keys=new Set(),frames=[],blockers=[]
 const ray=new Raycaster(),dir=new Vector3(),start=new Vector3()
 for(const other of entries.values()){
  if(other===entry||other.item.attachment)continue
  other.root.updateWorldMatrix(true,true)
  other.root.traverseVisible(node=>{
   if(!node.isMesh)return
   if(other.item.project.mode==='object'||['Walls','Door','Window'].includes(node.userData.role))blockers.push(node)
  })
 }
 const cast=(a,b,d)=>{
  if(!blockers.length)return
  ray.set(a,b);ray.far=d
  return ray.intersectObjects(blockers,false)[0]?.distance
 }
 function blocked(x,y,z,a,b){
  dir.set(a-x,0,b-z)
  const size=dir.length()+.23*scale
  dir.normalize()
  return [.28,.92].some(h=>cast(start.set(x,y+h*scale,z),dir,size)!=null)
 }
 const codes=['KeyW','KeyA','KeyS','KeyD','KeyC','ArrowRight','ArrowLeft','ShiftLeft','ShiftRight','Space']
 function input(e){
  if(!codes.includes(e.code)||e.ctrlKey||e.altKey||e.metaKey)return
  e.preventDefault()
  if(e.type==='keydown')keys.add(e.code)
  else keys.delete(e.code)
 }
 const reset=()=>keys.clear()
 window.addEventListener('keydown',input,true)
 window.addEventListener('keyup',input,true)
 window.addEventListener('blur',reset)
 let last,live
 function advance(now){
  if(live?.time>=180)return live
  const dt=(now-(last??now))/1000
  last=now
  let pad
  try{pad=[...(navigator.getGamepads?.()??[])].find(p=>p?.connected)}catch{}
  live=actor.tick(dt,gameInput(keys,pad),(x,z)=>groundHeight([x,0,z],entries),blocked)
  if(!frames.length||live.time-frames.at(-1).time>=1/30-.0001)frames.push(live)
  return live
 }
 function follow(camera,target){
  const {x,y,z,aim}=actor.location()
  // Leave the lower portion of the live view for the recording controls.
  target.set(x,y+scale*(scan ? .74-.19*live.crouch : 1.23-.29*live.crouch),z)
  dir.set(-Math.sin(aim),.29,-Math.cos(aim)).normalize()
  const distance=cast(target,dir,4.1*scale)??4.1*scale
  camera.position.copy(target).addScaledVector(dir,Math.max(.1,distance-.14*scale))
  camera.lookAt(target)
  camera.updateMatrixWorld()
 }
 return {entry,scan,advance,follow,take(){
  if(live&&live.time>frames.at(-1)?.time)return [...frames,live]
  return frames.slice()
 },dispose(){
  window.removeEventListener('keydown',input,true)
  window.removeEventListener('keyup',input,true)
  window.removeEventListener('blur',reset)
 }}
}
