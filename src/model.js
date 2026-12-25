import {editedLine} from './hairline.js'
import {beardStyle} from './beardStyles.js'
import {hiddenTop} from './wardrobe.js'
import {activeWristwear} from './wristwear.js'
import {activeRings} from './rings.js'
import {scanLoop,scanName} from './scanPerformance.js'
export const steps=[
  {title:'Concept art',time:211,hint:'Start with consistent body views and a separate head sheet.',tasks:['Front, side and back in one A-pose','Hair-free front and profile of the head']},
  {title:'Head sculpt',time:291,hint:'Compare high-poly heads from the same reference. Keep one visible for assembly.',tasks:['Compare the jaw, ears and silhouette','Choose the source for Mesh to MetaHuman']},
  {title:'Appearance',time:362,hint:'Choose a skin tone, hairstyle and facial hair.',tasks:['Review hair and brow placement','Check face texture and expressions']},
  {title:'Body & outfit',time:613,hint:'Fit each piece to the same A-pose. Keep the garments separate.',tasks:['Check proportions against the base rig','Inspect seams, elbows and topology']},
  {title:'Rig & physics',time:940,hint:'Review the assembled character in Blender or Unreal.',tasks:['Solve the face with Mesh to MetaHuman','Inspect skin weights and joint bends','Pair the cloth render mesh with a lighter simulation mesh','Test accessory collisions during turns']},
  {title:'Animation',time:1254,hint:'Choose a motion and compare it with your reference.',tasks:['Check foot contact, stops and pivots','Retarget and bake the selected take','Review spacing and transitions at game speed']},
  {title:'Environment',time:2055,hint:'Review the character in context. Check roughness and lighting from the gameplay camera.',tasks:['Inspect PBR maps and reflections','Test the silhouette in the final lighting']},
  {title:'Unreal review',time:2453,hint:'Run the final checks in Unreal Engine and record the result here.',tasks:['Check skeleton, face rig and LODs','Test locomotion and cloth in play mode','Measure frame time and review the budget']}
]
export const hairStyles=[[1,'Swept'],[2,'Wavy'],[3,'Studio long'],[4,'Short'],[0,'Bald']]
export const chapter=t=>'https://www.youtube.com/watch?v=1am17rLoeIk&t='+t+'s'
export const clock=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
export const isMesh=f=>['obj','glb'].includes(f.type)
export const isVideo=f=>['mp4','webm'].includes(f.type)
export const isPhoto=f=>['jpeg','jpg','png','webp'].includes(f.type)
export function missingAsset(p,assets){
 if(p.source==='brandon'&&!assets.template)return 'Brandon template'
 if(!assets.hair&&(typeof p.hair==='string'||editedLine(p)))return 'hair library'
 return null
}
export function motionSources(p,assets){
 const options=[]
 if(p.source==='brandon'){
  if(assets.moves)options.push(['rig','Rig preview'])
  if(assets.reel)options.push(['reel','Studio reel · v47'])
 }else{
  const walks=p.files.filter(f=>f.enabled&&f.type==='glb'&&f.kind==='Body'&&f.walkCycle===true&&(f.generatedBy==='local'||f.armMotion||scanLoop(f)))
  for(const file of walks)options.push([file.key,scanLoop(file)?scanName(file):file.armMotion?file.name:walks.length===1?'Forma Walk':file.name])
 }
 return options.concat(p.files.filter(isVideo).map(f=>[f.key,f.name]))
}
export const included=p=>p.files.filter(f=>isMesh(f)&&f.enabled&&!['Pendant','Piercing'].includes(f.kind)&&!hiddenTop(f))
export const isFootwear=(project,part)=>project.source==='brandon'&&part?.kind==='Footwear'&&isMesh(part)
export const isFittedShoe=(project,part)=>isFootwear(project,part)&&part.fitFeet!==false
export function garmentSlot(project,part){
 if(project.source!=='brandon'||!part||!isMesh(part))return null
 if(part.kind==='Top')return 'top'
 if(part.kind==='Trousers')return 'trousers'
 return null
}
export const isFittedGarment=(project,part)=>garmentSlot(project,part)!==null&&part.fitBody!==false
// Keep the original free-placement values intact, including on older uploads.
const zeroOffset=()=>({position:[0,0,0],rotation:[0,0,0],scale:1})
export const shoeOffset=part=>part.shoeFit??zeroOffset()
export const garmentOffset=part=>part.garmentFit??zeroOffset()
export const exportBeard=p=>p.source==='brandon'?beardStyle(p):undefined
export function exportParts(project){
 return included(project).map(part=>{
  if(isFittedShoe(project,part))return {...part,...shoeOffset(part),fitFeet:true}
  if(isFittedGarment(project,part))return {...part,...garmentOffset(part),fitBody:garmentSlot(project,part)}
  // The workspace stores a checkbox. Blender only receives a fitted slot.
  if('fitBody' in part){
   const {fitBody,...manual}=part
   return manual
  }
  return part
 })
}
function fittedSlot(project,part){
 if(isFittedShoe(project,part))return 'footwear'
 return part.fitBody===false?null:garmentSlot(project,part)
}
const offlineBody=f=>f.kind==='Body'&&f.generatedBy==='local'&&f.bodySettings&&!f.walkCycle&&!f.videoMotion
export function setPart(project,part){
 const head=part.enabled&&part.stage===1&&isMesh(part)
 const slot=part.enabled&&fittedSlot(project,part)
 const body=part.enabled&&offlineBody(part)
 const files=project.files.map(f=>{
  if(f.key===part.key)return part
  if(f.enabled&&body&&offlineBody(f))return {...f,enabled:false}
  // An original and its cleanup variants are alternate versions.
  if(f.enabled&&part.enabled&&(part.originalKey||f.originalKey)&&
   (f.originalKey||f.key)===(part.originalKey||part.key))return {...f,enabled:false}
  if(f.enabled&&((head&&f.stage===1&&isMesh(f))||(slot&&fittedSlot(project,f)===slot)))return {...f,enabled:false}
  return f
 })
 if(!files.includes(part))files.push(part)
 return files
}
// Older projects could have multiple fitted pieces visible in the same slot.
// Prefer the active item in its slot and the last enabled upload elsewhere.
function restoreSlot(project,slot){
 const choices=project.files.filter(f=>f.enabled&&fittedSlot(project,f)===slot)
 if(choices.length<2)return project
 const active=choices.find(f=>f.key===project.active)??choices.at(-1)
 return {...project,files:setPart(project,active)}
}
export const restoreFootwear=project=>restoreSlot(project,'footwear')
export const restoreOutfit=project=>['top','trousers'].reduce(restoreSlot,restoreFootwear(project))
export function initialView(p){
 if(p.mode==='scene'||p.mode==='environment')return '3D model'
 if(p.mode==='object')return p.files.some(f=>f.key===p.active&&isPhoto(f))?'Portrait':'3D model'
 // A blank project can receive a mesh from the viewport before leaving Concept art.
 if(p.stage===0&&p.source==='import'&&p.active&&included(p).some(f=>f.stage===0&&f.key===p.active))return '3D model'
 if(p.stage===5)return 'Motion'
 if([1,3,4].includes(p.stage))return '3D model'
 if(p.stage===2){
  if(typeof p.hair==='string'||p.source==='import'&&included(p).length)return '3D model'
  if(p.source==='brandon'&&(p.piercings?.some(item=>item.enabled)||activeWristwear(p).length||activeRings(p).length||p.relaxedLips||beardStyle(p)!=='full'||p.mustache===false||p.beardColor||p.sculpt||p.pose||p.lighting||p.hair&&(p.hairColor||editedLine(p))))return '3D model'
 }
 if(p.stage>=6){
  const file=p.files.find(f=>f.key===p.active)
  if(file&&isVideo(file))return 'Motion'
  if(file&&isMesh(file))return '3D model'
 }
 return 'Portrait'
}
export function character(name,source='import',example=false){
 return {id:crypto.randomUUID(),name,source,stage:example?2:0,done:example?[0,1]:[],hair:source==='brandon'?2:0,hairColor:null,hairlines:{},move:2,shirt:null,brief:'',files:[],notes:{},tasks:{},costs:{},budget:'',active:null}
}
export function reviewed(p){
 const i=p.stage
 return p.done.includes(i)?{...p,done:p.done.filter(n=>n!==i)}:{...p,done:[...p.done,i],stage:Math.min(7,i+1)}
}
export function promptFor(p){
 const base=p.name+(p.brief?' — '+p.brief:'')
 return base+'\n\n'+[
 'Create a consistent full-length character sheet in a neutral A-pose with front, side and rear views, matched scale, flat studio lighting and a clean background. Use simple fitted clothing. Make a separate neutral head sheet with front and profile views, no hair, ears visible, mouth closed.',
 'Using the same hair-free head views, create independent Tripo and Meshy high-poly drafts. Preserve facial proportions and ears. Export textured GLB files separately. Compare both from matched angles before selecting a head for Mesh to MetaHuman.',
 'Make a separate hair mesh for the selected head, respecting the hairline, parting and ears. Keep the face unchanged. Check three-quarter and profile views.',
 'Match the reference A-pose. Generate '+(p.partLabel||'each garment and accessory')+' as a separate textured GLB, aligned to the body origin in metres. Preserve clearances at joints. Keep each piece editable.',
 'Prepare a rigging review of the selected meshes. Solve the head in Mesh to MetaHuman, review the facial rig and LODs, check weights, and test cloth and accessory collisions against the motion set.',
 'Create a clear full-body reference take from the character sheet with a fixed camera. Include anticipation and recovery. Select the best take, block the motion on the target skeleton, correct ground contact, and compare the baked clip frame by frame.',
 'Prepare a simple environment concept with separated props and PBR materials. Review roughness, reflections and the character silhouette from the gameplay camera.',
 'Inspect the supplied character in a separate Unreal test project. Report skeletal mesh, rig, LODs, cloth, locomotion, facial animation and frame time. Keep unverified checks open.'
 ][p.stage]+(p.notes[p.stage]?'\nDirection: '+p.notes[p.stage]:'')
}
