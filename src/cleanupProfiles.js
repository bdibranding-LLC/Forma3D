import {profileNames} from './gameProfiles.js'

export const modelKinds=['prop','character','head']
export const textureLimits=[0,512,1024,2048,4096,8192]
export const turns=[0,90,180,-90]
const switches=['enabled','weld','loose','normals','islands','materials','lods','collision']
const template=Object.freeze({
 enabled:true,imports:true,weld:false,loose:true,normals:true,islands:false,materials:true,
 texture:4096,yaw:0,lods:false,collision:false,
 prop:Object.freeze({height:0,triangles:0,ground:true}),
 character:Object.freeze({height:0,triangles:0,ground:true}),
 head:Object.freeze({height:0,triangles:0,ground:false})
})
export const cleanupDefaults=Object.freeze(Object.fromEntries(Object.keys(profileNames).map(id=>[id,template])))
function sameKeys(record,example){
 return record&&typeof record==='object'&&!Array.isArray(record)&&Object.keys(record).length===Object.keys(example).length&&
  Object.keys(example).every(key=>Object.hasOwn(record,key))
}
export function validCleanupProfiles(record){
 return !!sameKeys(record,cleanupDefaults)&&Object.values(record).every(p=>
  !!p&&typeof p==='object'&&!Array.isArray(p)&&!!sameKeys({imports:true,...p},template)&&
  (!Object.hasOwn(p,'imports')||typeof p.imports==='boolean')&&switches.every(key=>typeof p[key]==='boolean')&&
  textureLimits.includes(p.texture)&&turns.includes(p.yaw)&&modelKinds.every(kind=>{
   const v=p[kind]
   return !!sameKeys(v,template[kind])&&typeof v.ground==='boolean'&&Number.isFinite(v.height)&&
    (v.height===0||v.height>=.001&&v.height<=1000)&&Number.isInteger(v.triangles)&&v.triangles>=0&&v.triangles<=10000000
  }))
}

// Normalize a source to the editor's +Z convention. The export profile
// subsequently applies its own scale and front once, to the whole assembly.
export function importOptions(preferences,stage){
 const kind=({1:'head',3:'character',4:'prop'})[stage]
 if(!kind)throw Error('Choose a generated object, head or body.')
 return cleanupOptions(preferences,kind)
}

export function cleanupOptions(preferences,kind){
 const profile=preferences.gameProfile,p=preferences.cleanupProfiles[profile]
 const {yaw,weld,loose,normals,islands,materials,texture}=p
 // Parts such as clothing already share the body coordinate system.
 if(kind==='part')return {profile,kind,height:0,triangles:0,ground:false,yaw:0,weld,loose,normals,islands,materials,texture}
 if(!modelKinds.includes(kind))throw Error('Choose an object, body, head or part.')
 return {profile,kind,...p[kind],yaw,weld,loose,normals,islands,materials,texture}
}

export const appliedSteps=['height','ground','yaw','weld','normals','loose','islands','triangles','materials','texture','lods','collision','eyes']
export const skippedSteps=['height','triangles','protected','lods']
function validStats(stats){
 return stats&&Number.isSafeInteger(stats.triangles)&&stats.triangles>=0&&
  Number.isSafeInteger(stats.texture)&&stats.texture>=0&&Array.isArray(stats.size)&&stats.size.length===3&&
  stats.size.every(n=>Number.isFinite(n)&&n>=0)
}
const steps=(array,allowed)=>Array.isArray(array)&&array.length<=allowed.length&&array.every(n=>allowed.includes(n))
// Both the workspace and the saved job can contain user-edited data.
// Copy only validated metrics and enum values to the export.
export function cleanupRecord(value){
 if(!value||typeof value.profile!=='string'||!Object.hasOwn(profileNames,value.profile)||!(modelKinds.includes(value.kind)||value.kind==='part')||
  !turns.includes(value.yaw)||!validStats(value.before)||!validStats(value.after)||
  !steps(value.applied,appliedSteps)||!steps(value.skipped,skippedSteps))return null
 if(value.applied.includes('eyes')&&value.kind!=='head')return null
 const stats=({triangles,size,texture})=>({triangles,size:[...size],texture})
 return {profile:value.profile,kind:value.kind,yaw:value.yaw,before:stats(value.before),after:stats(value.after),
  applied:[...value.applied],skipped:[...value.skipped]}
}
