import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdtemp,readFile,rm,unlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {blenderEnvironment,blenderExecutable} from './studio.mjs'
import {cleanupRecord,importOptions,cleanupOptions,modelKinds} from '../src/cleanupProfiles.js'

const script=resolve(import.meta.dirname,'../worker/clean_generated.py')
const keyPattern=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.glb$/
const hash=b=>createHash('sha256').update(b).digest('hex')
function ensure(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}
function embeddedModel(bytes,checkAsset){
 const doc=checkAsset('glb',bytes)
 ensure(doc.asset?.version==='2.0'&&doc.scenes?.length===1&&Array.isArray(doc.meshes)&&
  [...(doc.images||[]),...(doc.buffers||[])].every(v=>!Object.hasOwn(v,'uri')||
   typeof v.uri==='string'&&/^data:[\w.+/-]+;base64,[A-Za-z0-9+/]+=*$/.test(v.uri)),
  'Cleanup needs one scene with embedded geometry and textures.')
 return doc
}
async function model(folder,key,checkAsset){
 const info=await lstat(join(folder,key))
 ensure(info.isFile()&&info.nlink===1&&info.size<=200*1024*1024,'Use an ordinary GLB up to 200 MB.')
 const bytes=await readFile(join(folder,key))
 ensure(bytes.length===info.size,'The model changed during cleanup. Try again.',409)
 return {bytes,doc:embeddedModel(bytes,checkAsset)}
}

