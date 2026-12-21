import {Zip,ZipPassThrough,strToU8} from 'fflate'
import {Euler,MathUtils,Quaternion,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {validEnvironment} from './environmentModel.js'
import {environmentGLB} from './environmentExport.js'
import {included} from './model.js'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'
import {exportObjectGLB} from './objectExport.js'
import {applyOutfitColors,bindOutfitMaterials} from './outfitMaterials.js'
import {lightingFor} from './renderSettings.js'
import {sceneLimit,validPlacement,visibleInstances} from './sceneModel.js'
import {activeScope,assetURL} from './workspaceSession.js'

const validId=id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(id)
const transform=({position=[0,0,0],rotation=[0,0,0],scale=1}={})=>({position,rotation,scale})
const local=project=>project?.source==='import'&&!project.files?.some(f=>f.enabled&&f.rigSource==='brandon')
const isModel=file=>typeof file.key==='string'&&/^[a-f0-9-]{36}\.(glb|obj)$/.test(file.key)&&file.key.endsWith('.'+file.type)
const orientation=placement=>new Quaternion().setFromEuler(new Euler(...placement.rotation.map(MathUtils.degToRad),'XYZ'))

// Keep the original hierarchy for round trips. Also supply decomposed UE world
// transforms, assuming the importer converts each GLB to this same basis.
// The reflection reverses the sign of the quaternion's vector part.
function unrealWorld(parent,child){
 const q=orientation(parent)
 const v=new Vector3().fromArray(child.position).multiplyScalar(parent.scale)
   .applyQuaternion(q).add(new Vector3().fromArray(parent.position))
 q.multiply(orientation(child))
 return {position:[100*v.z,-100*v.x,100*v.y],quaternion:[-q.z,q.x,-q.y,q.w],scale:parent.scale*child.scale}
}

function plan(scene){
 if(scene.mode!=='scene'||!validId(scene.id)||!Array.isArray(scene.instances)||scene.instances.length>sceneLimit)
  throw Error('Choose a saved scene.')
 const items=visibleInstances(scene)
 if(!items.length)throw Error('Show at least one scene item to export.')
 const ids=new Set(),privateIds=new Set()
 const entries=items.map((item,index)=>{
  const p=item.project
  const check=(condition,message)=>{
   if(!condition)throw Error('Item '+(index+1)+'. '+message)
  }
  check(validId(item.id)&&!ids.has(item.id)&&validId(item.sourceId)&&p?.id===item.sourceId&&validPlacement(item),
   'Check the source and placement before exporting.')
  ids.add(item.id)
  check(local(p)&&(!item.motion||local(item.motion.original))&&typeof p.hair!=='string',
   'Hide studio characters, studio hair and their animated copies before exporting.')
  if(p.mode==='environment'){
   check(validEnvironment(p.environment),'Refresh this environment before exporting.')
   return {item,kind:p.environment.kind,parts:[{kind:p.environment.kind,recipe:p.environment}]}
  }
  const files=included(p)
  check(files.length&&files.every(isModel),'Use a visible local GLB or OBJ model.')
  check(files.every(f=>validPlacement(transform(f))),'Check the model transforms.')
  check(!files.some(f=>f.hiddenLayers?.length),'Restore hidden clothing layers or hide this character before exporting.')
  for(const f of files)privateIds.add(f.key.slice(0,8))
  if(p.mode==='object')return {item,kind:'prop',parts:[{kind:'prop',recipe:files}]}
  check(!p.mode||p.mode==='character','Hide unsupported scene items before exporting.')
  const parts=files.map(file=>{
   const kind=file.videoMotion?'take':file.walkCycle?'walk':'character'
   check(kind!=='take'||item.motion,'Refresh this video take before exporting.')
   return {kind,file,recipe:[file.key,file.kind,file.outfitColors]}
  })
  return {item,kind:'character',parts}
 })
 const label=(value,fallback)=>typeof value==='string'&&/^[\p{L}\p{N}\p{M} ._-]{1,100}$/u.test(value)&&
  ![...privateIds].some(id=>value.toLowerCase().includes(id))?value:fallback
 return {entries,label}
}

async function readAsset(key,signal){
 const response=await fetch(assetURL(key),{signal,mode:'same-origin',redirect:'error'})
 if(!response.ok)throw Error('Cannot open a character model. Check that its asset is still available.')
 return response.arrayBuffer()
}

// Preserve all skeletons, clips, bind matrices and morph tracks in place.
// Remove arbitrary exporter metadata but retain the face control labels.
function cleanCharacter(bytes,label){
 let parsed
 try{parsed=readMotionGLB(bytes)}
 catch{throw Error('Use a self-contained GLB with embedded images and geometry for each character.')}
 const {json,bin}=parsed
 const clean=JSON.parse(JSON.stringify(json,(key,value)=>{
  if(key==='extras'){
   if(Array.isArray(value?.targetNames))return {targetNames:value.targetNames.map((name,i)=>label(name,'Target '+i))}
   return undefined
  }
  if(key==='name')return label(value,undefined)
  if(key==='generator')return undefined
  return value
 }))
 return new Uint8Array(writeMotionGLB(clean,[bin],bin.length))
}

async function characterGLB(file,label,{read,signal,models}){
 if(file.type==='glb'&&!Object.keys(file.outfitColors??{}).length)
  return cleanCharacter(await read(file.key,signal),label)
 const {loadModel,disposeModel}=models??await import('./Scene.jsx')
 const group=await loadModel(file.key,signal)
 try{
  signal.throwIfAborted()
  bindOutfitMaterials(group,file)
  applyOutfitColors(group,file.outfitColors)
  const animations=group.children[0].animations??[]
  const bytes=await new GLTFExporter().parseAsync(group,{binary:true,animations})
  return cleanCharacter(bytes,label)
 }finally{disposeModel(group)}
}

async function describe(bytes,kind){
 const {json}=readMotionGLB(bytes.buffer)
 if(json.asset?.version!=='2.0'||!json.meshes?.length||!json.scenes?.[json.scene??0]?.nodes?.length)
  throw Error('A model has no usable mesh. Check the source project.')
 const rigged=!!json.skins?.length
 const animations=(json.animations??[]).map((clip,index)=>{
  const end=clip.samplers.reduce((time,s)=>Math.max(time,json.accessors[s.input]?.max?.[0]??0),0)
  return {index,name:clip.name||'Clip '+(index+1),...(end>0?{duration:end}:{})}
 })
 if((kind==='walk'||kind==='take')&&(!rigged||!animations.length))
  throw Error('Rebuild the animated character. Its rig or clip is missing.')
 const digest=await crypto.subtle.digest('SHA-256',bytes)
 const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 const id=kind+'-'+sha256.slice(0,32)
 const folder=['walk','take','character'].includes(kind)?'Characters':'Assets'
 return {id,file:folder+'/'+id+'.glb',kind,bytes:bytes.byteLength,sha256,rigged,animations}
}

export async function buildScenePackage(scene,{revision,signal=new AbortController().signal,
 models,read=readAsset,fps=30,onProgress=()=>{}}={}){
 const scope=activeScope
 const check=()=>{
  signal.throwIfAborted()
  if(scope!==activeScope)throw Error('The workspace changed. Reopen the scene before exporting.')
 }
 check()
 if(!validId(revision))throw Error('Save the scene before exporting.')
 const {entries,label}=plan(scene)
 const {preset,exposure}=lightingFor(scene)
 const manifest={
  schema:'forma3d/scene/1',name:label(scene.name,'Scene'),source:{projectId:scene.id,revision},
  units:'m',front:'+Z',up:'+Y',handedness:'right',rotationUnit:'degrees',rotationOrder:'XYZ',
  unreal:{units:'cm',front:'+X',up:'+Z',handedness:'left',axes:['+Z','-X','+Y'],quaternion:'xyzw'},
  lighting:{preset,exposure},assets:[],instances:[]
 }
 // Store one GLB at a time. Do not concatenate and deflate already packed
 // geometry and images on the UI thread, or keep every source array alive.
 const chunks=[],recipes=new Map(),assets=new Map()
 const zip=new Zip((error,chunk)=>{
  if(error)throw error
  chunks.push(new Blob([chunk]))
 })
 const add=(name,data)=>{
  const file=new ZipPassThrough(name)
  zip.add(file)
  file.push(data,true)
 }
 let total=0
 for(const [index,{item,kind,parts}] of entries.entries()){
  check()
  onProgress(index+1,entries.length)
  const name=label(item.name,'Item '+(index+1))
  const instance={id:item.id,sourceId:item.sourceId,name,kind,...transform(item),components:[]}
  for(const part of parts){
   check()
   const key=JSON.stringify([part.kind,part.recipe])
   let asset=recipes.get(key)
   if(!asset){
    const bytes=part.kind==='prop'?await exportObjectGLB(item.project,{profile:'unreal',fps,signal},models)
     :part.file?await characterGLB(part.file,label,{read,signal,models})
     :await environmentGLB(item.project.environment)
    check()
    asset=await describe(bytes,part.kind)
    check()
    if(!assets.has(asset.id)){
     total+=bytes.byteLength
     if(total>1024**3)throw Error('The scene package exceeds 1 GiB. Hide some items and export in sections.')
     assets.set(asset.id,asset)
     manifest.assets.push(asset)
     add(asset.file,bytes)
    }
    recipes.set(key,asset)
   }
   const localTransform=transform(part.file)
   const component={assetId:asset.id,...localTransform,unrealWorld:unrealWorld(item,localTransform)}
   if(part.file?.videoMotion&&Number.isFinite(item.motion.fps))component.captureFps=item.motion.fps
   instance.components.push(component)
  }
  manifest.instances.push(instance)
 }
 add('Scene.forma.json',strToU8(JSON.stringify(manifest,null,2)+'\n'))
 add('README.txt',strToU8([
  'Forma3D scene package • schema 1',
  'Extract this ZIP first. Import GLBs as assets. Scene.forma.json records the layout for an importer.',
  'The Unreal editor does not automatically place actors from this manifest.',
  'Each instance has a world transform. Component transforms are relative to that instance.',
  'Use metres, XYZ Euler degrees, +Y up and +Z forward. Keep internal GLB hierarchies intact.',
  'Or convert each GLB once to Unreal space (X,Y,Z) = (Z,-X,Y) in cm and apply only the',
  'component unrealWorld transform. It already includes its parent. Quaternions are XYZW.',
  'Lighting identifies the preview preset. Clips are embedded in their respective GLBs.',
  'No source videos, project history, generated collision or extra LOD files are included.'
 ].join('\r\n')))
 zip.end()
 return {blob:new Blob(chunks,{type:'application/zip'}),manifest}
}
