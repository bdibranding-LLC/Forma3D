import {createHash,randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {mkdir,mkdtemp,rm,writeFile,stat} from 'node:fs/promises'
import {volume} from './buildSpace.mjs'
import {portableReader} from './portableStream.mjs'
import {cyclesHeader,hdrLimit,movieMetadataLimit,movieSettings,movieCamera} from '../src/cyclesMovie.js'
import {packageLimit} from '../src/portableProject.js'
import {atmosphereRecord} from '../src/atmosphereSettings.js'
import {validLighting} from '../src/renderSettings.js'
import {validCameras,exportCameras} from '../src/sceneCameras.js'
import {filmRates,shotLimit} from '../src/director.js'
import {sceneLimit} from '../src/sceneModel.js'
import {exportStem} from '../src/exportName.js'

function check(ok,message='Check the Cycles animation package.',status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}
const id=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,128}$/.test(s)
const number=n=>Number.isFinite(n)&&Math.abs(n)<=1e10
const vector=(v,size)=>Array.isArray(v)&&v.length===size&&v.every(number)
const quat=q=>vector(q,4)&&Math.abs(Math.hypot(...q)-1)<1e-4
const name=s=>typeof s==='string'&&s.length<=100&&!/[\x00-\x1f]/.test(s)
const poses=(keys,count,lens=false)=>Array.isArray(keys)&&keys.length===count&&keys.every(row=>
 vector(row,lens?10:7)&&quat(row.slice(3,7))&&(!lens||row[7]>=1&&row[7]<=150&&row[8]>=0&&row[9]>=0&&row[9]<=100))

// Rebuild the worker input from numeric tracks, local indices and approved
// settings. Discard client paths, output overrides, script names and extras.
export function moviePlan(raw){
 const m=raw?.manifest
 check(m?.schema==='forma3d/scene/1'&&id(m.source?.revision)&&id(m.source?.projectId)&&name(m.name))
 const {fps,name:title,baked,lighting,assets,instances,cameraCuts=[],cameraViews}=m
 const frames=baked?.frames
 check(filmRates.includes(fps)&&Number.isSafeInteger(frames)&&frames>=1&&frames<=216000&&validLighting(lighting))
 check(validCameras(cameraViews)&&cameraViews.length&&Array.isArray(cameraCuts)&&cameraCuts.length<=shotLimit)
 let end=0
 const cuts=cameraCuts.map(c=>{
  check(cameraViews.some(v=>v.id===c?.cameraId)&&c.startSeconds===end&&number(c.endSeconds)&&
   c.endSeconds>end&&c.endSeconds<=frames/fps+1e-6)
  end=c.endSeconds
  return {cameraId:c.cameraId,startSeconds:c.startSeconds,endSeconds:end}
 })
 check(!cuts.length||poses(baked.cameras,frames+1,true))
 check(Array.isArray(assets)&&assets.length&&assets.length<=3200)
 const seen=new Set()
 const files=assets.map((a,i)=>{
  check(id(a?.id)&&!seen.has(a.id)&&Number.isSafeInteger(a.bytes)&&a.bytes>=20&&a.bytes<=packageLimit&&
   typeof a.sha256==='string'&&/^[0-9a-f]{64}$/.test(a.sha256))
  seen.add(a.id)
  return {id:a.id,file:'model-'+i+'.glb',bytes:a.bytes,sha256:a.sha256}
 })
 check(Array.isArray(instances)&&instances.length&&instances.length<=sceneLimit)
 const items=instances.map(item=>{
  check(name(item?.name)&&Array.isArray(item.components)&&item.components.length&&item.components.length<=100)
  const components=item.components.map(part=>{
   const p=part?.unrealWorld
   check(seen.has(part?.assetId)&&vector(p?.position,3)&&quat(p.quaternion)&&number(p.scale)&&p.scale>0)
   if(part.worldKeys!=null)check(poses(part.worldKeys,frames+1))
   const guides=part.guides??[]
   check(Array.isArray(guides)&&guides.length<=4096)
   const mapped=guides.map(row=>{
    check(row&&['hair','cloth'].includes(row.kind)&&Number.isSafeInteger(row.id)&&row.id>=0&&
     Number.isSafeInteger(row.slot)&&row.slot>=0&&number(row.scale)&&row.scale>=.001&&
     Array.isArray(row.keys)&&row.keys.length===frames+1&&row.keys.every(k=>
      vector(k,24)&&k.every(n=>Number.isInteger(n)&&Math.abs(n)<=100000)))
    return {id:row.id,slot:row.slot,kind:row.kind,keys:row.keys,scale:row.scale}
   })
   return {assetId:part.assetId,unrealWorld:{position:p.position,quaternion:p.quaternion,scale:p.scale},
    worldKeys:part.worldKeys??[],guides:mapped}
  })
  return {name:item.name,components}
 })
 const doc={schema:m.schema,name:title,fps,durationSeconds:frames/fps,
  lighting:{preset:lighting.preset,exposure:lighting.exposure},atmosphere:atmosphereRecord(m.atmosphere??{}),
  cameraViews:exportCameras(cameraViews),cameraCuts:cuts,baked:{frames,...(cuts.length?{cameras:baked.cameras}:{})},
  instances:items,assets:files}
 const hdrBytes=raw.hdrBytes??0
 check(Number.isSafeInteger(hdrBytes)&&hdrBytes>=0&&hdrBytes<=hdrLimit)
 return {doc,hdrBytes,revision:m.source.revision,project:m.source.projectId,render:movieSettings(raw.render,movieCamera(doc),frames)}
}

