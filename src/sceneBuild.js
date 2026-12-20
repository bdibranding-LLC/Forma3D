import {visibleInstances,validPlacement,sceneLimit} from './sceneModel.js'
import {exportParts,exportBeard} from './model.js'
import {supported} from './headLock.js'
import {displayPose} from './poses.js'
import {editedLine,getHairline} from './hairline.js'
import {hasGroom,parseHairColor} from './hairColor.js'
import {faceSettings} from './sculpt.js'
import {api,wearableSettings} from './storage.js'
import {environmentPreview,validEnvironment} from './environmentModel.js'

function buildAsset(p){
 if(p.mode==='environment'){
  if(!validEnvironment(p.environment))throw Error('Check the environment settings.')
  return {mode:'environment',source:'import',environment:p.environment}
 }
 if(p.mode==='scene'||!supported(p))throw Error('Check the selected character or object.')
 const {source,move,hair,hairFit,shirt}=p
 const parts=exportParts(p).map(({key,name,kind,position,rotation,scale,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits})=>
  ({key,name,kind,position,rotation,scale,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits}))
 if(source==='import'&&!parts.length)throw Error('Check the visible meshes in '+p.name+'.')
 return {source,move:move??2,hair:hair??0,hairFit,shirt:shirt??null,parts,pose:displayPose(p)??undefined,
  hairColor:hasGroom(p)?parseHairColor(p.hairColor):null,hairline:editedLine(p)?getHairline(p):null,
  beard:exportBeard(p),...faceSettings(p),...wearableSettings(p)}
}
export function buildSceneInput(p,render){
 if(p.mode==='environment')p=environmentPreview(p)
 const items=visibleInstances(p)
 if(p.mode!=='scene'||!items.length)throw Error('Add at least one visible item to the scene.')
 if(items.length>sceneLimit||items.filter(i=>i.project.source==='brandon'||typeof i.project.hair==='string').length>4)
  throw Error('A Blender export supports 32 items including up to four studio characters or library hairstyles.')
 const instances=items.map(({name,position,rotation,scale,project})=>{
  if(!validPlacement({position,rotation,scale}))throw Error('Check placement of '+name+'.')
  return {name,position,rotation,scale,project:buildAsset(project)}
 })
 if(instances.reduce((n,i)=>n+(i.project.parts?.length??1),0)>100)throw Error('Blender supports up to 100 imported meshes per scene.')
 return {mode:'scene',source:'import',name:p.name,instances,render}
}
export async function buildScene(p,render,request=api){
 const input=buildSceneInput(p,render)
 const server=await request('health')
 if(!server.sceneMode||(!server.environmentMode&&input.instances.some(i=>i.project.mode==='environment')))
  throw Error('Restart Forma3D with Launch Forma3D.cmd to export scenes.')
 return request('build','POST',input)
}
