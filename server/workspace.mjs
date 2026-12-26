import {createHash,randomUUID} from 'node:crypto'
import {lstat,mkdir,readFile,readdir,rename,stat,unlink,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {isDeepStrictEqual} from 'node:util'
import {backupStamp,recoveryIndex} from './recoveryIndex.mjs'

const LIMIT=30
// Dated backups of one editing burst are at least this far apart. The .bak
// file still holds the state before the latest save.
const SPACING=60000
// Tests of retention and recovery save back to back, so they set this to 0.
function backupSpacing(value=process.env.FORMA_BACKUP_SPACING){
 return /^\d{1,9}$/.test(value??'')?Number(value):SPACING
}
const UUID=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const validId=id=>typeof id==='string'&&UUID.test(id)
const backupId=id=>typeof id==='string'&&/^\d{13}-/.test(id)&&(validId(id.slice(14))||/^legacy-[a-f0-9]{64}$/.test(id.slice(14)))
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

function sameContent(a,b){
 return isDeepStrictEqual(a,{...b,current:a.current,revision:a.revision})
}

// This projection is deliberately separate from editable workspace snapshots.
// It never includes file keys, notes, history, placements or template data.
function pickerSummary({revision,current,projects}){
 return {revision,current,projects:projects.map(({id,name,mode})=>({
  id,name:typeof name==='string'&&name||'Untitled',
  mode:['scene','environment','object'].includes(mode)?mode:'character'
 }))}
}

async function atomicWrite(file,raw,flush=true){
 const tmp=file+'.'+randomUUID()+'.tmp'
 try{
  await writeFile(tmp,raw,{flag:'wx',flush})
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

export function createWorkspaceStore(data,limit=LIMIT,spacing=backupSpacing()){
 const file=resolve(data,'workspace.json'),folder=resolve(data,'revisions')
 const index=recoveryIndex(file+'.summaries',atomicWrite,backupId)
 const dated=id=>join(folder,id+'.json')
 const fallbackId=(ms,db)=>'backup-'+String(Math.floor(ms)).padStart(13,'0')+'-'+db.revision

 async function current(){
  try{return decode(await readFile(file,'utf8'))}
  catch(error){if(error.code==='ENOENT')return null;throw error}
 }
 async function summary(){
  let stamp
  try{stamp=await backupStamp(file)}
  catch(error){if(error.code==='ENOENT')return null;throw error}
  const cached=await index.getPicker(stamp)
  if(cached&&typeof cached.revision==='string'&&valid({...cached,version:1}))return pickerSummary(cached)
  const snapshot=await current()
  if(!snapshot)return null
  const result=pickerSummary(snapshot.db)
  if(stamp!==await backupStamp(file))fail(409,conflict)
  await index.setPicker(stamp,result)
  await index.persist()
  return result
 }
 async function ids(){
  try{
   if(!(await lstat(folder)).isDirectory())fail(400,'Check the workspace revisions folder.')
   const entries=await readdir(folder,{withFileTypes:true})
   return entries.filter(e=>e.isFile()&&e.name.endsWith('.json'))
    .map(e=>e.name.slice(0,-5)).filter(backupId).sort().reverse()
  }catch(error){if(error.code==='ENOENT')return [];throw error}
 }
 function describe(id,db,stamp){
  const active=db.projects.find(p=>p.id===db.current)
  return {id,stamp,
   name:typeof active?.name==='string'&&active.name||'Untitled',projectIds:db.projects.map(p=>p.id)}
 }
 function item({id,name,projectIds}){
  const savedAt=new Date(Number(id.replace(/^backup-/,'').slice(0,13))).toISOString()
  return {id,savedAt,name,projectIds}
 }
 async function readBackup(id){
  return decode(await readFile(dated(id),'utf8')).db
 }
 async function fallback(){
  const path=file+'.bak'
  const info=await lstat(path)
  if(!info.isFile())return null
  const {db}=decode(await readFile(path,'utf8'))
  // The auxiliary file can change. Bind the picker choice to its revision.
  return {db,id:fallbackId(info.mtimeMs,db)}
 }
 // A normal edit writes the same snapshot to .bak and the dated revision.
 // Remember this relationship so startup can suppress the duplicate without
 // rereading either file. A subsequent project switch replaces only .bak.
 async function remember(id,db,retained){
  const records=await index.load()
  for(const key of records.keys())if(!retained.includes(key))records.delete(key)
  const row=describe(id,db,await backupStamp(dated(id)))
  records.set(id,row)
  const path=file+'.bak',stamp=await backupStamp(path)
  const latest=describe(fallbackId((await lstat(path)).mtimeMs,db),db,stamp)
  records.set('fallback',{...latest,compared:id+'@'+row.stamp,duplicate:true})
 }
 async function list(startup){
  const records=await index.load(),items=[]
  const backups=await ids()
  let newest,newestDb,dirty=false
  for(const key of records.keys()){
   if(key!=='fallback'&&!backups.includes(key)){records.delete(key);dirty=true}
  }
  for(const id of backups){
   if(items.length>=limit)break
   try{
    const stamp=await backupStamp(dated(id))
    let row=records.get(id)
    if(!row||row.stamp!==stamp){
     const db=await readBackup(id)
     if(!newest)newestDb=db
     row=describe(id,db,stamp)
     records.set(id,row)
     dirty=true
    }
    newest??=row
    items.push(item(row))
   }catch(error){
    // A damaged backup or a concurrent rotation must not hide the others.
    if(records.delete(id))dirty=true
    if(error.code&&!['ENOENT','EACCES','EPERM','EBUSY'].includes(error.code))throw error
   }
  }
  if(startup){
   try{
    const stamp=await backupStamp(file+'.bak')
    const compared=newest?newest.id+'@'+newest.stamp:null
    let row=records.get('fallback')
    if(!row||row.stamp!==stamp||row.compared!==compared||typeof row.duplicate!=='boolean'){
     const {id,db}=await fallback()
     const duplicate=!!newest&&sameContent(newestDb??await readBackup(newest.id),db)
     row={...describe(id,db,stamp),compared,duplicate}
     records.set('fallback',row)
     dirty=true
    }
    if(!row.duplicate){
     items.unshift(item(row))
     items.sort((a,b)=>b.savedAt.localeCompare(a.savedAt))
    }
   }catch{
    if(records.delete('fallback'))dirty=true
   }
  }
  if(dirty)await index.persist()
  return {items}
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
  let written
  if(previous?.parent===writeId||backups.some(id=>id.slice(14)===writeId))fail(409,conflict)
  // Browsing other projects changes the launch selection, but it must not
  // displace an earlier edit from the recovery window.
  if(previous&&!sameContent(previous.db,content)){
   await mkdir(folder,{recursive:true})
   const last=Number(backups[0]?.slice(0,13)||0)
   // Keep original bytes, including older schema versions, and order even
   // back-to-back saves that have identical filesystem timestamps.
   const savedAt=Math.floor((await stat(file)).mtimeMs),time=Math.max(savedAt,last+1)
   const id=String(time).padStart(13,'0')+'-'+expected
   // A burst of autosaves keeps its first state, then one per interval, so
   // the retained backups span a session. Adding or removing a project
   // always keeps the state before it.
   const before=previous.db.projects.map(p=>p.id),after=new Set(content.projects.map(p=>p.id))
   const due=!backups.length||savedAt-last>=spacing||before.length!==after.size||before.some(id=>!after.has(id))
   if(due&&backups[0]?.slice(14)!==expected){
    await atomicWrite(dated(id),previous.raw)
    written=id
    backups.unshift(id)
   }
  }
  // Keep the immediate fallback even before the first content edit.
  if(previous)await atomicWrite(file+'.bak',previous.raw)
  await atomicWrite(file,JSON.stringify({...content,revision:writeId,_parentRevision:revision}))
  // The commit has already succeeded. A locked old backup should not cause
  // the client to retry a completed save. Prune again on the next commit.
  for(const id of backups.slice(limit)){
   await unlink(dated(id)).catch(()=>{})
  }
  try{
   if(written&&limit>0)await remember(written,previous.db,backups.slice(0,limit))
   await index.setPicker(await backupStamp(file),pickerSummary({...content,revision:writeId}))
   await index.persist()
  }catch{/* Cache maintenance must not change a committed save acknowledgement. */}
  return {ok:true,revision:writeId}
 }
 return {
  async read(){return (await current())?.db??null},
  summary(){return serialize(file,summary)},
  save(db){
   if(!valid(db))fail(400,'Invalid workspace.')
   return serialize(file,()=>commit(db))
  },
  list({startup=false}={}){
   return serialize(file,()=>list(startup))
  },
  async recover(id,{startup=false}={}){
   if(startup&&typeof id==='string'&&id.startsWith('backup-')){
    const last=await fallback().catch(()=>null)
    if(last?.id!==id)fail(404,'Saved version not found.')
    return last.db
   }
   if(!backupId(id)||!(await ids()).includes(id))fail(404,'Saved version not found.')
   return readBackup(id)
  }
 }
}
