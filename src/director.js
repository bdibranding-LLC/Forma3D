// Serializable scene settings shared by the editor, portable projects and UE.
export const shotLimit=96
export const filmRates=[24,25,30,60]
export const defaultDynamics={enabled:false,wind:1.2,direction:35,gravity:9.81,damping:.38,collisions:true,hair:true,cloth:true}
export const defaultDirector={fps:24,shots:[],dynamics:defaultDynamics}
export const directorFPS=scene=>filmRates.includes(scene.director?.fps)?scene.director.fps:24
export function shotFor(cameraId){
 return {cameraId,seconds:3,move:'cut',focus:0,aperture:0,trackId:null}
}
const range=(n,min,max)=>Number.isFinite(n)&&n>=min&&n<=max
export function directorRecord(scene){
 const d=scene.director
 if(!d)return
 const p=d.dynamics??defaultDynamics
 if(!filmRates.includes(d.fps)||!Array.isArray(d.shots)||d.shots.length>shotLimit||
    !range(p.wind,0,20)||!range(p.direction,-180,180)||!range(p.gravity,0,20)||!range(p.damping,.01,1)||
    !['enabled','hair','cloth','collisions'].every(key=>typeof p[key]==='boolean'))throw Error('Check scene dynamics and frame rate.')
 const shots=d.shots.map(s=>{
  if(!s||!scene.cameraViews?.some(c=>c.id===s.cameraId)||!range(s.seconds,.1,600)||
     !['cut','linear','smooth'].includes(s.move)||!range(s.focus,0,10000)||!range(s.aperture,0,100)||
     (s.trackId!=null&&typeof s.trackId!=='string'))throw Error('Check the camera sequence.')
  const {cameraId,seconds,move,focus,aperture,trackId}=s
  return {cameraId,seconds,move,focus,aperture,trackId:scene.instances.some(i=>i.id===trackId)?trackId:null}
 })
 return {fps:d.fps,shots,dynamics:Object.fromEntries(Object.keys(defaultDynamics).map(k=>[k,p[k]]))}
}
export function cameraCuts(scene){
 let start=0
 return (scene.director?.shots??[]).flatMap(({cameraId,seconds,move,focus,aperture,trackId})=>{
  if(!scene.cameraViews?.some(c=>c.id===cameraId)||!range(seconds,.1,600))return []
  const cut={cameraId,startSeconds:start,endSeconds:+(start+seconds).toFixed(6),move,focus,aperture}
  if(trackId&&scene.instances.some(i=>i.id===trackId&&i.enabled))cut.trackId=trackId
  start=cut.endSeconds
  return [cut]
 })
}
export function shotAt(cuts,time){
 let i=cuts.findIndex(c=>time<c.endSeconds)
 if(i<0)i=cuts.length-1
 if(i<0)return null
 const shot=cuts[i],next=cuts[i+1]
 const u=Math.min(1,Math.max(0,(time-shot.startSeconds)/(shot.endSeconds-shot.startSeconds)))
 const blend=!next||shot.move==='cut'?0:shot.move==='smooth'?u*u*(3-2*u):u
 return {shot,next,blend,index:i}
}
export function directorDuration(scene){
 return cameraCuts(scene).at(-1)?.endSeconds||0
}
