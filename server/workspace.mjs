import {createHash,randomUUID} from 'node:crypto'
import {mkdir,readFile,readdir,rename,stat,unlink,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'

const LIMIT=30
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const validId=id=>typeof id==='string'&&UUID.test(id)
const backupId=id=>/^\d{13}-/.test(id)&&(validId(id.slice(14))||/^legacy-[a-f0-9]{64}$/.test(id.slice(14)))
const conflict='Another window saved this workspace. Reload the saved version or keep a separate copy of your edits.'
function fail(status,message){throw Object.assign(new Error(message),{status})}
function valid(db){
 return db?.version===1&&typeof db.current==='string'&&db.current.length>0&&
  Array.isArray(db.projects)&&db.projects.every(p=>typeof p?.id==='string')&&
  db.projects.some(p=>p.id===db.current)&&
  (db.versions===undefined||!!db.versions&&typeof db.versions==='object'&&!Array.isArray(db.versions))
}

// The legacy workspace has no revision. Derive a stable token without changing
// the file just because someone opened a renderer or a second browser tab.
function decode(raw){
 const {_parentRevision,writeId,...db}=JSON.parse(raw)
 if(!valid(db))throw new Error('The saved workspace is invalid.')
 if(!validId(db.revision))db.revision='legacy-'+createHash('sha256').update(raw).digest('hex')
 return {db,parent:_parentRevision,raw}
}

async function atomicWrite(file,raw){
 const tmp=file+'.'+randomUUID()+'.tmp'
 try{
  await writeFile(tmp,raw,{flag:'wx',flush:true})
  await rename(tmp,file)
 }catch(error){
  await unlink(tmp).catch(()=>{})
  throw error
 }
}

// A single local server services all windows. Serialize the read, comparison,
// backup and commit together. Never let a failed write block future requests.
const queues=new Map()
function serialize(file,operation){
 const previous=queues.get(file)??Promise.resolve()
 const result=previous.then(operation,operation)
 queues.set(file,result)
 return result.finally(()=>{if(queues.get(file)===result)queues.delete(file)})
}

export function createWorkspaceStore(data,limit=LIMIT){
 const file=resolve(data,'workspace.json'),folder=resolve(data,'revisions')
 const summaries=new Map()

 async function current(){
  try{return decode(await readFile(file,'utf8'))}
  catch(error){if(error.code==='ENOENT')return null;throw error}
 }
 async function ids(){
  try{
   const entries=await readdir(folder,{withFileTypes:true})
   return entries.filter(e=>e.isFile()&&e.name.endsWith('.json'))
    .map(e=>e.name.slice(0,-5)).filter(backupId).sort().reverse()
  }catch(error){if(error.code==='ENOENT')return [];throw error}
 }
 function describe(id,db){
  const active=db.projects.find(p=>p.id===db.current)
  return {id,savedAt:new Date(Number(id.slice(0,13))).toISOString(),
   name:active?.name||'Untitled',projectIds:db.projects.map(p=>p.id)}
 }
 async function readBackup(id){
  return decode(await readFile(join(folder,id+'.json'),'utf8')).db
 }
 async function commit(input){
  const previous=await current()
  const {revision=null,writeId,_parentRevision,...content}=input
  const expected=previous?.db.revision??null
  if(expected!==null&&writeId===expected){
   // Retry only the identical save with its original parent, e.g. a response
   // lost while closing a tab. A reused token cannot overwrite newer content.
   if(revision===previous.parent&&isDeepStrictEqual(previous.db,{...content,revision:writeId})){
    return {ok:true,revision:writeId}
   }
   fail(409,conflict)
  }
  if(revision!==expected||previous&&writeId===undefined)fail(409,conflict)
  if(!validId(writeId))fail(400,'A unique workspace save ID is required.')
  const backups=await ids()
  if(backups.some(id=>id.slice(14)===writeId))fail(409,conflict)
  if(previous){
   await mkdir(folder,{recursive:true})
   const last=Number(backups[0]?.slice(0,13)||0)
   // Keep original bytes, including older schema versions, and order even
   // back-to-back saves that have identical filesystem timestamps.
   const time=Math.max(Math.floor((await stat(file)).mtimeMs),last+1)
   const id=String(time).padStart(13,'0')+'-'+expected
   if(backups[0]?.slice(14)!==expected){
    await atomicWrite(join(folder,id+'.json'),previous.raw)
    summaries.set(id,describe(id,previous.db))
    backups.unshift(id)
   }
   await atomicWrite(file+'.bak',previous.raw)
  }
  await atomicWrite(file,JSON.stringify({...content,revision:writeId,_parentRevision:revision}))
  // The commit has already succeeded. A locked old backup should not cause
  // the client to retry a completed save. Prune again on the next commit.
  for(const id of backups.slice(limit)){
   await unlink(join(folder,id+'.json')).catch(()=>{})
   summaries.delete(id)
  }
  return {ok:true,revision:writeId}
 }
 return {
  async read(){return (await current())?.db??null},
  save(db){
   if(!valid(db))fail(400,'Invalid workspace.')
   return serialize(file,()=>commit(db))
  },
  async list(){
   const items=[]
   for(const id of (await ids()).slice(0,limit)){
    try{
     if(!summaries.has(id))summaries.set(id,describe(id,await readBackup(id)))
     items.push(summaries.get(id))
    }catch(error){
     // A damaged backup or a concurrent rotation must not hide the others.
     if(error.code&&error.code!=='ENOENT')throw error
    }
   }
   return {items}
  },
  async recover(id){
   if(!backupId(id)||!(await ids()).includes(id))fail(404,'Saved version not found.')
   return readBackup(id)
  }
 }
}
