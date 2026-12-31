import http from 'node:http'
import {localMaterials,previewMaterial,bakeForGame} from './materialLibrary.mjs'
import {maxTileBytes} from '../src/localTiles.js'
import {ktx2ToPNG} from './ktx2.mjs'
import {tmpdir} from 'node:os'
import {validPose} from '../src/poses.js'
import {sceneLimit,validPlacement} from '../src/sceneModel.js'
import {validCameras,exportCameras} from '../src/sceneCameras.js'
import {validTakeStart} from '../src/takeTiming.js'
import {validEnvironment} from '../src/environmentModel.js'
import {withEnvironmentFiles} from './environment-files.mjs'
import {validNecklace,necklaceDefaults} from '../src/wardrobe.js'
import {validPiercings,piercingLimits} from '../src/piercings.js'
import {validWristwear} from '../src/wristwear.js'
import {validRings} from '../src/rings.js'
import {isBeardStyle} from '../src/beardStyles.js'
import {facialHairSettings} from '../src/facialHair.js'
import {validHairline,isAdjusted} from '../src/hairline.js'
import {validLighting,renderSizes,validSceneTime} from '../src/renderSettings.js'
import {randomUUID} from 'node:crypto'
import {writeFile,readFile,mkdir,stat,lstat,unlink,rm,mkdtemp,open} from 'node:fs/promises'
import {buildSpace,requireSpace} from './buildSpace.mjs'
import {prepareMovie,renderMovie} from './cyclesMovie.mjs'
import {createPreferences} from './preferences.mjs'
import {bridgeRoute,editorAccess} from './editorAccess.mjs'
import {storagePaths} from './runtime.mjs'
import {saveHandoff} from './gameHandoff.mjs'
import {unrealPortrait} from './unrealPortrait.mjs'
import {cinematicHead} from './cinematicHead.mjs'
import {cleanImport,cleanupPreview} from './modelCleanup.mjs'
import {importPortable} from './portable.mjs'
import {streamPortableAsset} from './portableExport.mjs'
import {openBackupCopy} from './startupRecovery.mjs'
import {inspectionCache} from './inspection.mjs'
import {glbMetadataLength,objValidator} from './portableStream.mjs'
import {packageLimit} from '../src/portableProject.js'
import {validMaterialOverrides} from '../src/objectMaterials.js'
import {validModifiers} from '../src/modifiers.js'
import {saveMcpHandoff} from './mcp-game.mjs'
import {renderGameAsset} from './renderGameAsset.mjs'
import {chooseLocalPath} from './picker.mjs'
import {studioLibrary,blenderExecutable,blenderEnvironment,blendersReady,warmBlenders} from './studio.mjs'
import {createGeneration,generationUploadLimit} from './generation.mjs'
import {createUpdateCheck,installed as installedVersion} from './updates.mjs'
import {createUpdater} from './updater.mjs'
import {inspectTrackingFolder,serveTrackingModel} from './tracking.mjs'
import {exportStem} from '../src/exportName.js'
import {validSculpt,sculptFor} from '../src/sculpt.js'
import {createReadStream,lstatSync,statSync} from 'node:fs'
import {basename,join,dirname,extname,isAbsolute,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
const root=fileURLToPath(new URL('../',import.meta.url))
const mime={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.obj':'text/plain','.glb':'model/gltf-binary','.mp4':'video/mp4','.webm':'video/webm','.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.json':'application/json','.svg':'image/svg+xml','.wasm':'application/wasm','.txt':'text/plain'}
const keyPattern=/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|mp4|webm|obj|glb)$/
const regularFile=path=>lstatSync(path,{throwIfNoEntry:false})?.isFile()
function demand(ok,message='Invalid request',status=400){if(!ok)throw Object.assign(new Error(message),{status})}
export function checkAsset(type,b,fileLength=b.length){
 const bad='Choose a valid PNG, JPEG, WebP, MP4, WebM, self-contained GLB or plain OBJ.'
 demand(b.length>=8,bad)
 if(type==='glb'){
  const n=glbMetadataLength(b,fileLength)
  demand(n<=b.length-20,'Truncated GLB.')
  const data=JSON.parse(b.toString('utf8',20,20+n))
  demand(!!data.meshes?.length&&[...(data.buffers||[]),...(data.images||[])].every(x=>!x.uri||/^data:/i.test(x.uri)),'Embed all geometry and textures in a single GLB file.')
  return data
 }else if(type==='obj'){
  objValidator().finish(b)
 }else demand(({png:b.readUInt32BE(0)===0x89504e47,jpg:b.readUInt16BE(0)===65496,jpeg:b.readUInt16BE(0)===65496,webp:b.toString('ascii',8,12)==='WEBP',mp4:b.toString('ascii',4,8)==='ftyp',webm:b.readUInt32BE(0)===0x1a45dfa3})[type]===true,bad)
}
async function saveWalkAsset(file,assets){
 const info=await lstat(file)
 demand(info.isFile()&&info.size>0&&info.size<=200*1024*1024,'Expected a walking GLB up to 200 MB.')
 const bytes=await readFile(file)
 demand(bytes.length===info.size,'The generated GLB changed during import.')
 const model=checkAsset('glb',bytes)
 demand(model.skins?.some(s=>s.joints?.length)&&model.animations?.some(a=>a.channels?.length&&a.samplers?.length),
  'The generated body is missing a rig or walk animation.')
 const key=randomUUID()+'.glb'
 await writeFile(join(assets,key),bytes,{flag:'wx'})
 await unlink(file).catch(()=>{})
 return {key,size:bytes.length}
}
async function body(req,max=4*1024*1024){
 const chunks=[];let size=0
 for await(const chunk of req){size+=chunk.length;demand(size<=max,'File exceeds the upload limit.',413);chunks.push(chunk)}
 return Buffer.concat(chunks)
}
// Only an ordinary .forma3d file within the import limit is passed on.
export function offeredFile(file){
 if(typeof file!=='string'||!isAbsolute(file)||!/\.forma3d$/i.test(file))return false
 const info=lstatSync(file,{throwIfNoEntry:false})
 return !!info&&info.isFile()&&info.size>0&&info.size<=256*1024*1024
}
async function readOffered(file){
 if(!offeredFile(file))return null
 return readFile(file).catch(()=>null)
}
function send(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
// Read the GLB directory and stream only its JSON chunk from the same handle.
// Keep large binary buffers and textures out of animation preflight.
async function streamGlbMetadata(res,path){
 const file=await open(path,'r')
 try{
  const info=await file.stat()
  const header=Buffer.alloc(20)
  const {bytesRead}=await file.read(header,0,20,0)
  demand(bytesRead===20,'Incomplete GLB header.')
  const length=glbMetadataLength(header,info.size)
  demand(length>0,'Missing GLB metadata.')
  if(res.destroyed)return await file.close()
  const input=file.createReadStream({start:20,end:19+length})
  input.on('error',()=>res.destroy())
  res.on('close',()=>input.destroy())
  res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store','Content-Length':length})
  input.pipe(res)
 }catch(error){
  await file.close()
  throw error
 }
}
// Build output with a content hash in its name never changes, so the browser
// may keep it. Every other file is revalidated: the access checks above still
// run on each request, and an unchanged file answers 304 without its bytes.
const hashedBuildFile=/^\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.[a-z0-9]+$/
async function stream(req,res,path,{immutable=false}={}){
 const info=await stat(path);demand(info.isFile(),'File not found',404)
 const size=info.size,etag='W/"'+size.toString(16)+'-'+Math.round(info.mtimeMs).toString(16)+'"'
 const headers={'Content-Type':mime[extname(path)]||'application/octet-stream','Accept-Ranges':'bytes',
  'Cache-Control':immutable?'private, max-age=31536000, immutable':'no-cache','ETag':etag}
 const known=String(req.headers['if-none-match']||'').split(',').map(tag=>tag.trim())
 if(known.includes(etag)||known.includes('*')){
  const {'Content-Type':_,'Accept-Ranges':__,...validators}=headers
  res.writeHead(304,validators)
  return res.end()
 }
 let start=0,end=size-1
 const ranged=req.headers['if-range']===undefined||req.headers['if-range']===etag
 const match=ranged&&/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
 if(match){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));demand(start<=end,'Invalid range',416);headers['Content-Range']='bytes '+start+'-'+end+'/'+size}
 res.writeHead(match?206:200,{...headers,'Content-Length':end-start+1})
 if(req.method==='HEAD')return res.end()
 const input=createReadStream(path,{start,end});input.on('error',()=>res.destroy());res.on('close',()=>input.destroy());input.pipe(res)
}
const validVector=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000)
let defaultRoots
export function checkHair({source,hair,hairFit,parts,hairColor=null,hairline=null},hairRoots=defaultRoots??=studioLibrary().hairRoots){
 const catalog=typeof hair==='string'&&hairRoots.has(hair)
 demand(['brandon','import'].includes(source)&&Array.isArray(parts)&&parts.length<=100&&(source==='brandon'||parts.length||catalog),'Choose a character, a hairstyle or a visible mesh.')
 demand(catalog||[0,1,2,3,4].includes(hair),'Choose an available hairstyle.')
 demand(hairColor===null||(typeof hairColor==='string'&&/^#[a-f0-9]{6}$/i.test(hairColor)),'Choose a six-digit hair color.')
 const tint=hairColor?.toLowerCase()??null
 demand(validHairline(hairline),'Check the hairline adjustments in millimeters.')
 const shape=hair&&isAdjusted(hairline)?{hairline}:{}
 if(source==='brandon')return {hair:catalog?hairRoots.get(hair):hair,hairColor:hair?tint:null,...shape}
 if(!catalog)return {hair:0,hairColor:null}
 const fit=hairFit??{position:[0,0,0],rotation:[0,0,0],scale:1}
 demand(validVector(fit.position)&&validVector(fit.rotation)&&Number.isFinite(fit.scale)&&fit.scale>0&&fit.scale<=10000,'Check the hair transforms.')
 return {hair,hairFit:fit,hairColor:tint,...shape}
}
export function checkBeard({source,beard='full',mustache,beardColor=null}){
 demand(isBeardStyle(beard),'Choose an available beard style.')
 demand(mustache===undefined||typeof mustache==='boolean','Choose a valid mustache setting.')
 demand(beardColor===null||(typeof beardColor==='string'&&/^#[a-f0-9]{6}$/i.test(beardColor)),'Choose a six-digit facial hair color.')
 return source==='brandon'?beard:undefined
}
export function checkRender(value,isScene=false){
 if(value===undefined)return undefined
 demand(validLighting(value),'Choose a lighting preset and an exposure between −2 and +2 EV.')
 const {preset,exposure,quality,width,height,camera}=value
 demand(typeof quality==='string'&&Object.hasOwn(renderSizes,quality)&&Number.isInteger(width)&&Number.isInteger(height)&&
  Math.min(width,height)>=96&&Math.max(width,height)===renderSizes[quality],'Check the render size.')
 const {position,quaternion,target,fov}=camera||{}
 demand(validVector(position)&&validVector(target)&&Math.hypot(...position.map((n,i)=>n-target[i]))>1e-7&&
  Array.isArray(quaternion)&&quaternion.length===4&&quaternion.every(Number.isFinite)&&
  Math.abs(Math.hypot(...quaternion)-1)<.0001&&Number.isFinite(fov)&&fov>=1&&fov<=150,'Check the render camera.')
 demand(value.pose===undefined||validPose(value.pose),'Choose an available body pose.')
 demand(value.sceneTime===undefined||(isScene&&validSceneTime(value.sceneTime)),'Check the scene time.')
 const pose=value.pose===undefined?{}:{pose:value.pose}
 const timing=value.sceneTime===undefined?{}:{sceneTime:value.sceneTime}
 return {preset,exposure,quality,width,height,camera:{position,quaternion,target,fov},...pose,...timing}
}
function runBlender(blender,env,job,dir,progress,signal,movie=false){
 return new Promise((ok,fail)=>{
  signal.throwIfAborted()
  const worker=join(root,'worker',movie?'cycles_movie.py':'build.py')
  const child=spawn(blender,['--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1','--python',worker,'--',job],{cwd:root,windowsHide:true,timeout:movie?86400000:900000,env:{...blenderEnvironment(),...env,TEMP:dir,TMP:dir}})
  let msg='',tail=''
  for(const pipe of [child.stdout,child.stderr])pipe.on('data',buf=>{
   msg=(msg+buf).slice(-2500)
   if(progress&&pipe===child.stdout){
    const lines=(tail+buf).split(/\r?\n/)
    tail=lines.pop().slice(-64)
    for(const line of lines){
     const stage=/^FORMA_STAGE (preparing|lighting|sampling)$/.exec(line)
     if(stage)progress(stage[1])
     const frame=movie&&/^FORMA_FRAME (\d+)$/.exec(line)
     if(frame)progress('sampling',Number(frame[1]))
    }
   }
  })
  // Do not advance the queue on abort until this specific process has closed.
  const stop=()=>child.kill('SIGKILL')
  signal.addEventListener('abort',stop,{once:true})
  let failure
  child.on('error',error=>{
   failure=error
   // Failed launches have no running process to wait for.
   if(!child.pid){signal.removeEventListener('abort',stop);fail(error)}
  })
  child.once('close',code=>{
   signal.removeEventListener('abort',stop)
   if(code===0)ok()
   else fail(failure??new Error(msg||'Blender stopped before saving.'))
  })
 })
}
function checkOutfitColors(colors,kind,fitFeet,fitBody){
 if(colors===undefined)return {}
 const error='Choose a six-digit outfit color for each clothing item.'
 demand(colors!==null&&typeof colors==='object'&&!Array.isArray(colors),error)
 const slot=fitFeet?'Footwear':fitBody==='top'?'Top':fitBody==='trousers'?'Trousers':kind
 const allowed=slot==='Footwear'?['shoes']:slot==='Trousers'?['pants']:slot==='Top'?['jacket','shirt']:[]
 const entries=Object.entries(colors)
 demand(entries.every(([key,value])=>allowed.includes(key)&&typeof value==='string'&&/^#[a-f0-9]{6}$/i.test(value)),error)
 return entries.length?{outfitColors:Object.fromEntries(entries)}:{}
}
function checkObjectEdits(edits,source,kind,type){
 if(edits===undefined)return {}
 demand(source==='import'&&kind==='Prop','Object edits require an imported prop.')
 demand(edits&&typeof edits==='object'&&!Array.isArray(edits),'Check the object edits.')
 const keys=Object.keys(edits)
 demand(keys.every(k=>['size','pivot','color','roughness','metalness','spin','materials','modifiers'].includes(k)),'Unknown object edit.')
 if(edits.modifiers!==undefined)demand(validModifiers(edits.modifiers),'Check the object modifiers.')
 if(edits.materials!==undefined)demand(type==='glb'&&validMaterialOverrides(edits.materials),'Check the GLB material settings.')
 const {size,pivot,color,spin}=edits
 if(size!==undefined)demand(validVector(size)&&size.every(n=>n>=.01&&n<=100),'Check the object stretch factors.')
 if(pivot!==undefined)demand(validVector(pivot)&&pivot.every(n=>Math.abs(n)<=10000),'Check the object pivot.')
 if(color!==undefined)demand(typeof color==='string'&&/^#[a-f0-9]{6}$/i.test(color),'Choose a six-digit object color.')
 for(const value of [edits.roughness,edits.metalness])
  if(value!==undefined)demand(Number.isFinite(value)&&value>=0&&value<=1,'Check the object material.')
 if(spin!==undefined)demand(['x','y','z'].includes(spin),'Choose an object rotation axis.')
 return keys.length?{objectEdits:edits}:{}
}
export function buildNecklaceJob(assets,source,value){
 if(value==null)return undefined
 demand(source==='brandon'&&validNecklace(value)&&value.enabled,'Check the necklace dimensions, colors and placement.')
 const settings=Object.fromEntries(Object.keys(necklaceDefaults).map(k=>[k,value[k]]))
 if(value.shape==='import'&&value.pendant){
  const file=join(assets,value.pendantKey)
  demand(keyPattern.test(value.pendantKey)&&regularFile(file),'The imported pendant is missing.')
  settings.pendantFile=file
 }
 return settings
}
export function buildRingJob(source,list){
 if(list==null)return undefined
 demand(source==='brandon'&&validRings(list),'Check the hand, finger, width and finish of each ring.')
 return list.filter(p=>p.enabled).map(({id,side,finger,style,enabled,metal,stone,width,roughness})=>
  ({id,side,finger,style,enabled,metal,stone,width,roughness}))
}
export function buildWristwearJob(source,list){
 if(list==null)return undefined
 demand(source==='brandon'&&validWristwear(list),'Check the wrist, style and finish of each watch or bracelet.')
 return list.filter(p=>p.enabled).map(({id,kind,side,style,enabled,metal,band,dial,roughness})=>
  ({id,kind,side,style,enabled,metal,band,dial,roughness}))
}
export function buildPiercingJob(assets,source,list){
 if(list==null)return undefined
 demand(source==='brandon'&&validPiercings(list)&&list.every(p=>p.enabled),'Check the piercing type, placement, finish and size.')
 return list.map(piece=>{
  const fields=['id','enabled','site','side','style','size','metal','stone','gem',...Object.keys(piercingLimits)]
  const job=Object.fromEntries(fields.map(k=>[k,piece[k]]))
  if(piece.style==='cross')job.drop=piece.drop
  if(piece.anchor){
   const {triangle,weights,side}=piece.anchor
   job.anchor={triangle,weights,side}
  }
  if(piece.style==='import'){
   const file=join(assets,piece.piercingKey)
   demand(keyPattern.test(piece.piercingKey)&&regularFile(file),'The imported piercing is missing.')
   demand(statSync(file).size<=10*1024**2,'Use a piercing mesh up to 10 MB.')
   job.piercingFile=file
   job.piercingKey=piece.piercingKey
  }
  return job
 })
}
export function buildParts(assets,source,parts){
 let shoes=false
 const garments=new Set()
 return parts.map(({key,position,rotation,scale,name,fitFeet,fitBody,kind,outfitColors,hiddenLayers,objectEdits,walkCycle})=>{
  demand(keyPattern.test(key)&&/\.(obj|glb)$/.test(key)&&regularFile(join(assets,key)),'A mesh is missing.')
  demand(validVector(position)&&validVector(rotation)&&Number.isFinite(scale)&&scale>0&&scale<=10000,'Check the mesh transforms.')
  demand(fitFeet===undefined||typeof fitFeet==='boolean','Check the footwear settings.')
  demand(walkCycle===undefined||typeof walkCycle==='boolean','Check the walk setting.')
  if(fitFeet){
   demand(source==='brandon'&&!shoes,'Select one fitted pair of shoes for Brandon.')
   shoes=true
  }
  if(fitBody!==undefined){
   demand(source==='brandon'&&!fitFeet&&['top','trousers'].includes(fitBody),'Check the garment fit settings.')
   demand(!garments.has(fitBody),'Select one fitted shirt and one fitted pair of pants at most.')
   garments.add(fitBody)
  }
  if(hiddenLayers!==undefined)demand(kind==='Top'&&!fitFeet&&(!fitBody||fitBody==='top')&&Array.isArray(hiddenLayers)&&
   hiddenLayers.length===1&&['shirt','jacket'].includes(hiddenLayers[0]),'Check the visible clothing layers.')
  return {file:join(assets,key),position,rotation,scale,name:String(name).slice(0,80),
   ...checkObjectEdits(objectEdits,source,kind,key.split('.').pop()),
   ...(hiddenLayers?{hiddenLayers}:{}),...(kind==='Top'&&!fitBody?{kind}:{}),
   ...(walkCycle&&kind==='Body'&&source==='import'&&key.endsWith('.glb')?{walkCycle:true}:{}),
   ...(fitFeet?{fitFeet:true}:{}),...(fitBody?{fitBody}:{}),...checkOutfitColors(outfitColors,kind,fitFeet,fitBody)}
 })
}
function projectJob(input,assets,library){
 demand(input&&typeof input==='object'&&!Array.isArray(input)&&input.mode!=='scene'&&input.instances===undefined,'Choose an individual project.')
 const installed=library.assets
 const {source,move,shirt,parts,hairInfo}=input
 const {hair,hairFit,hairColor,hairline}=checkHair(input,library.hairRoots)
 demand(parts.every(part=>part&&typeof part==='object'&&!Array.isArray(part)),'Check the imported parts.')
 const beard=checkBeard(input)
 demand(input.relaxedLips===undefined||typeof input.relaxedLips==='boolean','Choose a valid lip setting.')
 const relaxedLips=source==='brandon'&&input.relaxedLips===true
 demand(input.matchedLips===undefined||typeof input.matchedLips==='boolean','Choose a valid lip preset.')
 demand(validSculpt(input.sculpt),'Check face adjustments and eye color.')
 const matchedLips=relaxedLips&&input.matchedLips===true
 const sculpt=source==='brandon'?sculptFor(input):undefined
 const validTag=s=>typeof s==='string'&&s.length>0&&s.length<=80&&!/[\x00-\x1f]/.test(s)
 if(hairInfo!==undefined)demand(validTag(hairInfo?.label)&&Array.isArray(hairInfo.tags)&&hairInfo.tags.length<=48&&hairInfo.tags.every(validTag),'Check the hairstyle tags.')
 demand(Number.isInteger(move)&&move>=1&&move<=46&&(shirt===null||/^#[a-f0-9]{6}$/i.test(shirt)))
 const list=buildParts(assets,source,parts)
 const necklace=buildNecklaceJob(assets,source,input.necklace)
 const piercings=buildPiercingJob(assets,source,input.piercings)
 const wristwear=buildWristwearJob(source,input.wristwear)
 const rings=buildRingJob(source,input.rings)
 demand(source!=='brandon'||installed.template,'The local character template is unavailable.',503)
 demand(typeof input.hair!=='string'||installed.hair,'The local hair library is unavailable.',503)
 return {source,move,hair,hairFit,hairInfo,hairColor,hairline,beard,...facialHairSettings(input),
  relaxedLips,matchedLips,sculpt,shirt,parts:list,necklace,piercings,wristwear,rings}
}

export function buildSceneJob(input,assets,library){
 const {source,mode,instances}=input
 demand(input.cameraViews===undefined||validCameras(input.cameraViews),'Check the saved scene cameras.')
 const cameraViews=input.render?[]:exportCameras(input.cameraViews)
 demand(source==='import'&&mode==='scene'&&Array.isArray(instances)&&instances.length>0&&instances.length<=sceneLimit,
  'Choose between 1 and 32 visible projects for the scene.')
 let meshes=0,studio=0
 const list=instances.map(item=>{
  const {name,position,rotation,scale,project,startSeconds}=item||{}
  demand(typeof name==='string'&&name.trim()&&name.length<=128&&!/[\x00-\x1f]/.test(name),'Check the scene instance name.')
  demand(validPlacement({position,rotation,scale}),'Check the scene placement.')
  demand(project&&project.render===undefined&&project.output===undefined&&project.walkOutput===undefined&&
   project.brandonWalk===undefined,'Only the complete scene can request an export.')
  demand(project.pose==null||validPose(project.pose),'Check the pose of each character in the scene.')
  let job
  if(project.mode==='environment'){
   demand(project.source==='import'&&project.parts===undefined&&validEnvironment(project.environment),'Check the environment settings.')
   job={source:'import',environment:project.environment}
  }else job=projectJob(project,assets,library)
  if(startSeconds!==undefined){
   demand(input.render==null&&job.source==='import'&&!job.hair&&job.parts?.length===1&&
    project.parts[0].kind==='Body'&&job.parts[0].file.endsWith('.glb')&&!job.parts[0].walkCycle,
    'Only video takes in a Blender scene copy support a start time.')
   // Blender 5.2's last frame at the scene worker's 30 fps. The worker also checks the clip's end.
   demand(validTakeStart(startSeconds)&&startSeconds*30<1048574,'Choose an earlier video start within the Blender timeline.')
  }
  if(job.source==='brandon')job.pose=project.pose??'a'
  meshes+=job.parts?.length??1
  if(job.source==='brandon'||typeof job.hair==='string')studio++
  demand(meshes<=100,'Choose up to 100 visible imported parts in the scene.')
  demand(studio<=4,'Choose up to four visible studio characters or standalone library hairstyles.')
  return {name,position,rotation,scale,project:job,...(startSeconds?{startSeconds}:{})}
 })
 // Scene parts are local to their instances. Retain the empty array for job cleanup.
 return {source,mode,parts:[],instances:list,...(cameraViews.length?{cameraViews}:{})}
}
export function createApp(base,generationOptions,{probe,run=runBlender,findBlender=blenderExecutable,updater:updaterOptions}={}){
 const locations=base?{exports:join(dirname(base),'exports')}:storagePaths()
 base??=locations.data
 const jobs=new Map(), settings=createPreferences(base,jobs,locations)
 const generation=createGeneration(base,settings,checkAsset,generationOptions)
 const updates=createUpdateCheck(generationOptions?.fetcher?{fetcher:generationOptions.fetcher}:{})
 // Only a copy started by the installed launcher can close itself for setup.
 const updater=createUpdater({check:preferences=>updates(preferences),root,
  ...(generationOptions?.fetcher?{fetcher:generationOptions.fetcher}:{}),...updaterOptions})
 const imports=cleanupPreview()
 const inspection=inspectionCache()
 const renders=new Map()
 let queue=Promise.resolve(),offered=null
 const server=http.createServer(async(req,res)=>{
  try{
   const host=req.headers.host
   demand(['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host),'Local access only.',403)
   if(req.method==='POST'||req.headers.origin)demand(req.headers.origin==='http://'+host,'Use the local Forma window.',403)
   const url=new URL(req.url,'http://'+host)
   const path=decodeURIComponent(url.pathname)
   res.setHeader('Referrer-Policy','no-referrer')
   if(path.startsWith('/api/'))await blendersReady()
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Cross-Origin-Resource-Policy','same-origin')
   res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'")
   const {preferences,scope,data,exports,library,workspace,blocked}=settings.active
   const installed=library.assets,assets=join(data,'assets')
   if(path==='/api/session'){
    demand(req.method==='POST'&&!url.search,'Use a private Forma3D launch link.',401)
    const session=server.access.session(req,res)
    demand(session,'Your link expired. Press Enter in the Forma3D terminal for a new link.',401)
    return send(res,session)
   }
   const role=server.access.role(req,path,url,scope)
   // Only the application shell is public. All library files, exports,
   // projects, settings and health information require a running session.
   const shell=['GET','HEAD'].includes(req.method)&&
    (path==='/'||path==='/index.html'||/^\/assets\/[\w.-]+\.(js|css|woff2|svg)$/.test(path))
   demand(role||shell,'Open Forma3D with a new link from the running terminal.',401)
   const bridge=role==='bridge'
   demand(!req.headers['x-forma-client']||bridge&&req.headers['x-forma-client']==='mcp','Invalid client credentials.',403)
   if(bridge||role==='model')demand(!blocked&&preferences.integrations!=='off'&&
     (role==='model'||bridgeRoute(req.method,path,preferences.integrations)),'App access is restricted in Forma Settings.',403)
   if(path==='/api/health')return send(res,{ok:true,app:'Forma',blender:!!blenderExecutable(preferences.blenderPath),
    assets:installed,scope,...(bridge?{integrations:preferences.integrations,gameProfile:preferences.gameProfile,settingsRevision:settings.active.revision}:{preferences,jobSession:settings.active.jobSession,workspaceSummary:true}),wardrobe:1,piercings:2,wristwear:1,rings:1,objectEdits:true,sceneMode:true,environmentMode:true,sceneTakeOffsets:true,sceneCameras:true,glbMetadata:true})
   if(path==='/api/settings'&&req.method==='GET')return send(res,await settings.describe())
   // A project file the user opened from Windows. Hand it over once; the
   // editor shows its contents for review before importing anything.
   if(path==='/api/opened-file'){
    demand(role==='editor'&&req.method==='GET'&&!url.search,'Use the current Forma3D editor.',403)
    const file=offered
    offered=null
    const bytes=file&&await readOffered(file)
    if(!bytes){res.writeHead(204,{'Cache-Control':'no-store'});return res.end()}
    res.writeHead(200,{'Content-Type':'application/octet-stream','Cache-Control':'no-store',
     'Content-Length':bytes.length,'X-Forma-Name':encodeURIComponent(basename(file))})
    return res.end(bytes)
   }
   // The sample robot that ships with every copy, for the guided first project.
   if(path==='/api/sample'){
    demand(req.method==='GET'&&!url.search,'Invalid sample request.',400)
    return await stream(req,res,join(root,'examples','Scout.glb')).catch(error=>{
     if(error.code==='ENOENT')demand(false,'The Scout sample is not part of this installation.',404)
     throw error
    })
   }
   if(path==='/api/updates'){
    demand(role==='editor'&&req.method==='POST','Invalid update request.',403)
    const input=JSON.parse((await body(req,256)).toString())
    return send(res,await updates(preferences,input?.manual===true))
   }
   // The editor only says when. What is downloaded and run is decided here.
   if(path.startsWith('/api/updates/')){
    demand(role==='editor'&&req.method==='POST'&&!url.search,'Invalid update request.',403)
    await body(req,256)
    const leave=server.update
    if(path==='/api/updates/state'){
     // Said once, to the first editor window after setup reopened Forma3D.
     const updated=server.updated===true
     server.updated=false
     return send(res,{...await updater.state(),...(leave?{}:{capable:false}),...(updated?{updated:installedVersion}:{})})
    }
    demand(leave,'Download this update from the releases page.',409)
    if(path==='/api/updates/download')return send(res,await updater.download(preferences))
    demand(path==='/api/updates/install','Unknown update action.',404)
    const busy=generation.busy()||[...jobs.values()].some(job=>['queued','running'].includes(job.status))
    const state=await updater.install({busy,tab:leave.tab===true})
    res.once('close',()=>setTimeout(leave.quit,500))
    return send(res,state)
   }
   if(req.method==='POST'&&path.startsWith('/api/settings')){
    const input=JSON.parse((await body(req,16384)).toString())
    if(path==='/api/settings')return send(res,await settings.update(input))
    if(path==='/api/settings/choose')return send(res,{path:await chooseLocalPath(input?.kind)})
    if(path==='/api/settings/blender')return send(res,await settings.probe(input?.path))
    if(path==='/api/settings/library')return send(res,studioLibrary(input?.path).summary)
    if(path==='/api/settings/tracking')return send(res,inspectTrackingFolder(input?.path))
    if(path==='/api/settings/clear-cache')return send(res,await settings.clean(input))
    demand(false,'Unknown settings action.',404)
   }
   if(path.startsWith('/studio/tracking/')){
    demand(['editor','media'].includes(role)&&req.method==='GET'&&!url.search,'Invalid tracking request.',403)
    return serveTrackingModel(res,preferences.trackingPath,path.slice('/studio/tracking/'.length))
   }
   if(path.startsWith('/api/')){
    demand(!blocked,blocked,503)
    const bound=req.headers['x-forma-scope']||url.searchParams.get('scope')
    demand(!bound||bound===scope,
     'Another window switched folders. Reload to open the new workspace.',409)
   }
   if(path==='/api/material-library'||path==='/api/bake-materials'){
    demand(role==='editor'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
    const state=settings.active
    const unchanged=()=>demand(state===settings.active&&!settings.updating,'Reopen material settings in the current workspace.',409)
    if(path==='/api/material-library'){
     if(req.method==='GET'&&!url.search)return send(res,await localMaterials(state))
     if(req.method==='GET'&&url.searchParams.get('action')==='preview'){
      const bytes=await previewMaterial(state,url.searchParams.get('kind'))
      unchanged()
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':bytes.length,'Cache-Control':'no-store'})
      return res.end(bytes)
     }
     demand(req.method==='POST'&&['save','remove'].includes(url.searchParams.get('action')),'Choose a material action.')
     const bytes=await body(req,maxTileBytes)
     unchanged()
     const result=await localMaterials(state,url.searchParams.get('kind'),bytes,url.searchParams.get('action')==='remove')
     unchanged()
     return send(res,result)
    }
    demand(req.method==='POST'&&!url.search,'Use an exported GLB.')
    const raw=await body(req,200*1024*1024)
    unchanged()
    checkAsset('glb',raw)
    const {bytes}=await bakeForGame(state,raw,checkAsset)
    unchanged()
    res.writeHead(200,{'Content-Type':'model/gltf-binary','Content-Length':bytes.length,'Cache-Control':'no-store'})
    return res.end(bytes)
   }
   if(path==='/api/recovery/open-copy'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const state=settings.active
    const input=JSON.parse((await body(req,1024)).toString())
    return send(res,await openBackupCopy(settings,state,input?.id),201)
   }
   if(path==='/api/portable/asset'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const state=settings.active
    const input=JSON.parse((await body(req,512)).toString())
    return await streamPortableAsset(res,state,settings,input)
   }
   if(path==='/api/portable'){
    const length=req.headers['content-length']
    try{
     demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
     const state=settings.active
     return send(res,await importPortable({state,settings,stream:req,length,revision:url.searchParams.get('revision'),
      checkAsset,validateEdits:checkObjectEdits}),201)
    }catch(error){
     // A rejected request can still be uploading. Discard its remaining
     // bounded payload so clients receive the validation error, not a reset.
     if(length<=packageLimit&&!req.destroyed&&!req.readableEnded){
      for await(const _ of req){/* discard */}
     }
     throw error
    }
   }
   if(path==='/api/cleanup'||path==='/api/cleanup/preview'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const state=settings.active
    const unchanged=()=>demand(settings.active===state&&!settings.updating,'Settings changed. Review cleanup again.',409)
    const input=JSON.parse((await body(req,2048)).toString())
    unchanged()
    const preview=path==='/api/cleanup/preview'
    const result=await cleanImport(input,state,checkAsset,unchanged,imports,preview)
    if(!preview)return send(res,result)
    unchanged()
    res.writeHead(200,{'Content-Type':'model/gltf-binary','Content-Length':result.length,'Cache-Control':'no-store'})
    return res.end(result)
   }
   if(path==='/api/mcp/handoff'){
    demand(bridge&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use a connected app with write access.',403)
    const state=settings.active
    const input=JSON.parse((await body(req,2048)).toString())
    return send(res,await saveMcpHandoff({input,settings,state,checkAsset,render:request=>renderGameAsset(request,checkObjectEdits)}),201)
   }
   if(path.startsWith('/api/inspection/')){
    demand(role==='editor'&&req.method==='GET'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const state=settings.active
    const data=await inspection.read(path.slice('/api/inspection/'.length),state)
    demand(settings.active===state,'The workspace changed. Reload Forma3D.',409)
    res.writeHead(200,{'Content-Type':'model/gltf-binary','Content-Length':data.length,'Cache-Control':'no-store'})
    return res.end(data)
   }
   if(path==='/api/cinematic-head'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
    const state=settings.active
    const raw=await body(req,2048)
    let input
    try{input=JSON.parse(raw.toString())}catch{demand(false,'Invalid cinematic head settings.')}
    const zip=await cinematicHead({query:url.searchParams,input,settings,state,checkAsset})
    res.writeHead(200,{'Content-Type':'application/zip','Content-Length':zip.length,'Cache-Control':'no-store'})
    return res.end(zip)
   }
   if(path==='/api/unreal-portrait'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
    const zip=await unrealPortrait({query:url.searchParams,settings,state:settings.active,checkAsset})
    res.writeHead(200,{'Content-Type':'application/zip','Content-Length':zip.length,'Cache-Control':'no-store'})
    return res.end(zip)
   }
   if(path==='/api/handoff'){
    demand(!bridge&&req.method==='POST'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
    const state=settings.active
    const bytes=await body(req,200*1024*1024)
    const saved=await saveHandoff({query:url.searchParams,bytes,settings,state,checkAsset})
    return send(res,{...saved,inspection:inspection.remember(saved,state)},201)
   }
   if(path.startsWith('/api/generation/')){
    demand(!bridge&&req.method==='POST'&&req.headers['x-forma-scope']===scope,'Use the current Forma editor.',403)
    const action=path.slice('/api/generation/'.length)
    const raw=await body(req,action==='start'?generationUploadLimit:16384)
    let input
    // A JSON parse error may quote part of a credential. Never forward it.
    try{input=JSON.parse(raw.toString())}catch{demand(false,'Invalid generation request.')}
    demand(scope===settings.active.scope,'The workspace changed. Reload Forma.',409)
    return send(res,await generation(action,input,settings.active))
   }
   const frame=/^\/api\/cycles-movie\/([a-f0-9-]{36})\/(\d{1,6})\.png$/.exec(path)
   if(frame){
    demand(role==='editor'&&req.method==='GET'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const job=jobs.get(frame[1]),index=Number(frame[2])
    demand(job?.render?.movie&&job.path&&index>=job.render.first&&index<job.render.first+job.completed,'Movie frame unavailable.',404)
    const image=join(job.path,'frame-'+String(index).padStart(6,'0')+'.png')
    demand((await lstat(job.path)).isDirectory()&&regularFile(image),'Movie frame unavailable.',404)
    return await stream(req,res,image)
   }
   if(path==='/api/cycles-movie'){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    demand(req.headers['content-type']==='application/vnd.forma3d.cycles','Choose a Cycles animation package.')
    const blender=findBlender(preferences.blenderPath)
    demand(blender,'Blender 5.2 was not found. Check your Blender path in Settings.',503)
    const staged=await prepareMovie({request:req,state:settings.active,settings,checkAsset,probe})
    const {job}=staged,controller=new AbortController()
    jobs.set(job.id,job)
    renders.set(job.id,controller)
    queue=queue.then(()=>renderMovie(staged,{blender,device:preferences.device,signal:controller.signal,run}))
     .finally(()=>{renders.delete(job.id);delete job.cancelling})
    return send(res,job,202)
   }
   const cancel=/^\/api\/build\/([a-f0-9-]{36})\/cancel$/.exec(path)
   if(cancel){
    demand(role==='editor'&&req.method==='POST'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const job=jobs.get(cancel[1])
    demand(job?.render,'Render not found.',404)
    const controller=renders.get(job.id)
    if(controller){
     controller.abort()
     if(job.status==='queued'){
      job.status='cancelled'
      renders.delete(job.id)
     }else job.cancelling=true
    }
    return send(res,job)
   }
   if(req.method==='POST'){
    await mkdir(assets,{recursive:true})
    if(path==='/api/texture/ktx2'){
     const png=await ktx2ToPNG(await body(req,64*1024*1024))
     res.writeHead(200,{'Content-Type':'image/png','Cache-Control':'no-store','Content-Length':png.length})
     return res.end(png)
    }
    if(path.startsWith('/api/assets/')){
     const type=path.slice(12);const b=await body(req,200*1024*1024)
     demand(scope===settings.active.scope,'The workspace changed. Reload Forma.',409)
     checkAsset(type,b);const key=randomUUID()+'.'+type
     await writeFile(join(assets,key),b,{flag:'wx'});return send(res,{key},201)
    }
    const input=JSON.parse((await body(req,path==='/api/workspace'?12*1024*1024:undefined)).toString())
    demand(scope===settings.active.scope,'The workspace changed. Reload Forma.',409)
    if(path==='/api/workspace')return send(res,await workspace.save(input))
    if(path==='/api/build'||path==='/api/build/space'){
     demand(!settings.updating&&preferences===settings.active.preferences,'Settings changed. Please try the export again.',409)
     const isScene=input.mode==='scene'
     const project=isScene?buildSceneJob(input,assets,library):projectJob(input,assets,library)
     const render=checkRender(input.render,isScene)
     if(bridge&&render&&input.render.fitObject===true&&project.source==='import'&&
       (isScene||!project.hair&&input.parts.every(part=>part.kind==='Prop')))render.fitObject=true
     demand(input.brandonWalk===undefined||typeof input.brandonWalk==='boolean','Choose a valid walk setting.')
     demand(input.walkOutput===undefined,'Forma chooses the walk output location.')
     if(input.brandonWalk===true){
      demand(!bridge,'Use the Forma editor to rig a body.',403)
      const {source,parts,hair}=project
      demand(!isScene&&source==='import'&&parts.length===1&&parts[0].file.endsWith('.glb')&&!parts[0].objectEdits&&!render&&!hair,
       'Choose one imported GLB body without a hairstyle or render.')
      demand(installed.template,'The local character template is unavailable.',503)
     }
     const space=()=>buildSpace({project,render,walk:input.brandonWalk,data,exports},probe)
     const report=await space()
     demand(!settings.updating&&preferences===settings.active.preferences,'Settings changed. Please try the export again.',409)
     if(path==='/api/build/space'){
      demand(role==='editor'&&req.headers['x-forma-scope']===scope,'Use the current Forma3D editor.',403)
      return send(res,report)
     }
     requireSpace(report)
     const blender=findBlender(preferences.blenderPath)
     demand(blender,'Blender 5.2 was not found. Check your Blender path in Settings.',503)
     const id=randomUUID(),dir=join(data,'jobs',id),file=join(dir,'job.json')
     const walkOutput=input.brandonWalk===true?join(dir,'walk.glb'):undefined
     const output=join(exports,exportStem(input.name,preferences)+'-'+id.slice(0,8)+(render?'.png':'.blend'))
     const job={id,status:'queued'};jobs.set(id,job)
     const controller=new AbortController(),{signal}=controller
     if(render){job.render=render;renders.set(id,controller)}
     queue=queue.then(async()=>{
       if(signal.aborted)return
       job.status='running'
       requireSpace(await space())
       signal.throwIfAborted()
       await mkdir(dir,{recursive:true});await mkdir(exports,{recursive:true})
       const staging=[]
       async function scratch(parent){
        const folder=await mkdtemp(join(parent,'.forma-'))
        staging.push(folder)
        return folder
       }
       try{
        const env={...library.env,FORMA_DEVICE:preferences.device}
        if(project.instances)env.FORMA_SCENE_TEMP=await scratch(tmpdir())
        if(render)env.FORMA_RENDER_TEMP=await scratch(exports)
        const temp=render?await scratch(dir):dir
        await withEnvironmentFiles(project,async built=>{
         signal.throwIfAborted()
         await writeFile(file,JSON.stringify({...built,output,render,walkOutput}),{flag:'wx'})
         signal.throwIfAborted()
         await run(blender,env,file,temp,render?stage=>{job.stage=stage}:null,signal)
        },signal)
       }finally{
        await Promise.all(staging.map(folder=>rm(folder,{recursive:true,force:true,maxRetries:4}).catch(()=>{job.cleanupWarning=true})))
       }
       demand((await stat(output)).size>0,'Output missing.')
       if(walkOutput)job.walkAsset=await saveWalkAsset(walkOutput,assets)
       if(render)job.image='/api/render/'+id+'.png'
       job.path=output;job.status='done'
     }).catch(async e=>{
       // still.py publishes atomically. A completed PNG wins a late cancellation.
       if(signal.aborted){
        if(await stat(output).then(f=>f.size>0,()=>false)){
         job.image='/api/render/'+id+'.png';job.path=output;job.status='done'
        }else job.status='cancelled'
       }else{job.status='error';job.error=e.message}
     }).finally(()=>{renders.delete(id);delete job.cancelling})
     return send(res,job,202)
    }
   }
   demand(['GET','HEAD'].includes(req.method),'Unknown endpoint.',404)
   if(path==='/api/workspace/summary'){
    demand(role==='editor'&&req.method==='GET'&&req.headers['x-forma-scope']===scope&&!url.search,'Use the current Forma3D editor.',403)
    const summary=await workspace.summary()
    demand(scope===settings.active.scope&&!settings.updating,'The workspace changed. Reload Forma.',409)
    return send(res,summary)
   }
   if(path==='/api/workspace'){
    const saved=await workspace.read()
    demand(scope===settings.active.scope,'The workspace changed. Reload Forma.',409)
    return send(res,saved)
   }
   if(path==='/api/recovery')return send(res,await workspace.list({startup:url.searchParams.has('startup')}))
   if(path.startsWith('/api/recovery/'))return send(res,await workspace.recover(path.slice('/api/recovery/'.length)))
   if(path.startsWith('/api/render/')){
    const key=path.slice('/api/render/'.length)
    const job=jobs.get(key.slice(0,-4))
    demand(job?.status==='done'&&job.render&&job.image===path,'Rendered image unavailable.',404)
    return await stream(req,res,job.path)
   }
   if(path.startsWith('/api/assets/')){
    const key=path.slice(12)
    demand(keyPattern.test(key))
    const file=join(assets,key)
    demand(regularFile(file),'Asset not found.',404)
    if(url.searchParams.get('part')==='json'){
     demand(req.method==='GET'&&key.endsWith('.glb')&&!req.headers.range,'Choose a GLB file.')
     demand(['editor','media'].includes(role)&&url.searchParams.get('scope')===scope,'Use the current Forma3D workspace.',403)
     return await streamGlbMetadata(res,file)
    }
    return await stream(req,res,file)
   }
   if(path.startsWith('/api/build/')){
    const job=jobs.get(path.slice(11))
    demand(job,'Job not found. Check the exports folder.',404)
    demand(!bridge||!job.render?.movie,'Use the Forma editor to check Cycles renders.',403)
    demand(!bridge||!job.walkAsset,'Use the Forma editor to retrieve the rigged body.',403)
    return send(res,job)
   }
   const pack=library.browserFile(path)
   if(pack)return await stream(req,res,pack)
   const dist=join(root,'dist'),file=resolve(dist,'.'+(path==='/'?'/index.html':path))
   demand(file.startsWith(dist+sep)&&!file.slice(dist.length).includes(':'),'Not found',404)
   await stream(req,res,file,{immutable:hashedBuildFile.test(path)})
  }catch(e){
   if(res.headersSent)return res.destroy()
   const status=e.status||(e.code==='ENOENT'?404:e instanceof SyntaxError?400:500)
   send(res,{error:status===500?'Could not read or save local data. '+e.message:e.message},status)
  }
 })
 server.access=editorAccess(server)
 server.warm=warmBlenders
 server.offer=file=>{
  const ok=offeredFile(file)
  if(ok)offered=file
  return ok
 }
 server.once('close',generation.dispose)
 server.once('close',imports.discard)
 return server
}
