import {included} from './model.js'

export const profileNames=Object.freeze({unreal:'Unreal Engine 5',aio:'AIO Studio / Stage',blender:'Blender',glb:'Standard GLB'})
export const fronts=['+Z','-Z','+X','-X']
export const frameRates=[24,30,60]
export const profileDefaults=Object.freeze(Object.fromEntries(Object.keys(profileNames).map(id=>
 [id,Object.freeze({scale:1,front:'+Z',fps:id==='blender'?24:30,includeSpin:true})])))
export function validProfile(p){
 return !!p&&Object.keys(p).length===4&&Number.isFinite(p.scale)&&p.scale>=.001&&p.scale<=1000&&
  fronts.includes(p.front)&&frameRates.includes(p.fps)&&typeof p.includeSpin==='boolean'
}
export function validProfiles(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).length!==Object.keys(profileNames).length)return false
 return Object.keys(profileNames).every(id=>validProfile(value[id]))
}

// A game export is one prop, one environment or one existing motion GLB.
// Never send a character's other files or an entire scene as a side effect.
export function gameAssets(project){
 if(project.mode==='object')return included(project).length?[{kind:'prop',name:project.name}]:[]
 if(project.mode==='environment')return [{kind:'environment',name:project.name}]
 const items=project.mode==='scene'?project.instances.filter(i=>i.enabled):[{project,name:project.name}]
 return items.flatMap(item=>{
  const p=item.project
  if(p.mode==='object'||p.mode==='environment'||p.source==='brandon')return []
  const source=item.motion?.original??p
  if(source.source==='brandon'||source.files?.some(f=>f.enabled&&f.rigSource==='brandon'))return []
  const body=included(p).find(f=>f.type==='glb'&&f.kind==='Body'&&f.rigSource!=='brandon'&&(f.walkCycle||f.videoMotion&&item.motion))
  return body?[{kind:body.videoMotion?'take':'walk',name:item.name,instance:item.id,body,motion:item.motion}]:[]
 })
}
