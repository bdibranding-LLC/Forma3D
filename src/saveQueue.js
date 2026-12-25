// Each open workspace owns one writer. Only an acknowledged response can
// advance its revision, including when a newer edit is waiting in memory.
export function createSaveQueue(saved,send,report,delay=160){
 let revision=saved?.revision??null,latest=saved
 let pending=null,timer=null,blocked=null,active=null,disposed=false,waiting=false
 function cancel(){clearTimeout(timer);timer=null}
 function edit(next){
  latest=next
  if(disposed||blocked)return
  cancel()
  if(!pending&&latest===saved){report('Saved locally');return}
  report('Saving…')
  timer=setTimeout(()=>flush(false),delay)
 }
 function flush(immediate=true){
  cancel()
  // Imports and exports join the same acknowledgement chain as autosave.
  if(active){waiting||=immediate;return active}
  if(disposed||blocked||(!pending&&latest===saved))return Promise.resolve()
  waiting=immediate
  const work=drain()
  if(!blocked)active=work
  return work
 }
 async function drain(){
  while(!disposed&&(pending||latest!==saved)){
   try{
    pending??={db:latest,writeId:crypto.randomUUID()}
    const response=await send({...pending.db,revision,writeId:pending.writeId})
    if(!response?.ok||response.revision!==pending.writeId)throw Error('Missing save acknowledgement.')
    revision=response.revision
    saved=pending.db
    pending=null
   }catch(error){
    // Transport failures may follow a commit. Retry the exact request first.
    if(error.status===400||error.status===413)pending=null
    blocked=error.status===409?'Save conflict':'Retry save'
    cancel()
    active=null
    if(!disposed)report(blocked,error)
    return
   }
   // A background save should still respect a new edit's chosen delay.
   if(timer!==null&&!waiting&&latest!==saved){active=null;return}
   cancel()
  }
  active=null
  if(!disposed)report('Saved locally')
 }
 function retry(){
  if(disposed||blocked!=='Retry save')return
  blocked=null
  if(!pending&&latest===saved){report('Saved locally');return}
  report('Saving…')
  return flush()
 }
 return {edit,flush,retry,setDelay(value){delay=value;if(timer!==null)edit(latest)},dispose(){disposed=true;cancel()},
  get savedRevision(){return !disposed&&!blocked&&!pending&&latest===saved?revision:null},
  revisionFor(project){
   if(project&&(latest?.current!==project.id||latest.projects.find(p=>p.id===project.id)!==project))return null
   return this.savedRevision
  },
  get lastSaved(){return saved},
  get conflict(){return blocked==='Save conflict'},
  get latest(){return latest}}
}

function localName(original,names){
 let name,sequence=1
 do{
  const suffix=sequence===1?' (local copy)':' (local copy '+sequence+')'
  name=original.slice(0,64-suffix.length).trimEnd()+suffix
  sequence++
 }while(names.has(name.toLowerCase()))
 return name
}

// The queue holds immutable snapshots. Inspect only changed references, and
// only on conflict. Reverted edits need no copy. Version-only changes do.
export function conflictProjects(local,base=local){
 const previous=new Map(base?.projects?.map(p=>[p.id,p]))
 const changed=(a,b)=>a!==b&&JSON.stringify(a)!==JSON.stringify(b)
 const dirty=local.projects.filter(p=>changed(p,previous.get(p.id))||
  changed(local.versions?.[p.id]??[],base?.versions?.[p.id]??[]))
 // Preserve the existing copy option for a selection-only conflict.
 return dirty.length?dirty:local.projects.filter(p=>p.id===local.current)
}

export function copyConflict(local,remote,base=local){
 const dirty=conflictProjects(local,base)
 const ids=new Map(dirty.map(p=>[p.id,crypto.randomUUID()]))
 const names=new Set(remote.projects.map(project=>project.name.toLowerCase()))
 const current=ids.get(local.current)??ids.get(dirty[0].id)
 const next={...remote,current,projects:[...remote.projects]}
 // A scene can depend on a source absent from the saved workspace. Keep its
 // ID when it has no edits of its own, including references in old versions.
 const needed=new Set()
 for(const p of dirty){
  if(p.mode!=='scene')continue
  for(const scene of [p,...(local.versions?.[p.id]??[]).map(v=>v.project)]){
   for(const item of scene.instances||[])needed.add(item.sourceId)
  }
 }
 for(const source of remote.projects)needed.delete(source.id)
 for(const source of local.projects){
  if(!needed.has(source.id)||ids.has(source.id)||source.mode==='scene')continue
  const name=names.has(source.name.toLowerCase())?localName(source.name,names):source.name
  names.add(name.toLowerCase())
  next.projects.push({...structuredClone(source),name})
  const history=local.versions?.[source.id]
  if(history?.length&&!next.versions?.[source.id])
   next.versions={...next.versions,[source.id]:structuredClone(history)}
 }
 function snapshot(project,id){
  const copy=structuredClone(project)
  copy.id=id
  for(const item of copy.instances??[]){
   const source=ids.get(item.sourceId)
   if(!source)continue
   item.sourceId=source
   item.project.id=source
   if(item.motion?.original)item.motion.original.id=source
  }
  return copy
 }
 for(const p of dirty){
  const id=ids.get(p.id),name=localName(p.name,names)
  names.add(name.toLowerCase())
  next.projects.push({...snapshot(p,id),name})
  const versions=local.versions?.[p.id]??[]
  if(versions.length){
   const history=versions.map(item=>({...item,id:crypto.randomUUID(),project:snapshot(item.project,id)}))
   next.versions={...next.versions,[id]:history}
  }
 }
 return next
}
