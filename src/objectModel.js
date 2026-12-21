import {character,isMesh,isPhoto,setPart} from './model.js'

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

export function editMaterial(project,key,index,patch){
 const file=project.files.find(file=>file.key===key)
 const materials={...file?.objectEdits?.materials}
 const edit=patch?{...materials[index],...patch}:{}
 for(const field of Object.keys(edit))if(edit[field]===undefined)delete edit[field]
 if(Object.keys(edit).length)materials[index]=edit
 else delete materials[index]
 return editObject(project,key,{materials:Object.keys(materials).length?materials:undefined})
}

export function addTexturedCopy(project,key,asset){
 const source=project.files.find(file=>file.key===key)
 if(!source||source.kind!=='Prop'||source.type!=='glb')return {}
 const name=source.name.replace(/\.glb$/i,'').slice(0,226)+' (textured).glb'
 const copy={...source,name,key:asset.key,size:asset.size,enabled:true,originalKey:source.originalKey||key}
 return {files:setPart(project,copy),active:asset.key}
}

export function objectArchive({id,name,source,mode,stage,active,files,lighting,brief,budget,costs,photoAlignment}){
 return {id,name,source,mode,stage,active,files,lighting,brief,budget,costs,photoAlignment}
}
