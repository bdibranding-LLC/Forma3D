import {armSettings} from './slatePoses.js'
import {character,isMesh,isPhoto,isVideo,included} from './model.js'
import {neutralPhoto,neutralView} from './compareMath.js'
import {validPlacement,sceneLimit} from './sceneModel.js'
import {cameraRecord,validCameras} from './sceneCameras.js'
import {directorRecord} from './director.js'
import {validEnvironment} from './environmentModel.js'
import {validLighting} from './renderSettings.js'
import {cleanupRecord} from './cleanupProfiles.js'
import {hiddenTop} from './wardrobe.js'
import {complexionRecord,noseRecord,featureRecord} from './portraitOptions.js'
import {bodyChoices,bodyDefaults,filmRecord} from './bodyOptions.js'
import {likenessRecord} from './likeness.js'
import {designRecord} from './garmentOptions.js'
import {validMaterialOverrides} from './objectMaterials.js'
import {validModifiers} from './modifiers.js'
import {validTakeTiming} from './takeTiming.js'
import {validChoreography,copyPerformanceActions} from './choreography.js'
import {driveRecord} from './driveSettings.js'
import {atmosphereRecord} from './atmosphereSettings.js'
import {dialogueRecord} from './dialogueSettings.js'
import {scanName,scanSettings} from './scanPerformance.js'

const magic='FORMA3D\n',schema='forma3d/project/1'
export const headerSize=12,metadataLimit=4*1024*1024,packageLimit=256*1024*1024
export const portableFileLimit=200*1024*1024
export const portableAssetType='application/vnd.forma3d.asset-sha256'
const keyPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(glb|obj|png|jpg|jpeg|webp|webm|mp4)$/
export const portableKey=key=>typeof key==='string'&&keyPattern.test(key)
const color=value=>typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)
function requireValue(value,message='Invalid portable project.'){
 if(!value)throw Object.assign(Error(message),{status:400})
}
function label(text,max=128){
 requireValue(typeof text==='string'&&text.trim()&&text.length<=max&&!/[\x00-\x1f]/.test(text),'Check project and file names.')
 return text.trim()
}
function placement(value){
 requireValue(validPlacement(value),'Check the position, rotation and scale.')
 return {position:value.position,rotation:value.rotation,scale:value.scale}
}
function photoSettings(value){
 const numbers=(source,defaults)=>{
  const copy={}
  for(const key of Object.keys(defaults)){
   const n=source?.[key]??defaults[key]
   requireValue(Number.isFinite(n)&&Math.abs(n)<=1e6,'Invalid reference alignment.')
   copy[key]=n
  }
  return copy
 }
 const result=numbers(value,neutralPhoto)
 for(const key of ['span','fit'])if(value[key]!=null){
  requireValue(Number.isFinite(value[key])&&value[key]>0)
  result[key]=value[key]
 }
 if(value.orbit){
  result.orbit=numbers(value.orbit,neutralView)
  requireValue(result.orbit.zoom>0)
  result.full=!!value.full
 }
 requireValue(result.scale>0)
 return result
}
function bodyOptions(value){
 const settings={...bodyDefaults,...value}
 for(const [key,lo,hi] of [['height',1.5,2.1],['build',.8,1.2],['shoulders',.8,1.2]]){
  requireValue(Number.isFinite(settings[key])&&settings[key]>=lo&&settings[key]<=hi)
 }
 for(const key of ['shirt','skin','hairColor','eyes','pants'])requireValue(color(settings[key]))
 for(const [key,choices] of Object.entries(bodyChoices))requireValue(typeof settings[key]==='string'&&Object.hasOwn(choices,settings[key]))
 const body=Object.fromEntries(Object.keys(bodyDefaults).map(key=>[key,settings[key]]))
 if(value.film!=null){
  try{body.film=filmRecord(value.film)}catch{requireValue(false,'Check Portrait film detail settings.')}
 }
 if(value.features!=null){
  try{body.features=featureRecord(value.features)}catch{requireValue(false,'Check Portrait eye and lip settings.')}
 }
 if(value.nose!=null){
  try{body.nose=noseRecord(value.nose)}catch{requireValue(false,'Check Portrait nose settings.')}
 }
 if(value.complexion!=null){
  try{body.complexion=complexionRecord(value.complexion)}catch{requireValue(false,'Check Portrait skin settings.')}
 }
 if(value.likeness){
  try{body.likeness=likenessRecord(value.likeness)}catch{requireValue(false,'Check facial proportions.')}
 }
 if(value.design){
  try{body.design=designRecord(value.design,true)}catch{requireValue(false,'Check clothing settings.')}
 }
 return body
}

