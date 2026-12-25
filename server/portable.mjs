import {createHash,randomUUID} from 'node:crypto'
import {remapPerformanceActions} from '../src/choreography.js'
import {constants,copyFile,link,lstat,mkdir,open,unlink} from 'node:fs/promises'
import {Readable} from 'node:stream'
import {join} from 'node:path'
import {glbMetadataLength,objValidator,portableReader} from './portableStream.mjs'
import {animationSupport,supportsMotion} from '../src/animationSupport.js'

function fail(message,status=400){throw Object.assign(Error(message),{status})}

// Never use supplied identifiers as workspace keys, paths or links to local projects.
function asCopies(root,assets,existing){
 const names=new Set(existing.map(p=>p.name.toLowerCase()))
 const added=[],sources=new Map()
 function add(project){
  let n=1,name=project.name.slice(0,64)
  while(names.has(name.toLowerCase())){
   const suffix=' ('+(++n)+')'
   name=project.name.slice(0,64-suffix.length).trimEnd()+suffix
  }
  names.add(name.toLowerCase())
  project.id=randomUUID()
  project.name=name
  added.push(project)
 }
 function remap(p){
  if(p.photoAlignment)p.photoAlignment=Object.fromEntries(Object.entries(p.photoAlignment).map(([key,value])=>[assets.get(key).key,value]))
  for(const file of p.files){
   Object.assign(file,assets.get(file.key))
   if(file.originalKey)file.originalKey=assets.get(file.originalKey).key
  }
  p.active=assets.get(p.active)?.key??null
 }
 const instanceIds=new Map((root.instances??[]).map(item=>[item.id,randomUUID()]))
 add(root)
 if(root.mode!=='scene')remap(root)
 else for(const item of root.instances){
  const snapshot=item.motion?.original??item.project
  const signature=JSON.stringify(snapshot)
  let source=sources.get(signature)
  if(!source){
   source=structuredClone(snapshot)
   remap(source)
   add(source)
   sources.set(signature,source)
  }
  item.sourceId=source.id
  for(const p of [item.project,item.motion?.original].filter(Boolean)){
   p.id=source.id
   p.name=source.name
   remap(p)
  }
  if(item.fileKey)item.fileKey=assets.get(item.fileKey).key
  for(const clip of item.performance?.clips??[])Object.assign(clip.file,assets.get(clip.file.key))
  if(item.attachment?.actorId)item.attachment.actorId=instanceIds.get(item.attachment.actorId)
  remapPerformanceActions(item,instanceIds)
  const selected=root.active===item.id
  item.id=instanceIds.get(item.id)
  if(selected)root.active=item.id
 }
 for(const shot of root.director?.shots??[])if(shot.trackId)shot.trackId=instanceIds.get(shot.trackId)??null
 return added
}

async function stageAsset(reader,handle,entry,file,checkAsset,current){
 const hash=createHash('sha256')
 const obj=file.type==='obj'?objValidator():null
 async function write(chunk){
  current()
  hash.update(chunk)
  obj?.push(chunk)
  await handle.writeFile(chunk)
 }
 // The GLB validator needs its JSON chunk, never the embedded binary payload.
 // Image/video checks use signatures. OBJ is inspected incrementally above.
 let prefix=Buffer.alloc(0)
 if(!obj){
  prefix=await reader.read(Math.min(entry.bytes,file.type==='glb'?20:12))
  await write(prefix)
 }
 await reader.consume(entry.bytes-prefix.length,write)
 if(hash.digest('hex')!==entry.sha256)fail('Damaged file: '+file.name)
 if(obj)return obj.finish()
 if(file.type==='glb'){
  // Allocate only after receiving and verifying the entire declared file.
  // An incomplete upload cannot trigger an allocation based on its header.
  const n=glbMetadataLength(prefix,entry.bytes)
  const metadata=Buffer.allocUnsafe(20+n)
  metadata.set(prefix)
  let offset=20
  while(offset<metadata.length){
   const {bytesRead}=await handle.read(metadata,offset,metadata.length-offset,offset)
   if(!bytesRead)fail('Truncated GLB.')
   offset+=bytesRead
  }
  prefix=metadata
 }
 const doc=checkAsset(file.type,prefix,entry.bytes)
 if((file.walkCycle||file.videoMotion)&&!supportsMotion(file.walkCycle?'walk':'take',animationSupport(doc)))
  fail((file.walkCycle?'Missing skeleton or clip: ':'Missing skeleton or clip with valid blendshapes: ')+file.name)
}

async function publish(source,destination){
 // Link and unlink on the same volume so a normal import writes each file
 // once. On volumes without hard links, still require an exclusive new file.
 try{await link(source,destination)}
 catch(error){
  if(!['EPERM','ENOTSUP','EOPNOTSUPP','ENOSYS','EXDEV'].includes(error.code))throw error
  await copyFile(source,destination,constants.COPYFILE_EXCL)
 }
}

export async function importPortable({state,settings,stream,length,bytes,revision,checkAsset,validateEdits}){
 const current=()=>{
  if(settings.active!==state||settings.updating)fail('Settings changed. Reopen the project.',409)
 }
 current()
 const db=await state.workspace.read()
 if(!revision||revision!==db?.revision)fail('Workspace changed. Reload before importing.',409)
 const reader=portableReader(stream??Readable.from([bytes]),length??bytes?.length)
 const staged=new Set(),created=[]
 try{
  let content
  try{content=await reader.manifest(validateEdits)}
  catch(error){
   if(error.status)throw error
   fail('Invalid .forma3d project or embedded asset.')
  }
  const assets=new Map()
  for(const entry of content.entries){
   const file=content.files.get(entry.key)
   assets.set(entry.key,{key:randomUUID()+'.'+file.type,size:entry.bytes})
  }
  const projects=asCopies(content.project,assets,db.projects)
  const next={...db,projects:[...db.projects,...projects],current:content.project.id,writeId:randomUUID()}
  if(Buffer.byteLength(JSON.stringify(next))>12*1024*1024)fail('This import would exceed the workspace size limit.')
  const folder=join(state.data,'assets')
  current()
  await mkdir(folder,{recursive:true})
  if(!(await lstat(folder)).isDirectory())fail('Use a local asset folder without links.')
  const pending=[]
  for(const entry of content.entries){
   current()
   const {key}=assets.get(entry.key)
   const path=join(folder,'.portable-'+key+'.tmp')
   const handle=await open(path,'wx+')
   staged.add(path)
   try{await stageAsset(reader,handle,entry,content.files.get(entry.key),checkAsset,current)}
   finally{await handle.close()}
   pending.push({path,key})
  }
  await reader.finish()
  for(const {path,key} of pending){
   current()
   const destination=join(folder,key)
   await publish(path,destination)
   created.push(destination)
   await unlink(path)
   staged.delete(path)
  }
  current()
  await state.workspace.save(next)
  return {revision:next.writeId,current:next.current,projects}
 }catch(error){
  await Promise.allSettled([...staged,...created].map(path=>unlink(path)))
  if(error instanceof SyntaxError)fail('Invalid .forma3d project or embedded asset.')
  throw error
 }finally{
  await reader.close().catch(()=>{})
 }
}
