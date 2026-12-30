import {randomUUID} from 'node:crypto'
import {mkdir,readFile,readdir,rename,writeFile,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {createKeyStore} from './provider-keys.mjs'
import {meshy} from './meshy.mjs'
import {tripo} from './tripo.mjs'
import {cleanDownload,cleanupPreview} from './modelCleanup.mjs'

const providers={meshy,tripo}
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const maxModel=200*1024*1024
const viewNames=['front','left','back','right']
const maxImageChars=16*1024*1024
export const generationUploadLimit=viewNames.length*maxImageChars+16384
function requireValue(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}

// Signed URLs are provided by the service, never by a browser or a task file.
// They receive neither the API key nor any headers from the original request.
async function modelBytes(adapter,url,fetcher,checkAsset){
 const invalid='Could not download the generated GLB. Check the task in the provider dashboard.'
 let address
 try{address=new URL(url)}catch{throw Error(invalid)}
 requireValue(address.protocol==='https:'&&!address.username&&!address.password&&!address.port&&
  adapter.acceptsHost(address.hostname),invalid)
 const res=await fetcher(address.href,{redirect:'error',signal:AbortSignal.timeout(120000)})
 const size=Number(res.headers.get('content-length'))
 if(!res.ok||!res.body||size>maxModel){
  await res.body?.cancel()
  throw Error(size>maxModel?'The generated model exceeds 200 MB.':invalid)
 }
 const chunks=[]
 let length=0
 for await(const chunk of res.body){
  length+=chunk.length
  requireValue(length<=maxModel,'The generated model exceeds 200 MB.')
  chunks.push(chunk)
 }
 const bytes=Buffer.concat(chunks,length)
 try{checkAsset('glb',bytes)}
 catch{throw Error('The provider did not return a self-contained GLB. Check the model in your provider dashboard.')}
 return bytes
}

function inputImage(value){
 const prefix='data:image/png;base64,'
 requireValue(typeof value==='string'&&value.startsWith(prefix),'Choose a valid photo for each view.')
 requireValue(value.length<=maxImageChars,'Choose a smaller image.')
 const encoded=value.slice(prefix.length),image=Buffer.from(encoded,'base64')
 requireValue(image.length>32&&image.subarray(0,8).toString('hex')==='89504e470d0a1a0a'&&
  image.toString('base64')===encoded&&image.readUInt32BE(8)===13&&
  image.subarray(-12).toString('hex')==='0000000049454e44ae426082'&&
  image.toString('ascii',12,16)==='IHDR'&&[16,20].every(i=>{
   const n=image.readUInt32BE(i)
   return n>=32&&n<=2048
  }),'Choose an image between 32 and 2048 pixels per side.')
 return {image,mime:'image/png'}
}

// Validate every slot before the first upload. Keep labels attached when a
// middle view is empty so Tripo doesn't mistake a back view for the left.
function inputImages({image,images}){
 if(images===undefined)return [inputImage(image)]
 requireValue(image===undefined&&Array.isArray(images)&&images.length===viewNames.length,
  'Choose one photo or a set of front, left, back and right views.')
 requireValue(images[0]!=null,'Choose a front view first.')
 const photos=[]
 for(const [index,value] of images.entries()){
  if(value===null)continue
  const photo=inputImage(value)
  requireValue(!photos.some(p=>p.image.equals(photo.image)),'Choose a different photo for each view.')
  photos.push({...photo,view:viewNames[index]})
 }
 requireValue(photos.length>=2,'Choose at least two views.')
 return photos
}

async function replace(file,job){
 const temp=file+'.'+randomUUID()+'.tmp'
 try{
  await writeFile(temp,JSON.stringify(job),{flag:'wx',flush:true})
  await rename(temp,file)
 }catch(error){await unlink(temp).catch(()=>{});throw error}
}
function summary(job){
 const {id,provider,projectId,stage,created,status,progress,asset,error,taskId,imageCount=1}=job
 return {id,provider,projectId,stage,created,status,progress,asset,error,taskId,imageCount}
}

export function createGeneration(base,settings,checkAsset,{fetcher=fetch,keys=createKeyStore(base)}={}){
 const pending=new Map(),cleaning=new Set(),previews=cleanupPreview()
 async function handle(action,input,active){
  const {data,scope}=active
  const {provider,projectId,stage,id}=input
  const dir=join(data,'generation')
  function online(){
   requireValue(scope===settings.active.scope,'The workspace changed. Reload Forma.',409)
   requireValue(settings.active.preferences.localOnly===false,'Turn off local-only mode in Settings before contacting a provider.',403)
  }
  const remote=(url,options={})=>{
   online()
   return fetcher(url,{...options,redirect:'error',signal:options.signal??AbortSignal.timeout(60000)})
  }
  const status=async()=>({keys:await keys.status(),remember:process.platform==='win32',multiView:true,localOnly:settings.active.preferences.localOnly})
  if(action==='providers')return status()
  if(['save','remove','check','start'].includes(action)){
   requireValue(typeof provider==='string'&&Object.hasOwn(providers,provider),'Choose Meshy or Tripo3D.')
   if(action==='save'){
    await keys.set(provider,input.key,input.remember===true)
    return status()
   }
   if(action==='remove'){
    await keys.remove(provider)
    return status()
   }
   if(action==='check'){
    online()
    const key=await keys.get(provider)
    requireValue(key,'Add an API key first.')
    await providers[provider].check(key,remote)
    return {ok:true}
   }
  }
  // Keep head (1), body (3) and object (4) jobs in separate project histories.
  requireValue(typeof projectId==='string'&&projectId.length>0&&projectId.length<=128&&[1,3,4].includes(stage),'Select a project and generation type.')
  if(action==='recent'){
   let files
   try{files=await readdir(dir)}catch(e){if(e.code==='ENOENT')return {jobs:[]};throw e}
   const jobs=[]
   let unreadable=false
   for(const name of files){
    if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue
    let job
    try{job=JSON.parse(await readFile(join(dir,name),'utf8'))}
    catch{unreadable=true;continue}
    if(job?.id!==name.slice(0,-5)||!Object.hasOwn(providers,job.provider)){
     unreadable=true;continue
    }
    if(job.projectId===projectId&&job.stage===stage)jobs.push(summary(job))
   }
   return {jobs:jobs.sort((a,b)=>b.created-a.created),unreadable}
  }
  requireValue(['start','poll','clean','accept'].includes(action)&&typeof id==='string'&&uuid.test(id),'Invalid generation request.')
  const file=join(dir,id+'.json')
  function matching(job){
   requireValue(job.projectId===projectId&&job.stage===stage&&job.id===id&&
    Object.hasOwn(providers,job.provider)&&(action!=='start'||provider===job.provider),'No matching generation found.',404)
   return job
  }
  if(action==='clean'||action==='accept'){
   if(action==='accept')requireValue(typeof input.preview==='string'&&uuid.test(input.preview),'Choose a cleanup preview.')
   requireValue(!pending.has(file)&&!cleaning.has(file),'Wait for this task to finish.',409)
   cleaning.add(file)
   try{
    const job=matching(JSON.parse(await readFile(file,'utf8')))
    const unchanged=()=>requireValue(settings.active===active&&!settings.updating,'Settings changed. Reopen this task.',409)
    unchanged()
    return await cleanDownload(job,active,checkAsset,unchanged,updated=>replace(file,updated),previews,
     action==='accept'?input.preview:undefined)
   }finally{cleaning.delete(file)}
  }
  if(pending.has(file))return matching(await pending.get(file))
  async function run(){
   if(action==='start'){
    requireValue(input.confirmed===true,'Confirm the image upload and provider credit charge.')
    online()
    const key=await keys.get(provider)
    requireValue(key,'Add an API key first.')
    const photos=inputImages(input)
    // Reserve the request ID before contacting a paid endpoint. A lost reply
    // must never turn into a second automatically submitted generation.
    const job={id,projectId,stage,provider,imageCount:photos.length,created:Date.now(),status:'submitting',progress:0}
    await mkdir(dir,{recursive:true})
    try{await writeFile(file,JSON.stringify(job),{flag:'wx',flush:true})}
    catch(e){
     if(e.code==='EEXIST')return summary(matching(JSON.parse(await readFile(file,'utf8'))))
     throw e
    }
    try{
     job.taskId=await providers[provider].submit(key,photos,remote)
     job.status='pending'
    }catch(e){
     job.status='error'
     job.error=e.message
    }
    await replace(file,job)
    return summary(job)
   }
   const job=matching(JSON.parse(await readFile(file,'utf8')))
   if(job.status!=='pending')return summary(job)
   online()
   const adapter=providers[job.provider],key=await keys.get(job.provider)
   requireValue(key,'Reconnect this provider to resume the task.')
   const next=await adapter.poll(key,job.taskId,remote,job.imageCount)
   if(next.status==='done'){
    const bytes=await modelBytes(adapter,next.url,remote,checkAsset).catch(e=>{
     if(e.status===400)throw e
     throw Error('Could not download the GLB. Resume the existing task to try again.')
    })
    const assetKey=randomUUID()+'.glb'
    await mkdir(join(data,'assets'),{recursive:true})
    await writeFile(join(data,'assets',assetKey),bytes,{flag:'wx'})
    job.asset={key:assetKey,size:bytes.length}
   }
   if(next.status==='error')job.error=next.error
   job.status=next.status
   job.progress=next.progress
   if(job.status!=='pending')await replace(file,job)
   return summary(job)
  }
  pending.set(file,run())
  try{return await pending.get(file)}finally{pending.delete(file)}
 }
 const request=async(action,input,active)=>{
  requireValue(input&&typeof input==='object'&&!Array.isArray(input),'Invalid generation request.')
  try{return await handle(action,input,active)}
  catch(error){
   if(error.code==='ENOENT')requireValue(false,'Generation record not found.',404)
   if(error.code||error instanceof TypeError||error instanceof SyntaxError||error.name==='TimeoutError')
    requireValue(false,'Could not complete the request. Check your connection and local storage. Resume existing jobs before starting a new one.',502)
   throw Object.assign(error,{status:error.status||400})
  }
 }
 request.dispose=()=>previews.discard()
 request.busy=()=>pending.size>0||cleaning.size>0
 return request
}