export const isReference=f=>isPhoto(f)||isVideo(f)
export const isHidden=f=>!f.enabled||hiddenTop(f)

// Build fresh records for both directions. References, notes, task records,
// library assets, account settings and history never hitch a ride in a snapshot.
export function portableContent(source,{hidden=false,references=false,validateEdits}={}){
 const files=new Map(),sizes=new Map()
 let excluded=0,referenceCount=0
 function part(f){
  requireValue(isMesh(f)||isReference(f),'Unsupported file in project.')
  requireValue(portableKey(f.key)&&f.key.endsWith('.'+f.type),'Invalid model reference.')
  requireValue(f.rigSource!=='brandon','This rig requires the private studio template. Use a local Forma3D rig instead.')
  const name=label(f.name,255).split(/[\\/]/).pop()
  requireValue(name&&Number.isInteger(f.stage)&&f.stage>=0&&f.stage<=7)
  const next={key:f.key,name,type:f.type,kind:label(f.kind,64),stage:f.stage,enabled:!!f.enabled,...placement(f)}
  if(f.walkCycle||f.videoMotion)requireValue(f.type==='glb'&&next.kind==='Body'&&!(f.walkCycle&&f.videoMotion),'Invalid animated body.')
  if(f.objectEdits){
   validateEdits?.(f.objectEdits,'import',next.kind,f.type)
   if(f.objectEdits.materials)requireValue(validMaterialOverrides(f.objectEdits.materials))
   if(f.objectEdits.modifiers!==undefined)requireValue(validModifiers(f.objectEdits.modifiers))
   next.objectEdits=Object.fromEntries(['size','pivot','color','roughness','metalness','spin','materials','modifiers']
    .filter(k=>f.objectEdits[k]!==undefined).map(k=>[k,f.objectEdits[k]]))
  }
  if(f.bodySettings)next.bodySettings=bodyOptions(f.bodySettings)
  if(f.autoRig===true&&f.type==='glb'&&f.kind==='Body'){
   next.autoRig=true
   if([22,37,52].includes(f.boneCount))next.boneCount=f.boneCount
  }
  if(f.design&&['Top','Trousers'].includes(f.kind)){
   try{next.design=designRecord(f.design)}catch{requireValue(false,'Check clothing settings.')}
  }
  if(f.cleanup)next.cleanup=cleanupRecord(f.cleanup)
  if(['meshy','tripo','local'].includes(f.generatedBy))next.generatedBy=f.generatedBy
  for(const key of ['walkCycle','videoMotion'])if(f[key]===true)next[key]=true
  if(f.armMotion!==undefined){
   const arm=armSettings(f.armMotion)
   requireValue(next.walkCycle&&arm&&!scanName(next)&&
    (arm.body!=='walk'||next.generatedBy==='local'&&next.bodySettings),'Invalid arm performance.')
   if(f.nativeWalk===true)next.nativeWalk=true
   requireValue(arm.body!=='native'||next.nativeWalk,'Missing source walk.')
   next.armMotion=arm
  }
  if(f.scanMotion!==undefined){
   const motion=scanSettings(f.scanMotion)
   requireValue(next.walkCycle&&scanName(next)&&motion,'Invalid scan performance.')
   next.scanMotion=motion
   if(f.fingerRig===true)next.fingerRig=true
  }
  for(const key of ['topLayers','hiddenLayers']){
   if(f[key])next[key]=['shirt','jacket'].filter(layer=>Array.isArray(f[key])&&f[key].includes(layer))
  }
  if(f.outfitColors)next.outfitColors=Object.fromEntries(Object.entries(f.outfitColors).filter(([key,c])=>
   ['pants','shirt','jacket','shoes'].includes(key)&&color(c)))
  if(f.originalKey)next.originalKey=f.originalKey
  // Several placements may reference one file with different transforms.
  const previous=files.get(next.key)
  if(Number.isSafeInteger(f.size)&&f.size>0)sizes.set(next.key,f.size)
  if(!previous||next.walkCycle||next.videoMotion)files.set(next.key,next)
  return next
 }
 function choreography(item,copy,instances){
  requireValue(validChoreography(item),'Invalid timeline, movement or interaction.')
  const p=item.performance,a=item.attachment
  if(p){
   requireValue(!['object','environment'].includes(copy.project.mode),'Animation layers need an actor.')
   const settings=copy.performance={}
   if(p.drive)settings.drive=driveRecord(p.drive)
   if(p.ground!==undefined)settings.ground=p.ground
   if(p.ankleHeight!==undefined)settings.ankleHeight=p.ankleHeight
   if(p.path)settings.path=p.path.map(({time,position,yaw})=>({time,position,yaw}))
   if(p.poses)settings.poses=p.poses.map(({time,joint,rotation})=>({time,joint:label(joint,255),rotation}))
   if(p.clips){
    requireValue(p.clips.length<=512&&new Set(p.clips.map(c=>c.id)).size===p.clips.length,'Invalid animation clips.')
    settings.clips=p.clips.map(({id,file,name,start,duration,in:trim,out,layer,weight,rate,fadeIn,fadeOut})=>{
     requireValue(file.videoMotion===true||file.walkCycle===true,'Choose a recorded take or a walk cycle.')
     const saved=part(file)
     delete saved.originalKey
     return {id:label(id),file:saved,name:label(name,255),start,duration,in:trim,out,layer,weight,rate,fadeIn,fadeOut}
    })
   }
  }
  if(a){
   requireValue(copy.project.mode==='object','Interactions need a prop.')
   let actorId=''
   if(a.actorId){
    const actor=instances.find(i=>i.id===a.actorId)
    requireValue(actor&&!['object','environment'].includes(actor.project.mode),'The interaction needs a valid actor.')
    if(actor.enabled||hidden)actorId=label(actor.id)
    else if(a.mode!=='door')return
   }
   const {mode,side,start,end,offset,rotation,pivot,angle,blend}=a
   copy.attachment={mode,actorId,side,start,end,offset,rotation,pivot,angle,blend}
  }
  copyPerformanceActions(item,copy,instances,hidden)
 }
 function project(p,nested=false){
  requireValue(p?.source==='import'&&typeof p.hair!=='string'&&!(p.hair>0),
   'This project needs a local studio template or hairstyle. Use a standalone model or hide that placement.')
  requireValue(Array.isArray(p.files)&&p.files.length<=512&&Number.isInteger(p.stage)&&p.stage>=0&&p.stage<=7)
  const next={...character(label(p.name)),id:label(p.id),stage:p.stage}
  if(p.mode){
   requireValue(['scene','object','environment','character'].includes(p.mode)&&(!nested||p.mode!=='scene'))
   next.mode=p.mode
  }
  if(p.lighting){
   requireValue(validLighting(p.lighting))
   next.lighting={preset:p.lighting.preset,exposure:p.lighting.exposure}
  }
  if(p.mode==='environment'){
   requireValue(validEnvironment(p.environment),'Check the room or terrain settings.')
   next.environment=p.environment
  }else if(p.mode==='scene'){
   requireValue(Array.isArray(p.instances)&&p.instances.length<=sceneLimit)
   if(p.cameraViews!=null){
    requireValue(validCameras(p.cameraViews),'Check the saved scene cameras.')
    next.cameraViews=p.cameraViews.map(c=>cameraRecord(c,c.name,c.id))
   }
   next.instances=[]
   for(const item of p.instances){
    if(!item.enabled&&!hidden){excluded++;continue}
    const copy={id:label(item.id),name:label(item.name),enabled:!!item.enabled,sourceId:label(item.sourceId),
     ...placement(item),project:project(item.project,true)}
    requireValue(copy.sourceId===copy.project.id,'Invalid scene source.')
    if(item.fileKey){
     requireValue(copy.project.mode==='object'&&included(copy.project).some(f=>f.key===item.fileKey))
     copy.fileKey=item.fileKey
    }
    if(item.motion){
     const m=item.motion
     requireValue(Number.isFinite(m.duration)&&m.duration>0&&m.duration<=31&&[12,24].includes(m.fps)&&
      Number.isInteger(m.samples)&&m.samples>0&&m.samples<1000&&validTakeTiming(m),'Invalid video take.')
     const channels={}
     for(const key of ['body','face','lips','Left','Right']){
      const count=m.channels?.[key]
      if(count===null||Number.isInteger(count)&&count>=0&&count<=m.samples)channels[key]=count
     }
     copy.motion={original:project(m.original,true),duration:m.duration,fps:m.fps,samples:m.samples,
      tracked:channels.body??0,channels}
     if(m.startSeconds!==undefined)copy.motion.startSeconds=m.startSeconds
     if(m.dialogue)copy.motion.dialogue=dialogueRecord(m.dialogue)
     if(m.webcam===true)copy.motion.webcam=true
     if(m.trim)copy.motion.trim={start:m.trim.start,end:m.trim.end}
     if(m.filledGaps!=null){
      requireValue(Array.isArray(m.filledGaps)&&m.filledGaps.length<=m.samples)
      copy.motion.filledGaps=m.filledGaps.map(g=>{
       requireValue(Number.isInteger(g?.first)&&g.first>=0&&Number.isInteger(g.count)&&g.count>0&&
        g.count<=m.fps*.75&&g.first+g.count<=m.samples)
       return {first:g.first,count:g.count}
      })
     }
     const bodies=p=>included(p).filter(f=>f.kind==='Body'&&f.type==='glb')
     const original=bodies(copy.motion.original),animated=bodies(copy.project)
     requireValue(copy.motion.original.id===copy.sourceId&&original.length===1&&!original[0].videoMotion&&
      animated.length===1&&animated[0].videoMotion,'This take is missing its original body or animated GLB.')
     if(m.sync)copy.motion.sync={audio:!!m.sync.audio,tongue:m.sync.tongue==null?null:!!m.sync.tongue}
    }
    if(!copy.motion)requireValue(!copy.project.files.some(f=>f.videoMotion),'Missing video take details.')
    choreography(item,copy,p.instances)
    next.instances.push(copy)
   }
   requireValue(new Set(next.instances.map(i=>i.id)).size===next.instances.length)
   if(p.director)next.director=directorRecord({...p,instances:next.instances})
   if(p.atmosphere)next.atmosphere=atmosphereRecord(p.atmosphere)
   next.active=next.instances.find(i=>i.id===p.active)?.id??next.instances[0]?.id??null
  }else{
   for(const f of p.files){
    if(isReference(f)){referenceCount++;if(!references)continue}
    else if(isHidden(f)&&!hidden){excluded++;continue}
    requireValue(p.mode!=='object'||!isMesh(f)||f.kind==='Prop','Object meshes must be props.')
    requireValue(nested||!f.videoMotion,'Video takes need a scene.')
    next.files.push(part(f))
    if(isPhoto(f)&&p.photoAlignment?.[f.key]){
     next.photoAlignment??={}
     next.photoAlignment[f.key]=photoSettings(p.photoAlignment[f.key])
    }
   }
   const keys=new Set(next.files.map(f=>f.key))
   requireValue(keys.size===next.files.length,'Duplicate file reference.')
   if(nested)requireValue(included(next).length,'A scene placement is missing its visible model.')
   for(const f of next.files)if(f.originalKey===f.key||!keys.has(f.originalKey))delete f.originalKey
   next.active=keys.has(p.active)?p.active:next.files.find(f=>f.enabled)?.key??null
   next.done=Array.isArray(p.done)?p.done.filter(i=>Number.isInteger(i)&&i>=0&&i<=7):[]
   if(p.partLabel)next.partLabel=label(p.partLabel,64)
  }
  return next
 }
 const result=project(source)
 requireValue(files.size<=512,'A portable project can contain up to 512 files.')
 return {project:result,files,sizes,excluded,referenceCount}
}

