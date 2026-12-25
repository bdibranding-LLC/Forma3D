import {character,isMesh} from './model.js'
import {scanName} from './scanPerformance.js'
import {armSettings} from './slatePoses.js'
import {uniqueName} from './generatedModel.js'

const studio=Object.freeze({studio:true,key:'studio'})
export function armTarget(project){
 if(!project||['scene','object','environment'].includes(project.mode))return
 if(project.source==='brandon')return studio
 const bodies=project.files.filter(f=>f.enabled&&f.kind==='Body'&&isMesh(f)&&!f.videoMotion)
 const file=bodies.find(f=>f.key===project.active)??bodies[0]
 if(!scanName(file))return file
}

export const nativeWalker=file=>file?.rigSource==='brandon'||file?.nativeWalk===true
export const localWalker=file=>file?.generatedBy==='local'&&!!file.bodySettings&&!file.rigSource

function motionFile(file,asset,value){
 const armMotion=armSettings(value)
 if(!armMotion||armMotion.body==='walk'&&!localWalker(file)||armMotion.body==='native'&&!nativeWalker(file))throw Error('Check the arm performance.')
 const next={...asset,armMotion,walkCycle:true,enabled:true,name:'Forma Performance.glb',
  type:'glb',stage:3,kind:'Body',position:[0,0,0],rotation:[0,0,0],scale:1}
 if(!file.studio){
  for(const k of ['position','rotation','scale','outfitColors','hiddenLayers','topLayers']){
   if(file[k]!=null)next[k]=file[k]
  }
  if(nativeWalker(file))next.nativeWalk=true
  if(localWalker(file))Object.assign(next,{generatedBy:'local',bodySettings:file.bodySettings})
 }
 return next
}

// The original editable character, clothing and any native rig remain
// separate. A performance is a self-contained snapshot with its own skin.
export function armProject(projects,source,file,asset,value){
 const project=character(uniqueName(projects,source.name.slice(0,44)+' performance'))
 return {...project,lighting:source.lighting,stage:5,active:asset.key,files:[motionFile(file,asset,value)]}
}

export function updateArms(project,itemId,oldKey,asset,value){
 const item=itemId?project.instances.find(i=>i.id===itemId):null
 const source=itemId?item?.project:project
 const file=armTarget(source)
 if(!file||file.key!==oldKey||item?.motion)return {}
 const body=motionFile(file,asset,value)
 const files=file.studio?[body]:source.files.map(f=>f===file?body:f)
 const patch={files,stage:5,active:asset.key}
 if(!itemId)return patch
 const base=file.studio?{id:source.id,name:source.name,source:'import',hair:0,move:2}:source
 const next={...item,project:{...base,...patch}}
 return {instances:project.instances.map(i=>i===item?next:i)}
}
