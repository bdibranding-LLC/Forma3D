import test from 'node:test'
import assert from 'node:assert/strict'
import {createSaveQueue, copyConflict} from '../src/saveQueue.js'
import {api} from '../src/storage.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {makeVersion} from '../src/versions.js'

function client(t,send,saved={revision:'r0'}){
 const statuses=[]
 const writes=[]
 const queue=createSaveQueue(saved,async input=>{
  writes.push(input)
  if(send)return send(input)
  return {ok:true,revision:input.writeId}
 },status=>statuses.push(status))
 t.after(()=>queue.dispose())
 return {queue,statuses,writes}
}

test('rapid edits coalesce and the next save always uses the last accepted revision',async t=>{
 const first=Promise.withResolvers()
 const {queue,statuses,writes}=client(t,async input=>input.n===1?first.promise:{ok:true,revision:input.writeId})
 queue.edit({n:1})
 const posted=queue.flush()
 assert.equal(writes[0].revision,'r0')
 queue.edit({n:2})
 queue.edit({n:3})
 const joined=queue.flush()
 assert.equal(joined,posted)
 assert.equal(writes.length,1)
 assert.equal(statuses.at(-1),'Saving…')
 first.resolve({ok:true,revision:writes[0].writeId})
 await joined
 assert.deepEqual(writes.map(w=>w.n),[1,3])
 assert.equal(writes[1].revision,writes[0].writeId)
 assert.notEqual(writes[0].writeId,writes[1].writeId)
 assert.equal(statuses.at(-1),'Saved locally')
})

test('a lost response retries the same write before submitting later edits',async t=>{
 let lost=true
 const {queue,statuses,writes}=client(t,async input=>{
  if(lost){lost=false;throw new Error('Connection dropped')}
  return {ok:true,revision:input.writeId}
 },null)
 queue.edit({n:1})
 await queue.flush()
 assert.equal(writes[0].revision,null)
 assert.equal(statuses.at(-1),'Retry save')
 queue.edit({n:2})
 await queue.retry()
 assert.deepEqual(writes[0],writes[1])
 assert.equal(writes[2].n,2)
 assert.equal(writes[2].revision,writes[0].writeId)
 assert.equal(statuses.at(-1),'Saved locally')
})

test('a stale writer cannot save again even with retry, edits, or a final flush',async t=>{
 t.mock.method(globalThis,'fetch',async()=>Response.json({error:'Another tab saved first.'},{status:409}))
 const {queue,statuses,writes}=client(t,input=>api('workspace','POST',input))
 queue.edit({n:1})
 await queue.flush()
 queue.edit({n:2})
 await queue.retry()
 await queue.flush()
 assert.equal(writes.length,1)
 assert.equal(statuses.at(-1),'Save conflict')
 assert.equal(queue.latest.n,2)
 assert.equal(queue.conflict,true)
})

test('a pending save followed by undo saves the reverted state once the first write succeeds',async t=>{
 const original={revision:'r0',n:0}
 const first=Promise.withResolvers()
 const {queue,statuses,writes}=client(t,async input=>input.n===1?first.promise:{ok:true,revision:input.writeId},original)
 queue.edit(original)
 await queue.flush()
 assert.equal(writes.length,0)
 queue.edit({...original,n:1})
 const posted=queue.flush()
 queue.edit(original)
 assert.equal(queue.flush(),posted)
 assert.equal(statuses.at(-1),'Saving…')
 first.resolve({ok:true,revision:writes[0].writeId})
 await posted
 assert.deepEqual(writes.map(w=>w.n),[1,0])
 assert.equal(writes[1].revision,writes[0].writeId)
 assert.equal(statuses.at(-1),'Saved locally')
})

test('disposing an inactive tab never sends a final edit or schedules another POST',async t=>{
 const first=Promise.withResolvers()
 const {queue,statuses,writes}=client(t,()=>first.promise)
 queue.edit({n:1})
 const posted=queue.flush()
 queue.edit({n:2})
 queue.dispose()
 first.resolve({ok:true,revision:writes[0].writeId})
 await posted
 await queue.flush()
 assert.equal(writes.length,1)
 assert.ok(!statuses.includes('Saved locally'))
})

test('a rejected oversized save can be corrected before retrying',async t=>{
 const {queue,statuses,writes}=client(t,async input=>{
  if(input.n===1)throw Object.assign(Error('too large'),{status:413})
  return {ok:true,revision:input.writeId}
 })
 queue.edit({n:1})
 await queue.flush()
 queue.edit({n:2})
 await queue.retry()
 assert.deepEqual(writes.map(w=>w.n),[1,2])
 assert.equal(writes[1].revision,'r0')
 assert.equal(statuses.at(-1),'Saved locally')
})