const manifestBytes=(project,assets)=>new TextEncoder().encode(JSON.stringify({schema,project,assets}))

// The binary payload is uncompressed. A fixed-width digest placeholder lets
// us count the exact manifest bytes when every file has a known size.
export function portableEstimate({project,files,sizes}){
 let known=0,unknown=0,tooLarge=false
 const assets=[],largest=[]
 for(const [key,file] of files){
  const bytes=sizes?.get(key)
  if(bytes===undefined)unknown++
  else{
   known+=bytes
   if(bytes>portableFileLimit)tooLarge=true
   largest.push({key,name:file.name,bytes})
  }
  assets.push({key,bytes:bytes??0,sha256:'0'.repeat(64)})
 }
 const metadata=manifestBytes(project,assets).byteLength
 const total=headerSize+metadata+known,remaining=packageLimit-total
 return {total,known,unknown,remaining,tooLarge,largeManifest:metadata>metadataLimit,
  blocked:remaining<0||tooLarge||metadata>metadataLimit,largest:largest.sort((a,b)=>b.bytes-a.bytes).slice(0,3)}
}

// Group small network chunks into Blob snapshots so JS need not retain all
// the source buffers. The 32-byte digest may straddle chunk boundaries.
async function streamedPart(response,size){
 const reader=response.body.getReader(),chunks=[],digest=new Uint8Array(32)
 let pending=[],buffered=0,received=0
 try{
  while(true){
   const {done,value}=await reader.read()
   if(done)break
   requireValue(received+value.length<=size+32,'Invalid portable asset size.')
   const n=Math.max(0,Math.min(value.length,size-received))
   if(n){
    pending.push(value.subarray(0,n))
    buffered+=n
    if(buffered>=512*1024||received+n===size){
     chunks.push(new Blob(pending))
     pending=[]
     buffered=0
    }
   }
   if(value.length>n)digest.set(value.subarray(n),received+n-size)
   received+=value.length
  }
  requireValue(received===size+32,'Incomplete portable asset.')
  return {blob:new Blob(chunks),digest}
 }catch(error){
  await reader.cancel().catch(()=>{})
  throw error
 }finally{reader.releaseLock()}
}

