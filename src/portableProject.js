import {character,isMesh,isPhoto,isVideo,included} from './model.js'
import {neutralPhoto,neutralView} from './compareMath.js'
import {validPlacement,sceneLimit} from './sceneModel.js'
import {validEnvironment} from './environmentModel.js'
import {validLighting} from './renderSettings.js'
import {cleanupRecord} from './cleanupProfiles.js'
import {hiddenTop} from './wardrobe.js'
import {bodyChoices,bodyDefaults} from './bodyOptions.js'
import {validMaterialOverrides} from './objectMaterials.js'

const magic='FORMA3D\n',schema='forma3d/project/1'
export const headerSize=12,metadataLimit=4*1024*1024,packageLimit=256*1024*1024
const keyPattern=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.(glb|obj|png|jpg|jpeg|webp|webm|mp4)$/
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
 return Object.fromEntries(Object.keys(bodyDefaults).map(key=>[key,settings[key]]))
}

export const isReference=f=>isPhoto(f)||isVideo(f)
export const isHidden=f=>!f.enabled||hiddenTop(f)

// Build fresh records for both directions. References, notes, task records,
// library assets, account settings and history never hitch a ride in a snapshot.
export function portableContent(source,{hidden=false,references=false,validateEdits}={}){
 const files=new Map()
 let excluded=0,referenceCount=0
 function part(f){
  requireValue(isMesh(f)||isReference(f),'Unsupported file in project.')
  requireValue(typeof f.key==='string'&&keyPattern.test(f.key)&&f.key.endsWith('.'+f.type),'Invalid model reference.')
  requireValue(f.rigSource!=='brandon','This rig requires the private studio template. Use a local Forma3D rig instead.')
  const name=label(f.name,255).split(/[\\/]/).pop()
  requireValue(name&&Number.isInteger(f.stage)&&f.stage>=0&&f.stage<=7)
  const next={key:f.key,name,type:f.type,kind:label(f.kind,64),stage:f.stage,enabled:!!f.enabled,...placement(f)}
  if(f.walkCycle||f.videoMotion)requireValue(f.type==='glb'&&next.kind==='Body'&&!(f.walkCycle&&f.videoMotion),'Invalid animated body.')
  if(f.objectEdits){
   validateEdits?.(f.objectEdits,'import',next.kind,f.type)
   if(f.objectEdits.materials)requireValue(validMaterialOverrides(f.objectEdits.materials))
   next.objectEdits=Object.fromEntries(['size','pivot','color','roughness','metalness','spin','materials']
    .filter(k=>f.objectEdits[k]!==undefined).map(k=>[k,f.objectEdits[k]]))
  }
  if(f.bodySettings)next.bodySettings=bodyOptions(f.bodySettings)
  if(f.cleanup)next.cleanup=cleanupRecord(f.cleanup)
  if(['meshy','tripo','local'].includes(f.generatedBy))next.generatedBy=f.generatedBy
  for(const key of ['walkCycle','videoMotion'])if(f[key]===true)next[key]=true
  for(const key of ['topLayers','hiddenLayers']){
   if(f[key])next[key]=['shirt','jacket'].filter(layer=>Array.isArray(f[key])&&f[key].includes(layer))
  }
  if(f.outfitColors)next.outfitColors=Object.fromEntries(Object.entries(f.outfitColors).filter(([key,c])=>
   ['pants','shirt','jacket','shoes'].includes(key)&&color(c)))
  if(f.originalKey)next.originalKey=f.originalKey
  // Several placements may reference one file with different transforms.
  const previous=files.get(next.key)
  if(!previous||next.walkCycle||next.videoMotion)files.set(next.key,next)
  return next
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
      Number.isInteger(m.samples)&&m.samples>0&&m.samples<1000,'Invalid video take.')
     const channels={}
     for(const key of ['body','face','lips','Left','Right']){
      const count=m.channels?.[key]
      if(count===null||Number.isInteger(count)&&count>=0&&count<=m.samples)channels[key]=count
     }
     copy.motion={original:project(m.original,true),duration:m.duration,fps:m.fps,samples:m.samples,
      tracked:channels.body??0,channels}
     const bodies=p=>included(p).filter(f=>f.kind==='Body'&&f.type==='glb')
     const original=bodies(copy.motion.original),animated=bodies(copy.project)
     requireValue(copy.motion.original.id===copy.sourceId&&original.length===1&&!original[0].videoMotion&&
      animated.length===1&&animated[0].videoMotion,'This take is missing its original body or animated GLB.')
     if(m.sync)copy.motion.sync={audio:!!m.sync.audio,tongue:m.sync.tongue==null?null:!!m.sync.tongue}
    }
    if(!copy.motion)requireValue(!copy.project.files.some(f=>f.videoMotion),'Missing video take details.')
    next.instances.push(copy)
   }
   requireValue(new Set(next.instances.map(i=>i.id)).size===next.instances.length)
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
 return {project:result,files,excluded,referenceCount}
}

export async function portableBlob(content,read){
 const assets=[],parts=[]
 let total=0
 for(const [key,file] of content.files){
  const bytes=await read(file)
  total+=bytes.byteLength
  requireValue(total<=packageLimit&&bytes.byteLength<=200*1024*1024,'Portable projects are limited to 256 MB with up to 200 MB per file.')
  const hash=await crypto.subtle.digest('SHA-256',bytes)
  const sha256=Array.from(new Uint8Array(hash),v=>v.toString(16).padStart(2,'0')).join('')
  assets.push({key,bytes:bytes.byteLength,sha256})
  parts.push(bytes)
 }
 const metadata=new TextEncoder().encode(JSON.stringify({schema,project:content.project,assets}))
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
 const start=portableHeader(bytes,total)
 requireValue(bytes.length>=start)
 const doc=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes.subarray(headerSize,start)))
 requireValue(doc?.schema===schema,'This project version is unsupported. Check your Forma3D version.')
 const content=portableContent(doc.project,{hidden:true,references:true,validateEdits})
 const {files}=content,seen=new Set()
 requireValue(Array.isArray(doc.assets)&&doc.assets.length<=512)
 let offset=start
 const entries=doc.assets.map(item=>{
  const {key,bytes,sha256}=item
  requireValue(files.has(key)&&!seen.has(key)&&Number.isSafeInteger(bytes)&&bytes>=8&&bytes<=200*1024*1024&&
   typeof sha256==='string'&&/^[a-f0-9]{64}$/.test(sha256),'Invalid file list.')
  seen.add(key)
  const entry={key,offset,bytes,sha256}
  offset+=bytes
  requireValue(offset<=total,'The file is incomplete. Missing data for '+files.get(key).name)
  return entry
 })
 for(const [key,f] of files)requireValue(seen.has(key),'Missing file: '+f.name)
 requireValue(offset===total,'Unexpected data after the project.')
 return {...content,entries}
}
export async function previewPortable(file){
 const start=portableHeader(new Uint8Array(await file.slice(0,headerSize).arrayBuffer()),file.size)
 return readPortable(new Uint8Array(await file.slice(0,start).arrayBuffer()),file.size)
}
