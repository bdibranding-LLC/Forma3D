// Each open workspace owns one writer. Only an acknowledged response can
// advance its revision, including when a newer edit is waiting in memory.
export function createSaveQueue(saved,send,report,delay=160){
 let revision=saved?.revision??null,latest=saved
 let pending=null,timer=null,blocked=null,busy=false,disposed=false
 function cancel(){clearTimeout(timer);timer=null}
 function edit(next){
  latest=next
  if(disposed||blocked)return
  cancel()
  if(!pending&&latest===saved){report('Saved locally');return}
  report('Saving…')
  timer=setTimeout(flush,delay)
 }
 async function flush(){
  cancel()
  if(disposed||busy||blocked||(!pending&&latest===saved))return
  busy=true
  try{
   pending??={db:latest,writeId:crypto.randomUUID()}
   const response=await send({...pending.db,revision,writeId:pending.writeId})
   if(!response?.ok||response.revision!==pending.writeId)throw Error('Missing save acknowledgement.')
   revision=response.revision
   saved=pending.db
   pending=null
  }catch(error){
   // A transport failure might have happened after the commit. Retry that
   // exact request first. Explicitly rejected content can instead be edited.
   if(error.status===400||error.status===413)pending=null
   blocked=error.status===409?'Save conflict':'Retry save'
   cancel()
  }finally{busy=false}
  if(disposed)return
  if(blocked){report(blocked);return}
  if(latest===saved){cancel();report('Saved locally')}
  else if(timer===null)return flush()
 }
 function retry(){
  if(disposed||blocked!=='Retry save')return
  blocked=null
  if(!pending&&latest===saved){report('Saved locally');return}
  report('Saving…')
  return flush()
 }
 return {edit,flush,retry,setDelay(value){delay=value;if(timer!==null)edit(latest)},dispose(){disposed=true;cancel()},
  get savedRevision(){return !disposed&&!blocked&&!busy&&!pending&&latest===saved?revision:null},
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

// Preserve remote projects and tags. A scene import creates both a placement
// and a reusable source, which may still exist only in the conflicting tab.
export function copyConflict(local,remote){
 const p=local.projects.find(project=>project.id===local.current)
 const names=new Set(remote.projects.map(project=>project.name.toLowerCase()))
 const id=crypto.randomUUID()
 const next={...remote,current:id,projects:[...remote.projects]}
 const versions=local.versions?.[p.id]??[]
 if(p.mode==='scene'){
  const needed=new Set()
  for(const scene of [p,...versions.map(v=>v.project)]){
   for(const item of scene.instances||[])needed.add(item.sourceId)
  }
  for(const source of remote.projects)needed.delete(source.id)
  for(const source of local.projects){
   if(!needed.has(source.id)||source.mode==='scene')continue
   // Keep the source ID so current and historical placements can refresh.
   const name=names.has(source.name.toLowerCase())?localName(source.name,names):source.name
   names.add(name.toLowerCase())
   next.projects.push({...structuredClone(source),name})
   const history=local.versions?.[source.id]
   if(history?.length&&!next.versions?.[source.id])
    next.versions={...next.versions,[source.id]:structuredClone(history)}
  }
 }
 next.projects.push({...structuredClone(p),id,name:localName(p.name,names)})
 if(versions.length){
  const history=structuredClone(versions).map(item=>({
   ...item,id:crypto.randomUUID(),project:{...item.project,id}
  }))
  next.versions={...next.versions,[id]:history}
 }
 return next
}