// Local byte providers remain supported for callers with in-memory data.
async function portablePart(input,limit){
 const tooLarge='Portable projects are limited to 256 MB with up to 200 MB per file.'
 if(input instanceof Response){
  const length=Number(input.headers.get('Content-Length'))
  requireValue(input.ok&&input.body&&input.headers.get('Content-Type')===portableAssetType&&Number.isSafeInteger(length)&&length>=40,
   'Invalid portable export response. Restart Forma3D and try again.')
  requireValue(length-32<=limit,tooLarge)
  return streamedPart(input,length-32)
 }
 requireValue(input.byteLength<=limit,tooLarge)
 const blob=new Blob([input])
 const digest=await crypto.subtle.digest('SHA-256',input)
 return {blob,digest}
}

export async function portableBlob(content,read){
 requireValue(!portableEstimate(content).blocked,'Project is too large to package. The limit is 256 MiB with up to 200 MiB per file.')
 const assets=[],parts=[]
 let total=0
 for(const [key,file] of content.files){
  const limit=Math.min(portableFileLimit,packageLimit-total)
  const {blob,digest}=await portablePart(await read(file,limit),limit)
  total+=blob.size
  const sha256=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')
  assets.push({key,bytes:blob.size,sha256})
  parts.push(blob)
 }
 const metadata=manifestBytes(content.project,assets)
 requireValue(metadata.length<=metadataLimit&&total+metadata.length+headerSize<=packageLimit,'Project is too large to package.')
 const header=new Uint8Array(headerSize)
 header.set(new TextEncoder().encode(magic))
 new DataView(header.buffer).setUint32(8,metadata.length,true)
 return new Blob([header,metadata,...parts],{type:'application/octet-stream'})
}