let working=false
async function processModel(bytes,options,preferences,checkAsset){
 const blender=blenderExecutable(preferences.blenderPath)
 ensure(blender,'Choose Blender 5.2 in Settings to run model cleanup or create extra game files.',503)
 ensure(!working,'Another model is being processed. Try again when it finishes.',409)
 working=true
 let dir
 try{
  dir=await mkdtemp(join(tmpdir(),'forma-clean-'))
  const [source,output,config,report]=['source.glb','clean.glb','options.json','report.json'].map(name=>join(dir,name))
  await Promise.all([writeFile(source,bytes,{flag:'wx'}),writeFile(config,JSON.stringify(options),{flag:'wx'})])
  const ok=await new Promise(done=>{
   const child=spawn(blender,['--background','--factory-startup','--disable-autoexec','--offline-mode','--threads','2',
    '--python-exit-code','1','--python',script,'--',source,output,config,report],
    {cwd:dir,env:{...blenderEnvironment(),TEMP:dir,TMP:dir},timeout:300000,windowsHide:true,stdio:'ignore'})
   child.once('error',()=>done(false))
   child.once('close',code=>done(code===0))
  })
  ensure(ok,'Blender could not process this model. Check the file and Blender settings.')
  const data=JSON.parse(await readFile(report,'utf8'))
  const files={}
  const names=options.collision||options.lods
   ?[...(options.lods&&!data.skipped.includes('lods')?['lod1','lod2']:[]),...(options.collision?['collision']:[])]
   :['clean']
  for(const name of names)files[name]=(await model(dir,name+'.glb',checkAsset)).bytes
  return {data,files}
 }catch(error){
  if(error.status)throw error
  ensure(false,'Could not prepare model files. Check Blender and available disk space.')
 }finally{
  working=false
  if(dir)await rm(dir,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
 }
}

// Keep just one unaccepted preview per editor server. It expires even if
// the tab closes. Saved project assets are never part of this cleanup.
export function cleanupPreview(){
 let current
 function discard(item=current){
  if(!item)return
  if(item===current)current=null
  clearTimeout(item.timer)
  return unlink(item.path).catch(()=>{})
 }
 async function stage(binding,cleanup,buffer,materialMap){
  const token=randomUUID(),path=join(tmpdir(),'forma-preview-'+randomUUID()+'.glb')
  await writeFile(path,buffer,{flag:'wx',mode:0o600})
  const item={binding,cleanup,path,token,digest:hash(buffer),materialMap}
  discard()
  current=item
  item.timer=setTimeout(()=>discard(item),600000)
  item.timer.unref()
  return {preview:token,cleanup,...(materialMap?{materialMap}:{})}
 }
 async function accept(binding,token,folder,unchanged,save){
  const item=current
  ensure(item&&item.binding===binding&&item.token===token,'This preview expired or changed. Run cleanup again.',409)
  current=null
  const buffer=await readFile(item.path).finally(()=>discard(item))
  ensure(hash(buffer)===item.digest,'The preview changed. Run cleanup again.',409)
  const key=randomUUID()+'.glb',path=join(folder,key)
  unchanged()
  await writeFile(path,buffer,{flag:'wx'})
  try{
   unchanged()
   await save({key,digest:item.digest,cleanup:item.cleanup})
  }catch(error){await unlink(path).catch(()=>{});throw error}
  return {asset:{key,size:buffer.length},cleanup:item.cleanup,...(item.materialMap?{materialMap:item.materialMap}:{})}
 }
 return {stage,accept,discard}
}

// Resolve only the recorded local download. No URL, filesystem path, model
// key, Blender argument or processing option is accepted from the request.
export async function cleanDownload(job,state,checkAsset,unchanged,save,previews,acceptToken){
 const {preferences,data}=state
 const profile=preferences.cleanupProfiles[preferences.gameProfile]
 ensure(profile.enabled,'Turn on automatic cleanup in Game Development first.')
 const options=importOptions(preferences,job.stage)
 const folder=join(data,'assets')
 ensure(job.status==='done'&&typeof job.asset?.key==='string'&&keyPattern.test(job.asset.key)&&Number.isSafeInteger(job.asset.size)&&
  (await lstat(folder)).isDirectory(),'No completed model for this task.')
 return cleanModel({state,checkAsset,options,unchanged,previews,acceptToken,folder,key:job.asset.key,
  source:job.id,size:job.asset.size,copies:job.copies,
  save:(fingerprint,copy)=>save({...job,copies:{...job.copies,[fingerprint]:copy}})})
}

// Imported models are ordinary workspace files. A review token is tied to
// the exact source bytes, workspace, kind and active profile settings.
export async function cleanImport(input,state,checkAsset,unchanged,previews){
 ensure(input&&typeof input==='object'&&!Array.isArray(input)&&
  Object.keys(input).every(name=>['key','kind','preview'].includes(name)),'Invalid cleanup request.')
 const {key,kind,preview:acceptToken}=input,folder=join(state.data,'assets')
 ensure(typeof key==='string'&&keyPattern.test(key)&&(await lstat(folder)).isDirectory(),'Choose a local GLB.')
 ensure(modelKinds.includes(kind)||kind==='part','Select an object, character, head or part.')
 ensure(acceptToken===undefined||typeof acceptToken==='string'&&/^[a-f0-9-]{36}$/.test(acceptToken),'Choose a cleanup preview.')
 const options=cleanupOptions(state.preferences,kind)
 return cleanModel({state,checkAsset,options,unchanged,previews,acceptToken,folder,key,source:'import',save:()=>{}})
}

async function cleanModel({state,checkAsset,options,unchanged,previews,acceptToken,folder,key,source,size,copies,save}){
 const {bytes,doc}=await model(folder,key,checkAsset)
 unchanged()
 ensure(size===undefined||size===bytes.length,'The original file changed.')
 if(doc.skins?.length||doc.animations?.length||doc.meshes.some(m=>m.primitives?.some(p=>p.targets?.length)))
  return {protected:true}
 const fingerprint=hash(JSON.stringify([1,hash(bytes),options]))
 const binding=JSON.stringify([state.scope,source,key,fingerprint])
 if(acceptToken!==undefined){
  return previews.accept(binding,acceptToken,folder,unchanged,copy=>save(fingerprint,copy))
 }
 const cached=copies?.[fingerprint]
 if(cached&&typeof cached.key==='string'&&keyPattern.test(cached.key)&&cached.key!==key&&cleanupRecord(cached.cleanup)){
  const file=await model(folder,cached.key,checkAsset).catch(()=>null)
  if(file&&hash(file.bytes)===cached.digest){
   unchanged()
   return {asset:{key:cached.key,size:file.bytes.length},cleanup:cleanupRecord(cached.cleanup)}
  }
 }
 const {data:report,files}=await processModel(bytes,options,state.preferences,checkAsset)
 unchanged()
 const cleanup=cleanupRecord({...report,profile:options.profile,kind:options.kind,yaw:options.yaw})
 ensure(cleanup,'Blender returned an incomplete cleanup report.')
 if(!cleanup.applied.length||files.clean.equals(bytes))return {cleanup}
 const materialMap=source==='import'&&options.kind==='prop'&&doc.materials?.length?
  cleanupMaterialMap(doc.materials,checkAsset('glb',files.clean).materials??[]):undefined
 return previews.stage(binding,cleanup,files.clean,materialMap)
}

// Blender can reorder or remove slots. Never carry a paint edit to another
// surface just because its new index matches an old one.
export function cleanupMaterialMap(before,after){
 function uniqueNames(items){
  const names=new Map()
  items.forEach(({name},index)=>{
   if(typeof name==='string'&&name.trim())names.set(name,names.has(name)?null:index)
  })
  return names
 }
 const names=uniqueNames(after),result={}
 for(const [name,index] of uniqueNames(before)){
  const target=names.get(name)
  if(index!=null&&target!=null)result[index]=target
 }
 return result
}

export async function companionFiles(bytes,preferences,checkAsset){
 const doc=embeddedModel(bytes,checkAsset)
 ensure(!doc.skins?.length&&!doc.animations?.length&&!doc.meshes.some(m=>m.primitives?.some(p=>p.targets?.length)),
  'Extra files require a static prop.')
 const {lods,collision}=preferences.cleanupProfiles[preferences.gameProfile]
 const {files,data}=await processModel(bytes,{kind:'prop',lods,collision},preferences,checkAsset)
 const companions=Object.entries(files).map(([role,content])=>({
  role,file:role+'.glb',bytes:content.length,sha256:hash(content)
 }))
 return {files,companions,lodsSkipped:data.skipped.includes('lods')}
}
