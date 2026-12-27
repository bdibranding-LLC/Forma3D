import {setPart} from './model.js'

export function importKind(file){
 if(file.type!=='glb'||file.generatedBy||file.originalKey||file.walkCycle||file.videoMotion||
    ['Pendant','Piercing'].includes(file.kind))return null
 if(file.kind==='Prop')return 'prop'
 if(file.stage===1)return 'head'
 if(file.kind==='Body'||file.stage===3&&file.kind==='3D model')return 'character'
 return 'part'
}

// An edited import keeps its placement, material edits and role when a
// cleanup copy becomes visible. The underlying source stays selectable.
export function attachImport(project,original,copy){
 if(!copy)return {files:setPart(project,original),active:original.key}
 const existing=project.files.find(f=>f.key===original.key)
 const source=existing??original
 const name=source.name.replace(/\.glb$/i,'')+' (clean).glb'
 const part={...source,key:copy.asset.key,size:copy.asset.size,name,
  cleanup:copy.cleanup,originalKey:source.key,enabled:true}
 if(source.objectEdits?.materials){
  const {materials,...edits}=source.objectEdits
  for(const [slot,value] of Object.entries(materials)){
   const target=copy.materialMap?.[slot]
   if(Number.isInteger(target))(edits.materials??={})[target]=value
  }
  if(Object.keys(edits).length)part.objectEdits=edits
  else delete part.objectEdits
 }
 const files=setPart(project,part)
 if(!existing)files.push({...source,enabled:false})
 return {files,active:part.key}
}

// Files whose triangle count can be reduced in the editor.
export function reducible(file){
 return file.type==='glb'&&!file.walkCycle&&!file.videoMotion&&!['Pendant','Piercing'].includes(file.kind)
}

// A reduced copy replaces the file it was made from on screen. The source
// stays in the project as the alternate version, like a cleanup copy.
export function attachReduced(project,source,asset){
 const current=project.files.find(f=>f.key===source.key)??source
 const {cleanup,...rest}=current
 const name=current.name.replace(/\.glb$/i,'').replace(/ \(reduced\)$/,'').slice(0,226)+' (reduced).glb'
 const part={...rest,key:asset.key,size:asset.size,name,originalKey:current.originalKey||current.key,enabled:true}
 return {files:setPart(project,part),active:part.key}
}
