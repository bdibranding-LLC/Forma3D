import http from 'node:http'
import {validPose} from '../src/poses.js'
import {validNecklace,necklaceDefaults} from '../src/wardrobe.js'
import {validPiercings,piercingLimits} from '../src/piercings.js'
import {validWristwear} from '../src/wristwear.js'
import {validRings} from '../src/rings.js'
import {isBeardStyle} from '../src/beardStyles.js'
import {facialHairSettings} from '../src/facialHair.js'
import {validHairline,isAdjusted} from '../src/hairline.js'
import {validLighting,renderSizes} from '../src/renderSettings.js'
import {randomUUID} from 'node:crypto'
import {writeFile,mkdir,stat} from 'node:fs/promises'
import {createWorkspaceStore} from './workspace.mjs'
import {validSculpt,sculptFor} from '../src/sculpt.js'
import {createReadStream,existsSync,readFileSync,statSync} from 'node:fs'
import {join,extname,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {spawn} from 'node:child_process'
const root=fileURLToPath(new URL('../',import.meta.url))
const blender=process.env.FORMA_BLENDER||'C:\\Program Files\\Blender Foundation\\Blender 5.2\\blender.exe'
const mime={'.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.webp':'image/webp','.obj':'text/plain','.glb':'model/gltf-binary','.mp4':'video/mp4','.webm':'video/webm','.css':'text/css','.js':'text/javascript','.html':'text/html','.woff2':'font/woff2','.json':'application/json','.svg':'image/svg+xml'}
const keyPattern=/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp|mp4|webm|obj|glb)$/
function demand(ok,message='Invalid request',status=400){if(!ok)throw Object.assign(new Error(message),{status})}
export function checkAsset(type,b){
 const bad='Choose a valid PNG, JPEG, WebP, MP4, WebM, self-contained GLB or plain OBJ.'
 demand(b.length>=8,bad)
 if(type==='glb'){
  demand(b.length>20&&b.toString('ascii',0,4)==='glTF'&&b.readUInt32LE(4)===2&&b.readUInt32LE(8)===b.length&&b.toString('ascii',16,20)==='JSON','Invalid binary glTF 2.0 file.')
  const n=b.readUInt32LE(12)
  demand(n<=b.length-20,'Truncated GLB.')
  const data=JSON.parse(b.toString('utf8',20,20+n))
  demand(!!data.meshes?.length&&[...(data.buffers||[]),...(data.images||[])].every(x=>!x.uri||/^data:/i.test(x.uri)),'Embed all geometry and textures in a single GLB file.')
 }else if(type==='obj'){
  const txt=b.toString('utf8')
  demand(/^v\s+[-+.\d]/m.test(txt)&&/^f\s+\d/m.test(txt)&&!/^\s*(mtllib|call|csh)\b/im.test(txt),'Use an OBJ with faces and no external material library, or export a self-contained GLB.')
 }else demand(({png:b.readUInt32BE(0)===0x89504e47,jpg:b.readUInt16BE(0)===65496,jpeg:b.readUInt16BE(0)===65496,webp:b.toString('ascii',8,12)==='WEBP',mp4:b.toString('ascii',4,8)==='ftyp',webm:b.readUInt32BE(0)===0x1a45dfa3})[type]===true,bad)
}
async function body(req,max=4*1024*1024){
 const chunks=[];let size=0
 for await(const chunk of req){size+=chunk.length;demand(size<=max,'File exceeds the upload limit.',413);chunks.push(chunk)}
 return Buffer.concat(chunks)
}
function send(res,data,status=200){res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(data))}
async function stream(req,res,path){
 const info=await stat(path);demand(info.isFile(),'File not found',404)
 const size=info.size;const headers={'Content-Type':mime[extname(path)]||'application/octet-stream','Accept-Ranges':'bytes','Cache-Control':'no-cache'}
 let start=0,end=size-1
 const match=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range||'')
 if(match){start=Number(match[1]);if(match[2])end=Math.min(end,Number(match[2]));demand(start<=end,'Invalid range',416);headers['Content-Range']='bytes '+start+'-'+end+'/'+size}
 res.writeHead(match?206:200,{...headers,'Content-Length':end-start+1})
 if(req.method==='HEAD')return res.end()
 const input=createReadStream(path,{start,end});input.on('error',()=>res.destroy());res.on('close',()=>input.destroy());input.pipe(res)
}
const validVector=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000)
const catalog=join(root,'public','hair','catalog.json')
const hairRoots=new Map(existsSync(catalog)?JSON.parse(readFileSync(catalog,'utf8')).styles.map(row=>[row.root,row.id]):[])