// The picker reads the bounded manifest only. The local server independently
// validates the same records and checks every embedded file before saving.
export function portableHeader(bytes,total){
 requireValue(total<=packageLimit&&bytes.length>=headerSize&&new TextDecoder().decode(bytes.subarray(0,8))===magic,
  'Choose a .forma3d file up to 256 MB.')
 const end=headerSize+new DataView(bytes.buffer,bytes.byteOffset,headerSize).getUint32(8,true)
 requireValue(end<=total&&end<=headerSize+metadataLimit,'Incomplete project header.')
 return end
}
export function readPortable(bytes,total,validateEdits){
 // A chunked upload has no Content-Length. Its caller must consume exactly the
 // declared entries and verify EOF before publishing any files.
 const bound=total===null?packageLimit:total
 const start=portableHeader(bytes,bound)
 requireValue(bytes.length>=start)
 const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(headerSize,start)))
 requireValue(doc?.schema===schema,'This project version is unsupported. Check your Forma3D version.')
 const content=portableContent(doc.project,{hidden:true,references:true,validateEdits})
 const {files}=content,seen=new Set()
 requireValue(Array.isArray(doc.assets)&&doc.assets.length<=512)
 let offset=start
 const entries=doc.assets.map(item=>{
  const {key,bytes,sha256}=item
  requireValue(files.has(key)&&!seen.has(key)&&Number.isSafeInteger(bytes)&&bytes>=8&&bytes<=portableFileLimit&&
   typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256),'Invalid file list.')
  seen.add(key)
  const entry={key,offset,bytes,sha256}
  offset+=bytes
  requireValue(offset<=bound,'The file is incomplete. Missing data for '+files.get(key).name)
  return entry
 })
 for(const [key,f] of files)requireValue(seen.has(key),'Missing file: '+f.name)
 requireValue(total===null||offset===total,'Unexpected data after the project.')
 return {...content,entries}
}
export async function previewPortable(file){
 const start=portableHeader(new Uint8Array(await file.slice(0,headerSize).arrayBuffer()),file.size)
 return readPortable(new Uint8Array(await file.slice(0,start).arrayBuffer()),file.size)
}
