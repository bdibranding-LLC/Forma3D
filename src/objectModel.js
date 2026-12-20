import {character,isMesh,isPhoto} from './model.js'

// Keep object assets in the existing prop slot for import and Blender compatibility.
// Legacy character projects using that slot remain character projects.
export const OBJECT_STAGE=4
export function objectProject(name){
 return {...character(name),mode:'object',stage:OBJECT_STAGE}
}

export function objectFileKind(name){
 const file={type:name.split('.').pop().toLowerCase()}
 return isMesh(file)?'Prop':isPhoto(file)?'Reference':null
}

export function editObject(project,key,patch){
 return {files:project.files.map(file=>{
  if(file.key!==key||file.kind!=='Prop')return file
  const {objectEdits,...original}=file
  const next={...objectEdits,...patch}
  for(const field of Object.keys(next))if(next[field]===undefined)delete next[field]
  return Object.keys(next).length?{...original,objectEdits:next}:original
 })}
}

export function objectArchive({id,name,source,mode,stage,active,files,lighting,brief,budget,costs,photoAlignment}){
 return {id,name,source,mode,stage,active,files,lighting,brief,budget,costs,photoAlignment}
}