// Browser resources come from the built app. Finding source data alone
// doesn't mean a fresh build includes the corresponding previews.
function installedAssets(){
 const built=(...paths)=>paths.every(path=>existsSync(join(root,'dist',path)))
 const local=(...paths)=>paths.every(path=>existsSync(join(root,path)))
 const template=local('studio/Brandon-Hair-v48/Brandon-hair-v48.blend',
  'src/ringFit.json','src/wristFit.json','worker/eye_guides.json','worker/mustache_guides.json','worker/ear_drape.json')&&
  built('studio/poses.json','studio/brandon.glb','studio/photo-lips/brandon.glb','studio/relaxed-lips/brandon.glb',
   'reference/meshy-original.glb','portraits/2-37.png')
 return {
  template,
  hair:hairRoots.size>0&&built('hair/forma-tags.json','hair/scalp.json','hair/portraits','hair/models'),
  moves:built('moves.json','studio/motions.bin','studio/motions.json'),
  reel:built('studio-reel.mp4')
 }
}
export function checkHair({source,hair,hairFit,parts,hairColor=null,hairline=null}){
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
export function checkRender(value){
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
 const pose=value.pose===undefined?{}:{pose:value.pose}
 return {preset,exposure,quality,width,height,camera:{position,quaternion,target,fov},...pose}
}
function runBlender(job,dir,progress){
 return new Promise((ok,fail)=>{
  const child=spawn(blender,['--background','--factory-startup','--disable-autoexec','--python-exit-code','1','--python',join(root,'worker','build.py'),'--',job],{cwd:root,windowsHide:true,timeout:900000,env:{...process.env,TEMP:dir,TMP:dir}})
  let msg='',tail=''
  for(const pipe of [child.stdout,child.stderr])pipe.on('data',buf=>{
   msg=(msg+buf).slice(-2500)
   if(progress&&pipe===child.stdout){
    const lines=(tail+buf).split(/\r?\n/)
    tail=lines.pop().slice(-64)
    for(const line of lines){
     const stage=/^FORMA_STAGE (preparing|lighting|sampling)$/.exec(line)
     if(stage)progress(stage[1])
    }
   }
  })
  child.on('error',fail);child.on('close',code=>code===0?ok():fail(new Error(msg||'Blender stopped before saving.')))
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
export function buildNecklaceJob(assets,source,value){
 if(value==null)return undefined
 demand(source==='brandon'&&validNecklace(value)&&value.enabled,'Check the necklace dimensions, colors and placement.')
 const settings=Object.fromEntries(Object.keys(necklaceDefaults).map(k=>[k,value[k]]))
 if(value.shape==='import'&&value.pendant){
  const file=join(assets,value.pendantKey)
  demand(keyPattern.test(value.pendantKey)&&existsSync(file),'The imported pendant is missing.')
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
   demand(keyPattern.test(piece.piercingKey)&&existsSync(file),'The imported piercing is missing.')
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
 return parts.map(({key,position,rotation,scale,name,fitFeet,fitBody,kind,outfitColors,hiddenLayers})=>{
  demand(keyPattern.test(key)&&/\.(obj|glb)$/.test(key)&&existsSync(join(assets,key)),'A mesh is missing.')
  demand(validVector(position)&&validVector(rotation)&&Number.isFinite(scale)&&scale>0&&scale<=10000,'Check the mesh transforms.')
  demand(fitFeet===undefined||typeof fitFeet==='boolean','Check the footwear settings.')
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
   ...(hiddenLayers?{hiddenLayers}:{}),...(kind==='Top'&&!fitBody?{kind}:{}),
   ...(fitFeet?{fitFeet:true}:{}),...(fitBody?{fitBody}:{}),...checkOutfitColors(outfitColors,kind,fitFeet,fitBody)}
 })
}
export function createApp(data=join(root,'data')){
 const installed=installedAssets()
 const assets=join(data,'assets'), workspace=createWorkspaceStore(data),jobs=new Map()
 let queue=Promise.resolve()
 return http.createServer(async(req,res)=>{
  try{
   const host=req.headers.host
   demand(['127.0.0.1:'+req.socket.localPort,'localhost:'+req.socket.localPort].includes(host),'Local access only.',403)
   if(req.method==='POST'||req.headers.origin)demand(req.headers.origin==='http://'+host,'Use the local Forma window.',403)
   const path=decodeURIComponent(new URL(req.url,'http://'+host).pathname)
   res.setHeader('X-Content-Type-Options','nosniff')
   res.setHeader('Cross-Origin-Resource-Policy','same-origin')
   res.setHeader('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'")
   if(path==='/api/health')return send(res,{ok:true,app:'Forma',blender:existsSync(blender),assets:installed,wardrobe:1,piercings:2,wristwear:1,rings:1})
   if(req.method==='POST'){
    await mkdir(assets,{recursive:true})
    if(path.startsWith('/api/assets/')){
     const type=path.slice(12);const b=await body(req,200*1024*1024)
     checkAsset(type,b);const key=randomUUID()+'.'+type
     await writeFile(join(assets,key),b,{flag:'wx'});return send(res,{key},201)
    }
    const input=JSON.parse((await body(req,path==='/api/workspace'?12*1024*1024:undefined)).toString())
    if(path==='/api/workspace')return send(res,await workspace.save(input))
    if(path==='/api/build'){
     const {source,move,shirt,parts,hairInfo}=input
     const {hair,hairFit,hairColor,hairline}=checkHair(input)
     const beard=checkBeard(input)
     demand(input.relaxedLips===undefined||typeof input.relaxedLips==='boolean','Choose a valid lip setting.')
     const relaxedLips=source==='brandon'&&input.relaxedLips===true
     demand(input.matchedLips===undefined||typeof input.matchedLips==='boolean','Choose a valid lip preset.')
     demand(validSculpt(input.sculpt),'Check face adjustments and eye color.')
     const matchedLips=relaxedLips&&input.matchedLips===true
     const sculpt=source==='brandon'?sculptFor(input):undefined
     const render=checkRender(input.render)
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
     demand(existsSync(blender),'Blender 5.2 was not found. Set FORMA_BLENDER to its executable.',503)
     const id=randomUUID(),dir=join(data,'jobs',id),file=join(dir,'job.json')
     const basename=String(input.name||'Character').replace(/[^a-z0-9_-]/gi,'_').slice(0,50)
     const output=join(root,'exports',basename+'-'+new Date().toISOString().slice(0,19).replace(/:/g,'')+'-'+id.slice(0,8)+(render?'.png':'.blend'))
     await mkdir(dir,{recursive:true});await mkdir(join(root,'exports'),{recursive:true})
     await writeFile(file,JSON.stringify({source,move,hair,hairFit,hairInfo,hairColor,hairline,beard,...facialHairSettings(input),relaxedLips,matchedLips,sculpt,shirt,parts:list,necklace,piercings,wristwear,rings,output,render}))
     const job={id,status:'queued'};jobs.set(id,job)
     if(render)job.render=render
     queue=queue.then(async()=>{
       job.status='running'
       await runBlender(file,dir,render?stage=>{job.stage=stage}:null)
       demand((await stat(output)).size>0,'Output missing.')
       if(render)job.image='/api/render/'+id+'.png'
       job.path=output;job.status='done'
     }).catch(e=>{job.status='error';job.error=e.message})
     return send(res,job,202)
    }
   }
   demand(['GET','HEAD'].includes(req.method),'Unknown endpoint.',404)
   if(path==='/api/workspace')return send(res,await workspace.read())
   if(path==='/api/recovery')return send(res,await workspace.list())
   if(path.startsWith('/api/recovery/'))return send(res,await workspace.recover(path.slice('/api/recovery/'.length)))
   if(path.startsWith('/api/render/')){
    const key=path.slice('/api/render/'.length)
    const job=jobs.get(key.slice(0,-4))
    demand(job?.status==='done'&&job.render&&job.image===path,'Rendered image unavailable.',404)
    return await stream(req,res,job.path)
   }
   if(path.startsWith('/api/assets/')){const key=path.slice(12);demand(keyPattern.test(key));return await stream(req,res,join(assets,key))}
   if(path.startsWith('/api/build/')){const job=jobs.get(path.slice(11));demand(job,'Job not found. Check the exports folder.',404);return send(res,job)}
   const dist=join(root,'dist'),file=resolve(dist,'.'+(path==='/'?'/index.html':path))
   demand(file.startsWith(dist+sep)&&!file.slice(dist.length).includes(':'),'Not found',404)
   await stream(req,res,file)
  }catch(e){
   if(res.headersSent)return res.destroy()
   const status=e.status||(e.code==='ENOENT'?404:e instanceof SyntaxError?400:500)
   send(res,{error:status===500?'Could not read or save local data. '+e.message:e.message},status)
  }
 })
}