async function capacity(dir,required,probe=volume){
 const {free}=await probe(dir)
 check(free>=required,'Insufficient disk space for Cycles. Allow about '+Math.ceil(required/1e6)+
  ' MB on the exports drive, shorten the frame range or reduce the image size.',507)
}

export async function prepareMovie({request,state,settings,checkAsset,probe}){
 const total=Number(request.headers['content-length'])
 check(Number.isSafeInteger(total)&&total>=12&&total<=packageLimit,'Choose a Cycles package up to 256 MiB.',413)
 const reader=portableReader(request,total)
 const {exports,preferences,workspace}=state
 let dir
 try{
  const prefix=await reader.read(12),length=prefix.readUInt32LE(8)
  check(prefix.toString('ascii',0,8)===cyclesHeader&&length>0&&length<=movieMetadataLimit&&length+12<total)
  let plan
  try{plan=moviePlan(JSON.parse((await reader.read(length)).toString()))}
  catch(error){check(false,error instanceof SyntaxError?'Check the animation data.':error.message)}
  const {doc,render,project,revision,hdrBytes}=plan
  check(12+length+doc.assets.reduce((n,a)=>n+a.bytes,0)+hdrBytes===total)
  // A lossless RGB PNG generally uses considerably less than this upper
  // allowance. Reserve temporary scratch space and recheck on queue entry.
  const estimate=(render.width*render.height*4+16384)*(render.last-render.first+1)+128*1024**2
  await capacity(exports,estimate+total,probe)
  await mkdir(exports,{recursive:true})
  dir=await mkdtemp(join(exports,'.forma-cycles-'))
  for(const file of doc.assets){
   const bytes=await reader.read(file.bytes)
   checkAsset('glb',bytes)
   check(createHash('sha256').update(bytes).digest('hex')===file.sha256,'A Cycles model changed. Rebuild the scene.')
   await writeFile(join(dir,file.file),bytes,{flag:'wx'})
  }
  if(hdrBytes){
   const bytes=await reader.read(hdrBytes)
   const header=bytes.toString('latin1',0,4096)
   const size=/^#\?(?:RADIANCE|RGBE)\r?\n(?:[^\r\n]+\r?\n)*\r?\n-Y +(\d{1,5}) +\+X +(\d{1,5})\r?\n/.exec(header)
   check(size&&/^FORMAT=32-bit_rle_rgbe\r?$/m.test(size[0])&&Number(size[1])>0&&Number(size[2])>0&&
    size[1]<=4096&&size[2]<=8192&&size[0].length+4<=bytes.length,'Choose a Radiance HDR up to 8192 × 4096.')
   await writeFile(join(dir,'environment.hdr'),bytes,{flag:'wx'})
  }
  await reader.finish()
  const id=randomUUID()
  const output=join(exports,exportStem(doc.name,preferences)+'-Cycles-'+id.slice(0,8))
  const file=join(dir,'render.json')
  await writeFile(join(dir,'Scene.forma.json'),JSON.stringify(doc),{flag:'wx'})
  const environment=hdrBytes?{rotation:doc.atmosphere.rotation,intensity:doc.atmosphere.hdr}:null
  await writeFile(file,JSON.stringify({render,output,environment}),{flag:'wx'})
  const saved=await workspace.summary()
  check(saved?.revision===revision&&saved.projects.some(p=>p.id===project)&&
   !settings.updating&&settings.active===state,'Workspace changed. Save the scene and retry.',409)
  const job={id,status:'queued',render:{...render,movie:true,fps:doc.fps},completed:0,frames:render.last-render.first+1}
  return {job,dir,output,file,space:()=>capacity(exports,estimate,probe)}
 }catch(error){
  if(dir)await rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>{})
  throw error
 }finally{await reader.close()}
}

export async function renderMovie(staged,{blender,device,signal,run}){
 const {job,dir,output,file,space}=staged
 try{
  signal.throwIfAborted()
  job.status='running'
  await space()
  signal.throwIfAborted()
  await mkdir(output)
  job.path=output
  await run(blender,{FORMA_DEVICE:device},file,dir,(stage,n)=>{
   job.stage=stage
   if(n>0&&n<=job.frames)job.completed=n
  },signal,true)
  for(let i=job.render.first;i<=job.render.last;i++){
   const image=join(output,'frame-'+String(i).padStart(6,'0')+'.png')
   check((await stat(image)).size>0,'A rendered frame is missing.')
  }
  job.completed=job.frames
  job.status='done'
 }catch(error){
  if(signal.aborted)job.status='cancelled'
  else{job.status='error';job.error=error.message}
 }finally{
  await rm(dir,{recursive:true,force:true,maxRetries:4}).catch(()=>{job.cleanupWarning=true})
 }
}
