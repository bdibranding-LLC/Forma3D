import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdir,open,unlink} from 'node:fs/promises'
import {join} from 'node:path'
import {readPortable} from '../src/portableProject.js'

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
  const selected=root.active===item.id
  item.id=randomUUID()
  if(selected)root.active=item.id
 }
 return added
}

export async function importPortable({state,settings,bytes,revision,checkAsset,validateEdits}){
 const current=()=>{
  if(settings.active!==state||settings.updating)fail('Settings changed. Reopen the project.',409)
 }
 current()
 const db=await state.workspace.read()
 if(!revision||revision!==db?.revision)fail('Workspace changed. Reload before importing.',409)
 const assets=new Map(),pending=[]
 let content
 try{
  content=readPortable(bytes,bytes.length,validateEdits)
  for(const entry of content.entries){
   const file=content.files.get(entry.key)
   const data=bytes.subarray(entry.offset,entry.offset+entry.bytes)
   if(createHash('sha256').update(data).digest('hex')!==entry.sha256)fail('Damaged file: '+file.name)
   const doc=checkAsset(file.type,data)
   if((file.walkCycle||file.videoMotion)&&(!doc.skins?.some(s=>s.joints?.length)||
     !doc.animations?.some(a=>a.channels?.length&&a.samplers?.length)))fail('Missing skeleton or clip: '+file.name)
   const key=randomUUID()+'.'+file.type
   assets.set(entry.key,{key,size:entry.bytes})
   pending.push({key,data})
  }
 }catch(error){
  if(error.status===400)throw error
  fail('Invalid .forma3d project or embedded asset.')
 }
 const projects=asCopies(content.project,assets,db.projects)
 const next={...db,projects:[...db.projects,...projects],current:content.project.id,writeId:randomUUID()}
 if(Buffer.byteLength(JSON.stringify(next))>12*1024*1024)fail('This import would exceed the workspace size limit.')
 const folder=join(state.data,'assets'),created=[]
 current()
 await mkdir(folder,{recursive:true})
 if(!(await lstat(folder)).isDirectory())fail('Use a local asset folder without links.')
 try{
  for(const {key,data} of pending){
   current()
   const file=join(folder,key)
   const handle=await open(file,'wx')
   created.push(file)
   try{await handle.writeFile(data)}finally{await handle.close()}
  }
  current()
  await state.workspace.save(next)
 }catch(error){
  await Promise.allSettled(created.map(file=>unlink(file)))
  throw error
 }
 return {revision:next.writeId,current:next.current,projects}
}