test('background edits keep their delay until a transfer joins the current save',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const first=Promise.withResolvers(),second=Promise.withResolvers(),writes=[]
 const q=createSaveQueue(null,input=>{
  writes.push(input)
  return writes.length===1?first.promise:writes.length===2?second.promise:{ok:true,revision:input.writeId}
 },()=>{},1000)
 t.after(()=>q.dispose())
 q.edit({n:1})
 t.mock.timers.tick(1000)
 q.edit({n:2})
 first.resolve({ok:true,revision:writes[0].writeId})
 await Promise.resolve()
 t.mock.timers.tick(999)
 assert.equal(writes.length,1)
 t.mock.timers.tick(1)
 assert.equal(writes.length,2)
 q.edit({n:3})
 const joined=q.flush()
 second.resolve({ok:true,revision:writes[1].writeId})
 await joined
 assert.deepEqual(writes.map(w=>w.n),[1,2,3])
 assert.equal(q.savedRevision,writes[2].writeId)
})

test('save a copy preserves the newer projects and makes an independent local history',()=>{
 const project={id:'p',name:'Brandon',files:[{key:'existing.glb'}]}
 const local={current:'p',projects:[project],versions:{p:[{id:'original',name:'Checkpoint',project:{...project,beard:'full'}}]}}
 const remote={current:'p',projects:[{...project,beard:'shaved'},{id:'b',name:'Brandon (local copy)'}],hairTags:{id:['short']},revision:'newest',versions:{p:[{id:'new'}]}}
 const copy=copyConflict(local,remote), branch=copy.projects.at(-1)
 assert.deepEqual(copy.projects.slice(0,-1),remote.projects)
 assert.equal(copy.revision,remote.revision)
 assert.deepEqual(copy.hairTags,remote.hairTags)
 assert.equal(copy.current,branch.id)
 assert.notEqual(branch.id,'p')
 assert.equal(branch.name,'Brandon (local copy 2)')
 assert.deepEqual(copy.versions.p,remote.versions.p)
 const saved=copy.versions[branch.id][0]
 assert.equal(saved.project.id,branch.id)
 assert.notEqual(saved.id,'original')
 assert.equal(saved.project.beard,'full')
 assert.equal(saved.project.files[0].key,'existing.glb')
 assert.equal(local.versions.p[0].project.id,'p')
 assert.equal(remote.projects.length,2)
})

test('keeping a scene conflict also keeps missing library sources used by the scene and its versions',()=>{
 const asset=name=>({...objectProject(name),files:[{key:crypto.randomUUID()+'.glb',type:'glb',kind:'Prop',enabled:true}]})
 const lamp=asset('Lamp'),chair=asset('Chair'),shared=asset('Table'),other=asset('Unrelated')
 const scene=sceneProject('Room')
 const earlier={...scene,...addInstance(scene,chair)}
 const current={...scene,...addInstance(scene,lamp)}
 Object.assign(current,addInstance(current,lamp))
 Object.assign(current,addInstance(current,shared))
 const local={current:scene.id,projects:[current,lamp,chair,shared,other],versions:{
  [scene.id]:[makeVersion(earlier,'Chair')],[lamp.id]:[makeVersion(lamp,'First lamp')],
  [shared.id]:[makeVersion(shared,'Local table')]
 }}
 const remote={current:shared.id,projects:[scene,asset('LAMP'),{...shared,name:'Remote table'}],
  versions:{[shared.id]:[makeVersion(shared,'New table')]},revision:'latest'}
 const before=structuredClone([local,remote])
 const next=copyConflict(local,remote)
 const find=id=>next.projects.find(p=>p.id===id)
 assert.equal(next.projects.length,remote.projects.length+3)
 assert.equal(find(next.current).mode,'scene')
 assert.notEqual(next.current,scene.id)
 assert.equal(find(lamp.id).name,'Lamp (local copy)')
 assert.equal(find(chair.id).name,'Chair')
 assert.equal(find(shared.id).name,'Remote table')
 assert.equal(find(other.id),undefined)
 assert.deepEqual(next.versions[shared.id],remote.versions[shared.id])
 assert.deepEqual(next.versions[lamp.id],local.versions[lamp.id])
 assert.notEqual(next.versions[lamp.id][0].project,local.versions[lamp.id][0].project)
 for(const p of [find(next.current),next.versions[next.current][0].project]){
  for(const item of p.instances)assert.ok(find(item.sourceId))
 }
 assert.deepEqual([local,remote],before)
})
