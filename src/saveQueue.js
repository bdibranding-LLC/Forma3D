// Each open workspace owns one writer. Only an acknowledged response can
// advance its revision, including when a newer edit is waiting in memory.
export function createSaveQueue(saved,send,report){
 let revision=saved?.revision??null,latest=saved
 let pending=null,timer=null,blocked=null,busy=false,disposed=false
 function cancel(){clearTimeout(timer);timer=null}
 function edit(next){
  latest=next
  if(disposed||blocked)return
  cancel()
  if(!pending&&latest===saved){report('Saved locally');return}
  report('Saving…')
  timer=setTimeout(flush,160)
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
 return {edit,flush,retry,dispose(){disposed=true;cancel()},
  get conflict(){return blocked==='Save conflict'},
  get latest(){return latest}}
}

// Keep the current server's projects, versions and workspace-wide tags.
// Clone only the local active character. The uploads are immutable and can
// safely be referenced by both characters without duplicating their files.
export function copyConflict(local,remote){
 const p=local.projects.find(project=>project.id===local.current)
 const names=new Set(remote.projects.map(project=>project.name.toLowerCase()))
 let name,sequence=1
 do{
  const suffix=sequence===1?' (local copy)':' (local copy '+sequence+')'
  name=p.name.slice(0,64-suffix.length).trimEnd()+suffix
  sequence++
 }while(names.has(name.toLowerCase()))
 const id=crypto.randomUUID()
 const copy={...structuredClone(p),id,name}
 const next={...remote,current:id,projects:[...remote.projects,copy]}
 const versions=local.versions?.[p.id]
 if(versions?.length){
  const history=structuredClone(versions).map(item=>({
   ...item,id:crypto.randomUUID(),project:{...item.project,id}
  }))
  next.versions={...remote.versions,[id]:history}
 }
 return next
}
