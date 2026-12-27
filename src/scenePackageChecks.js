import {translator} from './locale.js'
import {validEnvironment} from './environmentModel.js'
import {included} from './model.js'
import {sceneLimit,validPlacement,visibleInstances} from './sceneModel.js'
import {validTakeTiming} from './takeTiming.js'
import {hasChoreography,validChoreography} from './choreography.js'

export const stagedMotion=scene=>visibleInstances(scene).some(hasChoreography)
export const needsSceneBake=scene=>stagedMotion(scene)||!!scene.director?.shots?.length

export const validPackageId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)
export const packageTransform=({position=[0,0,0],rotation=[0,0,0],scale=1}={})=>({position,rotation,scale})
const local=project=>project?.source==='import'&&!project.files?.some(f=>f.enabled&&f.rigSource==='brandon')
const isModel=file=>typeof file.key==='string'&&/^[a-f0-9-]{36}\.(glb|obj)$/.test(file.key)&&file.key.endsWith('.'+file.type)

// Share the placement checks with the packer. Opening the dialog never needs
// to read the GLBs or load the 3D exporters just to identify incompatible items.
export function scenePackageBlockers(scene,language='en',localRender=false){
 const s=translator(language)
 if(scene?.mode!=='scene'||!validPackageId(scene.id)||!Array.isArray(scene.instances)||scene.instances.length>sceneLimit)
  return [{reasons:[s('Choose a saved scene.')]}]
 const items=visibleInstances(scene)
 if(!items.length)return [{reasons:[s('Show at least one scene item to export.')]}]
 const ids=new Set(),issues=[]
 for(const [index,item] of items.entries()){
  const p=item.project,reasons=[]
  if(!validChoreography(item))reasons.push(s('Check the motion layers, paths and interactions.'))
  else{
   const links=[item.attachment?.actorId,item.attachment?.transfer?.actorId,item.performance?.behavior?.targetId,
    ...(item.performance?.pairs??[]).map(pair=>pair.partnerId)]
   if(links.some(id=>id&&!items.some(other=>other.id===id)))
    reasons.push(s('Show the actor or target used by this interaction.'))
   if(!localRender&&item.performance?.clips?.some(c=>c.file.rigSource==='brandon'))
    reasons.push(s('Remove studio clips before exporting.'))
  }
  if(!validPackageId(item.id)||ids.has(item.id)||!validPackageId(item.sourceId)||p?.id!==item.sourceId||!validPlacement(item))
   reasons.push(s('Check the source and placement before exporting.'))
  ids.add(item.id)
  // A baked Studio walk or motion take is already a standalone GLB on this
  // machine. It can supply local pixels, but cannot travel in a scene ZIP.
  if(localRender&&(p.source!=='import'||typeof p.hair==='string')){
   reasons.push(s('Record a motion take for this studio actor or use a local GLB. Hide library hair first.'))
  }else if(!localRender&&(!local(p)||(item.motion&&!local(item.motion.original))||typeof p.hair==='string')){
   reasons.push(s('Hide studio characters, studio hair and their animated copies before exporting.'))
  }else if(p.mode==='environment'){
   if(!validEnvironment(p.environment))reasons.push(s('Refresh this environment before exporting.'))
  }else{
   const files=Array.isArray(p.files)?included(p):[]
   if(!files.length||!files.every(isModel))
    reasons.push(s('Use a visible local GLB or OBJ model.'))
   if(!files.every(f=>validPlacement(packageTransform(f))))
    reasons.push(s('Check the model transforms.'))
   if(files.some(f=>f.hiddenLayers?.length))
    reasons.push(item.motion?
     s('Hide this take or record a new one on a copy with no hidden clothing layers.'):
     s('Restore hidden clothing layers in the source and refresh this copy, or hide this character.'))
   if(p.mode&&p.mode!=='object'&&p.mode!=='character')
    reasons.push(s('Hide unsupported scene items before exporting.'))
   if(p.mode!=='object'&&files.some(f=>f.videoMotion)){
    if(!item.motion)reasons.push(s('Refresh this video take before exporting.'))
    else if(!validTakeTiming(item.motion)||(item.motion.duration!=null&&(!Number.isFinite(item.motion.duration)||item.motion.duration<=0)))
     reasons.push(s('Check the take timing.'))
   }
  }
  if(reasons.length)issues.push({id:item.id,name:item.name||s('Item ')+(index+1),reasons})
 }
 return issues
}
