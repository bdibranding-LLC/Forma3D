import {character,isMesh,setPart} from './model.js'
import {OBJECT_STAGE,objectProject} from './objectModel.js'

const sources={meshy:'Meshy',tripo:'Tripo',local:'Forma'}
const modelName=({provider,stage})=>sources[provider]+' '+(stage===OBJECT_STAGE?'object':stage===3?'body':'head')
export function attachGenerated(project,{provider,stage,asset,bodySettings,original,cleanup}){
 const kind=stage===OBJECT_STAGE?'Prop':stage===3?'Body':sources[provider]
 const variant=provider==='local'&&bodySettings?.detail
 const name=modelName({provider,stage})+(['game','portrait'].includes(variant)?' '+variant:'')
 const part={key:asset.key,size:asset.size,name:name+(original?' clean ':' ')+asset.key.slice(0,8)+'.glb',
  kind,generatedBy:provider,type:'glb',stage,enabled:true,
  ...(original?{originalKey:original.key,cleanup}:{}),
  ...(bodySettings?{bodySettings}:{}),
  position:[0,0,0],rotation:[0,0,0],scale:1}
 // Leave prior bodies available for comparison, with one visible by default.
 const files=setPart(project,part).map(f=>stage===3&&f.kind==='Body'&&f.key!==part.key&&isMesh(f)?{...f,enabled:false}:f)
 if(original&&!files.some(f=>f.key===original.key)){
  const raw={...part,key:original.key,size:original.size,enabled:false,name:name+' original '+original.key.slice(0,8)+'.glb'}
  delete raw.originalKey
  delete raw.cleanup
  files.push(raw)
 }
 return {files,active:part.key,stage}
}

export function uniqueName(projects,base){
 const names=new Set(projects.map(p=>p.name.toLowerCase()))
 let name=base,i=2
 while(names.has(name.toLowerCase()))name=base+' '+i++
 return name
}

export function newAssembly(projects,job){
 const name=uniqueName(projects,modelName(job))
 const project=job.stage===OBJECT_STAGE?objectProject(name):character(name)
 return {...project,...attachGenerated(project,job)}
}

export function walkingProject(projects,source,file,asset){
 const project=character(uniqueName(projects,source.name.slice(0,52)+' walk'))
 const {files,active}=attachGenerated(project,{provider:'local',stage:3,bodySettings:file.bodySettings,asset})
 const native=asset.rigSource==='brandon'
 const body={...files[0],name:native?'Brandon walk.glb':'Forma Walk.glb',walkCycle:true,
  ...(native?{rigSource:'brandon',rigFile:asset.rigFile}:{})}
 return {...project,files:[body],active,stage:5}
}
