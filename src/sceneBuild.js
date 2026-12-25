import {visibleInstances,validPlacement,sceneLimit} from './sceneModel.js'
import {included,exportParts,exportBeard} from './model.js'
import {supported} from './headLock.js'
import {displayPose} from './poses.js'
import {editedLine,getHairline} from './hairline.js'
import {hasGroom,parseHairColor} from './hairColor.js'
import {faceSettings} from './sculpt.js'
import {api,wearableSettings} from './storage.js'
import {environmentPreview,validEnvironment} from './environmentModel.js'
import {mixedLoopDuration,validSceneTime} from './renderSettings.js'
import {takeStart} from './takeTiming.js'
import {exportCameras} from './sceneCameras.js'
import {choreographyDuration,hasChoreography} from './choreography.js'
import {loopSeconds,scanLoop,performanceSeconds} from './scanPerformance.js'

// Video takes retain their own clock and shorter takes hold the last pose.
// A short loop repeats independently when a longer performance is present.
export function scenePlayback(p){
 let take=0,fps=12,walk=0,loopFps=30,spin=false,supported=true,scan=false
 for(const {project,motion} of visibleInstances(p)){
  if(motion){
   take=Math.max(take,takeStart(motion)+(motion.duration??0))
   fps=Math.max(fps,motion.fps??0)
   supported=false
  }
  for(const part of included(project)){
   if(part.walkCycle){
    if(scanLoop(part)||part.armMotion)scan=true
    else walk=Math.max(walk,loopSeconds(part))
    if(part.rigSource!=='brandon')loopFps=60
    if(project.source!=='import'||typeof project.hair==='string'||part.kind!=='Body'||part.type!=='glb')supported=false
   }
   if(['x','y','z'].includes(part.objectEdits?.spin)){
    spin=true
    if(project.mode!=='object')supported=false
   }
  }
 }
 const staged=visibleInstances(p).some(hasChoreography)
 if(staged)supported=false
 // Keep the existing spin/walk clock. A portrait with a rotating prop
 // repeats after 24 seconds. Additional walks may wrap independently.
 const base=spin&&walk?mixedLoopDuration:spin?6:walk
 const loop=scan?Math.max(base,spin?24:performanceSeconds):base
 const duration=Math.max(take||loop,choreographyDuration(p.instances))
 return {duration,fps:take?fps:loopFps,supported:supported&&duration>0}
}

function buildAsset(p){
 if(p.mode==='environment'){
  if(!validEnvironment(p.environment))throw Error('Check the environment settings.')
  return {mode:'environment',source:'import',environment:p.environment}
 }
 if(p.mode==='scene'||!supported(p))throw Error('Check the selected character or object.')
 const {source,move,hair,hairFit,shirt}=p
 const parts=exportParts(p).map(({key,name,kind,position,rotation,scale,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits,walkCycle})=>
  ({key,name,kind,position,rotation,scale,fitFeet,fitBody,hiddenLayers,outfitColors,objectEdits,...(walkCycle?{walkCycle:true}:{})}))
 if(source==='import'&&!parts.length)throw Error('Check the visible meshes in '+p.name+'.')
 return {source,move:move??2,hair:hair??0,hairFit,shirt:shirt??null,parts,pose:displayPose(p)??undefined,
  hairColor:hasGroom(p)?parseHairColor(p.hairColor):null,hairline:editedLine(p)?getHairline(p):null,
  beard:exportBeard(p),...faceSettings(p),...wearableSettings(p)}
}
export function buildSceneInput(p,render){
 if(p.mode==='environment')p=environmentPreview(p)
 const items=visibleInstances(p)
 if(p.mode!=='scene'||!items.length)throw Error('Add at least one visible item to the scene.')
 if(items.some(hasChoreography))throw Error('Choose the Blender + Unreal scene package to bake staged animation, or export a scene video.')
 if(render?.sceneTime!==undefined){
  const {supported,duration}=scenePlayback(p)
  if(!supported||!validSceneTime(render.sceneTime)||render.sceneTime>duration)
   throw Error('Pause the scene on a supported frame before rendering.')
 }
 if(items.length>sceneLimit||items.filter(i=>i.project.source==='brandon'||typeof i.project.hair==='string').length>4)
  throw Error('A Blender export supports 32 items including up to four studio characters or library hairstyles.')
 const instances=items.map(({name,position,rotation,scale,project,motion})=>{
  if(!validPlacement({position,rotation,scale}))throw Error('Check placement of '+name+'.')
  const startSeconds=render?0:takeStart(motion)
  return {name,position,rotation,scale,project:buildAsset(project),...(startSeconds?{startSeconds}:{})}
 })
 if(instances.reduce((n,i)=>n+(i.project.parts?.length??1),0)>100)throw Error('Blender supports up to 100 imported meshes per scene.')
 const cameraViews=render?[]:exportCameras(p.cameraViews)
 return {mode:'scene',source:'import',name:p.name,instances,render,...(cameraViews.length?{cameraViews}:{})}
}
export async function buildScene(p,render,request=api){
 const input=buildSceneInput(p,render)
 const server=await request('health')
 if(!server.sceneMode||(!server.environmentMode&&input.instances.some(i=>i.project.mode==='environment'))||
    (!server.sceneTakeOffsets&&input.instances.some(i=>i.startSeconds))||
    (!server.sceneCameras&&input.cameraViews?.length))
  throw Error('Restart Forma3D with Launch Forma3D.cmd to export scenes.')
 return request('build','POST',input)
}
