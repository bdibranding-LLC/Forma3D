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
 const s=(en,es)=>language==='es'?es:en
 if(scene?.mode!=='scene'||!validPackageId(scene.id)||!Array.isArray(scene.instances)||scene.instances.length>sceneLimit)
  return [{reasons:[s('Choose a saved scene.','Elige una escena guardada.')]}]
 const items=visibleInstances(scene)
 if(!items.length)return [{reasons:[s('Show at least one scene item to export.','Muestra al menos un elemento de la escena para exportar.')]}]
 const ids=new Set(),issues=[]
 for(const [index,item] of items.entries()){
  const p=item.project,reasons=[]
  if(!validChoreography(item))reasons.push(s('Check the motion layers, paths and interactions.','Revisa las capas, trayectorias e interacciones.'))
  else{
   const links=[item.attachment?.actorId,item.attachment?.transfer?.actorId,item.performance?.behavior?.targetId,
    ...(item.performance?.pairs??[]).map(pair=>pair.partnerId)]
   if(links.some(id=>id&&!items.some(other=>other.id===id)))
    reasons.push(s('Show the actor or target used by this interaction.','Muestra el personaje o el objetivo de esta interacción.'))
   if(!localRender&&item.performance?.clips?.some(c=>c.file.rigSource==='brandon'))
    reasons.push(s('Remove studio clips before exporting.','Quita las animaciones de estudio antes de exportar.'))
  }
  if(!validPackageId(item.id)||ids.has(item.id)||!validPackageId(item.sourceId)||p?.id!==item.sourceId||!validPlacement(item))
   reasons.push(s('Check the source and placement before exporting.','Revisa el origen y la posición antes de exportar.'))
  ids.add(item.id)
  // A baked Studio walk or motion take is already a standalone GLB on this
  // machine. It can supply local pixels, but cannot travel in a scene ZIP.
  if(localRender&&(p.source!=='import'||typeof p.hair==='string')){
   reasons.push(s('Record a motion take for this studio actor or use a local GLB. Hide library hair first.',
    'Graba una toma del personaje de estudio o usa un GLB local. Oculta primero el pelo de la biblioteca.'))
  }else if(!localRender&&(!local(p)||(item.motion&&!local(item.motion.original))||typeof p.hair==='string')){
   reasons.push(s('Hide studio characters, studio hair and their animated copies before exporting.',
    'Oculta los personajes de estudio, el pelo de estudio y sus copias animadas antes de exportar.'))
  }else if(p.mode==='environment'){
   if(!validEnvironment(p.environment))reasons.push(s('Refresh this environment before exporting.','Actualiza este entorno antes de exportar.'))
  }else{
   const files=Array.isArray(p.files)?included(p):[]
   if(!files.length||!files.every(isModel))
    reasons.push(s('Use a visible local GLB or OBJ model.','Usa un modelo GLB u OBJ local visible.'))
   if(!files.every(f=>validPlacement(packageTransform(f))))
    reasons.push(s('Check the model transforms.','Revisa las transformaciones del modelo.'))
   if(files.some(f=>f.hiddenLayers?.length))
    reasons.push(item.motion?
     s('Hide this take or record a new one on a copy with no hidden clothing layers.',
      'Oculta esta toma o graba otra con una copia sin capas de ropa ocultas.'):
     s('Restore hidden clothing layers in the source and refresh this copy, or hide this character.',
      'Restaura las capas de ropa ocultas en el original y actualiza esta copia, u oculta este personaje.'))
   if(p.mode&&p.mode!=='object'&&p.mode!=='character')
    reasons.push(s('Hide unsupported scene items before exporting.','Oculta los elementos no compatibles antes de exportar.'))
   if(p.mode!=='object'&&files.some(f=>f.videoMotion)){
    if(!item.motion)reasons.push(s('Refresh this video take before exporting.','Actualiza esta toma de vídeo antes de exportar.'))
    else if(!validTakeTiming(item.motion)||(item.motion.duration!=null&&(!Number.isFinite(item.motion.duration)||item.motion.duration<=0)))
     reasons.push(s('Check the take timing.','Revisa los tiempos de la toma.'))
   }
  }
  if(reasons.length)issues.push({id:item.id,name:item.name||s('Item ','Elemento ')+(index+1),reasons})
 }
 return issues
}
