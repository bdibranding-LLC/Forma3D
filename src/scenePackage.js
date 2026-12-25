import {Zip,ZipPassThrough,strToU8} from 'fflate'
import {Euler,MathUtils,Quaternion,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {animationSupport,supportsMotion} from './animationSupport.js'
import {environmentGLB} from './environmentExport.js'
import {applyGarmentDesign} from './garmentDesign.js'
import {included} from './model.js'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'
import {exportObjectGLB} from './objectExport.js'
import {applyOutfitColors,bindOutfitMaterials} from './outfitMaterials.js'
import {lightingFor} from './renderSettings.js'
import {visibleInstances} from './sceneModel.js'
import {exportCameras,unrealCamera} from './sceneCameras.js'
import {lensFov} from './directorCamera.js'
import {cameraCuts,directorFPS} from './director.js'
import {atmosphereRecord,outdoorDefaults} from './atmosphereSettings.js'
import {movieFrames,movieUpload} from './cyclesMovie.js'
import {needsSceneBake,scenePackageBlockers,validPackageId as validId,packageTransform as transform} from './scenePackageChecks.js'
import {activeScope,assetURL} from './workspaceSession.js'
import {takeStart,validTakeTiming} from './takeTiming.js'

const orientation=placement=>new Quaternion().setFromEuler(new Euler(...placement.rotation.map(MathUtils.degToRad),'XYZ'))
const garmentDesign=file=>['Top','Trousers'].includes(file.kind)?file.design:undefined

// Vite embeds the exact worker source. The Node package builder reads the
// same file directly so both ZIPs always carry one version of the importer.
async function importerSource(blender=false){
 const read=async name=>{
  const fs='node:fs/promises',source='../worker/'+name+'.py'
  return (await import(/* @vite-ignore */fs)).readFile(new URL(/* @vite-ignore */source,import.meta.url),'utf8')
 }
 if(!blender)return import.meta.env?(await import('../worker/import_forma.py?raw')).default:read('import_forma')
 // Keep the exported Blender script self-contained. Embed only shipped
 // modules, never module names or source code from an editable project.
 const [source,skin,look]=await Promise.all(import.meta.env?[
  import('../worker/import_blender.py?raw').then(m=>m.default),
  import('../worker/portrait_skin.py?raw').then(m=>m.default),
  import('../worker/cycles_look.py?raw').then(m=>m.default)
 ]:['import_blender','portrait_skin','cycles_look'].map(read))
 const embed=code=>code.trim().replaceAll('\n','\n    ')
 return source.replace('from portrait_skin import refine',()=>embed(skin))
  .replace('from cycles_look import apply_look',()=>embed(look))
}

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

function plan(scene,localRender){
 const blockers=scenePackageBlockers(scene,'en',localRender)
 if(blockers.length)throw Error(blockers.map(({name,reasons})=>(name?name+' · ':'')+reasons.join(' ')).join('\n'))
 const privateIds=new Set()
 const entries=visibleInstances(scene).map(item=>{
  const p=item.project
  if(p.mode==='environment'){
   return {item,kind:p.environment.kind,parts:[{kind:p.environment.kind,recipe:p.environment}]}
  }
  const files=included(p)
  for(const f of files)privateIds.add(f.key.slice(0,8))
  if(p.mode==='object')return {item,kind:'prop',parts:[{kind:'prop',recipe:files}]}
  const parts=files.map(file=>{
   const kind=file.videoMotion?'take':file.walkCycle?'walk':'character'
   return {kind,file,recipe:[file.key,file.kind,file.outfitColors,garmentDesign(file)]}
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
   const markers={}
   // Retain only the version marker needed to safely reclaim an old
   // generated clip during baking. The binary layout is checked again.
   if(value?.formaMotionTail===1||value?.formaMotionTail===2)markers.formaMotionTail=value.formaMotionTail
   if(value?.formaAtlas===1)markers.formaAtlas=1
   if(value?.formaLipSurface===1)markers.formaLipSurface=1
   if(value?.formaNasalCavity===1)markers.formaNasalCavity=1
   if(value?.formaOptics==='eye-v1')markers.formaOptics='eye-v1'
   if(['skin-v1','lip-v1','scan-v1'].includes(value?.formaPortrait))markers.formaPortrait=value.formaPortrait
   if([true,'locks-v2'].includes(value?.formaHair))markers.formaHair=value.formaHair
   if(typeof value?.clothFabric==='string'&&/^[a-z]{1,24}$/i.test(value.clothFabric))markers.clothFabric=value.clothFabric
   for(const key of ['formaFilmMoisture','formaFilmFiber'])if(Number.isFinite(value?.[key])&&value[key]>0)markers[key]=value[key]
   return Object.keys(markers).length?markers:undefined
  }
  if(key==='name')return label(value,undefined)
  if(key==='generator')return undefined
  return value
 }))
 return new Uint8Array(writeMotionGLB(clean,[bin],bin.length))
}

async function characterGLB(file,label,{read,signal,models}){
 if(file.type==='glb'&&!Object.keys(file.outfitColors??{}).length&&!garmentDesign(file))
  return cleanCharacter(await read(file.key,signal),label)
 const {loadModel,disposeModel}=models??await import('./Scene.jsx')
 const group=await loadModel(file.key,signal)
 try{
  signal.throwIfAborted()
  bindOutfitMaterials(group,file)
  applyOutfitColors(group,file.outfitColors)
  if(garmentDesign(file))applyGarmentDesign(group,file)
  const animations=group.children[0].animations??[]
  const bytes=await new GLTFExporter().parseAsync(group,{binary:true,animations})
  return cleanCharacter(bytes,label)
 }finally{disposeModel(group)}
}

async function describe(bytes,kind){
 const {json}=readMotionGLB(bytes.buffer)
 if(json.asset?.version!=='2.0'||!json.meshes?.length||!json.scenes?.[json.scene??0]?.nodes?.length)
  throw Error('A model has no usable mesh. Check the source project.')
 const support=animationSupport(json)
 const {rigged}=support
 if((kind==='walk'||kind==='take')&&!supportsMotion(kind,support))
  throw Error(kind==='walk'?'Rebuild the walk. Its rig or clip is missing.':'Rebuild the take with a skeleton or animated blendshapes.')
 const animations=(json.animations??[]).map((clip,index)=>{
  const end=clip.samplers.reduce((time,s)=>Math.max(time,json.accessors[s.input]?.max?.[0]??0),0)
  return {index,name:clip.name||'Clip '+(index+1),...(end>0?{duration:end}:{})}
 })
 const digest=await crypto.subtle.digest('SHA-256',bytes)
 const sha256=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('')
 const id=kind+'-'+sha256.slice(0,32)
 const folder=['walk','take','character'].includes(kind)?'Characters':'Assets'
 return {id,file:folder+'/'+id+'.glb',kind,bytes:bytes.byteLength,sha256,rigged,animations}
}

export async function buildScenePackage(scene,{revision,signal=new AbortController().signal,
 models,read=readAsset,fps=30,onProgress=()=>{},onSample=()=>{},onPrepare=()=>{},bake,includeClips=true,bakeAnimation=false,cycles=null}={}){
 const scope=activeScope
 const check=()=>{
  signal.throwIfAborted()
  if(scope!==activeScope)throw Error('The workspace changed. Reopen the scene before exporting.')
 }
 check()
 if(!validId(revision))throw Error('Save the scene before exporting.')
 const {entries,label}=plan(scene,!!cycles)
 const {preset,exposure}=lightingFor(scene)
 const optics=scene.atmosphere?.cinema
 const cameraViews=exportCameras(scene.cameraViews).map(v=>unrealCamera(
  optics?.enabled&&optics.lens?{...v,fov:lensFov(optics.lens)}:v))
 const cuts=cameraCuts(scene)
 if(cuts.length!==(scene.director?.shots?.length??0))throw Error('Check the Director shots and their saved cameras.')
 // With no Director shots the first saved view still receives cinema
 // lens settings, handheld movement and the animated weather clock.
 if(cycles&&!cuts.length&&cameraViews.length){
  cuts.push({cameraId:cameraViews[0].id,startSeconds:0,endSeconds:movieFrames(scene)/directorFPS(scene),
   move:'cut',focus:0,aperture:0})
 }
 const manifest={
  schema:'forma3d/scene/1',name:label(scene.name,'Scene'),source:{projectId:scene.id,revision},
  units:'m',front:'+Z',up:'+Y',handedness:'right',rotationUnit:'degrees',rotationOrder:'XYZ',
  unreal:{units:'cm',front:'+X',up:'+Z',handedness:'left',axes:['+Z','-X','+Y'],quaternion:'xyzw'},
  lighting:{preset,exposure},atmosphere:atmosphereRecord(scene.atmosphere??outdoorDefaults),
  ...(cameraViews.length?{cameraViews}:{}),fps:directorFPS(scene),
  ...(cuts.length?{cameraCuts:cuts,durationSeconds:cuts.at(-1).endSeconds}:{}),assets:[],instances:[]
 }
 // Add one GLB at a time. Only the staged sampling pass needs to cache
 // unmodified source bytes until its final placement is encoded.
 const chunks=[],recipes=new Map(),assets=new Map()
 const zip=new Zip((error,chunk)=>{
  if(error)throw error
  chunks.push(new Blob([chunk]))
 })
 const add=(name,data)=>{
  if(cycles){chunks.push(new Blob([data]));return}
  const file=new ZipPassThrough(name)
  zip.add(file)
  file.push(data,true)
 }
 const staged=!!cycles||bakeAnimation||needsSceneBake(scene)
 const sources=new Map()
 const remaining=new Map()
 const recipe=part=>JSON.stringify([part.kind,part.recipe])
 if(staged)for(const {parts} of entries)for(const part of parts){
  const id=recipe(part)
  remaining.set(id,(remaining.get(id)??0)+1)
 }
 async function bytesFor(item,part){
  const key=recipe(part)
  if(sources.has(key))return sources.get(key)
  let bytes=part.kind==='prop'?await exportObjectGLB(item.project,{profile:'unreal',fps,includeClips,signal},models)
   :part.file?await characterGLB(part.file,label,{read,signal,models})
   :await environmentGLB(item.project.environment)
  check()
  if(bake&&!part.file){
   bytes=await bake(bytes,signal)
   check()
  }
  if(staged&&item.project.mode!=='environment')sources.set(key,bytes)
  return bytes
 }
 if(staged){
  const {bakeScene}=await import('./sceneBake.js')
  await bakeScene(scene,entries,manifest,{bytesFor,read,signal,check,onSample,onPrepare})
 }
 let total=0
 for(const [index,{item,kind,parts}] of entries.entries()){
  check()
  onProgress(index+1,entries.length)
  const name=label(item.name,'Item '+(index+1))
  const instance={id:item.id,sourceId:item.sourceId,name,kind,...transform(item),components:[]}
  for(const part of parts){
   check()
   const sourceKey=recipe(part),key=part.encode?part:sourceKey
   let asset=recipes.get(key)
   if(!asset){
    const source=await bytesFor(item,part)
    const bytes=part.encode?part.encode(source):source
    delete part.encode
    asset=await describe(bytes,part.kind)
    check()
    if(!assets.has(asset.id)){
     total+=bytes.byteLength
     if(total>1024**3)throw Error('The scene package exceeds 1 GiB. Hide some items and export in sections.')
     assets.set(asset.id,asset)
     manifest.assets.push(asset)
     add(asset.file,bytes)
    }
    if(key===sourceKey)recipes.set(key,asset)
   }
   if(staged){
    remaining.set(sourceKey,remaining.get(sourceKey)-1)
    if(!remaining.get(sourceKey))sources.delete(sourceKey)
   }
   const localTransform=transform(part.file)
   const component={assetId:asset.id,...localTransform,unrealWorld:unrealWorld(item,localTransform)}
   if(part.worldKeys)component.worldKeys=part.worldKeys
   if(part.guides)component.guides=part.guides
   if(staged&&asset.animations.length){
    component.startSeconds=0
    component.durationSeconds=manifest.durationSeconds
   }else if(part.file?.videoMotion){
    if(!validTakeTiming(item.motion))throw Error('Check the take timing.')
    if(Number.isFinite(item.motion.fps))component.captureFps=item.motion.fps
    component.startSeconds=takeStart(item.motion)
    component.durationSeconds=item.motion.duration??asset.animations[0]?.duration
    if(!Number.isFinite(component.durationSeconds)||component.durationSeconds<=0)throw Error('Check the take timing.')
    manifest.durationSeconds=Math.max(manifest.durationSeconds??0,component.startSeconds+component.durationSeconds)
   }
   instance.components.push(component)
  }
  manifest.instances.push(instance)
 }
 if(cycles)return movieUpload(manifest,chunks,cycles)
 add('ImportForma.py',strToU8(await importerSource()))
 add('ImportBlender.py',strToU8(await importerSource(true)))
 check()
 add('Scene.forma.json',strToU8(JSON.stringify(manifest,null,2)+'\n'))
 add('README.txt',strToU8([
  'Forma3D scene package • schema 1',
  'Extract the ZIP first. Only run scripts from a trusted export.',
  'Blender 5.2 • Open ImportBlender.py from the Scripting workspace and run it. Save the new scene as a .blend.',
  ...(staged?['Frame-by-frame animation • '+manifest.fps+' fps. Use the importer scripts for movement paths, interactions and camera cuts.',
   'A component worldKeys row stores position XYZ in metres then quaternion XYZW per frame. Camera rows append vertical FOV, focus distance and aperture.']:[]),
  'Unreal Engine 5.7 • Extract the entire ZIP. Use a saved level in a test project.',
  'Enable Python Editor Script Plugin, Editor Scripting Utilities, Sequencer Scripting and Interchange. Restart the editor.',
  'Choose Tools > Execute Python Script and run ImportForma.py from this folder.',
  'Read the Output Log for the asset folder and warnings.',
  'The importer places actors and cameras in the current level. Review them and save the level yourself.',
  'Rerun a new export of this project in the same level to refresh generated actors. Keep their Forma3D tags.',
  'Changed assets and sequences get their own folders. Older assets remain available.',
  'Scene materials come from Interchange. Check collisions, animation clips and the camera cut track after import.',
  'Garment fit and fabric roughness are baked into the GLBs. Blender reconstructs sampled cloth and hair spring guides as animated shape keys.',
  'Blender applies scene lighting and Cycles shading. Linked HDR files and source audio stay outside the ZIP.',
  'Each instance has a world transform. Component transforms are relative to that instance.',
  'Use metres, XYZ Euler degrees, +Y up and +Z forward. Keep internal GLB hierarchies intact.',
  'Or convert each GLB once to Unreal space (X,Y,Z) = (Z,-X,Y) in cm and apply only the',
  'component unrealWorld transform. It already includes its parent. Quaternions are XYZW.',
  ...(cameraViews.length?[
   'Each saved view in cameraViews uses a vertical fov in degrees and a width and height in pixels.',
   'In Unreal use its unrealWorld position in cm, XYZW quaternion and horizontalFov in degrees.',
   'Constrain the aspect ratio to width / height. Cameras face +X with +Z up in Unreal.'
  ]:[]),
  'Lighting identifies the preview preset. Clips are embedded in their respective GLBs.',
  'Start each take at its component startSeconds. Hold the first pose before that time',
  'and the last pose after its durationSeconds until the scene durationSeconds is reached.',
  'Source videos, project history and extra LOD files are excluded. Collision is configured in Unreal.'
 ].join('\r\n')))
 zip.end()
 return {blob:new Blob(chunks,{type:'application/zip'}),manifest}
}
