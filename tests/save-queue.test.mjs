import test from 'node:test'
import assert from 'node:assert/strict'
import {createSaveQueue, copyConflict} from '../src/saveQueue.js'
import {api} from '../src/storage.js'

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
 await queue.flush()
 assert.equal(writes.length,1)
 assert.equal(statuses.at(-1),'Saving…')
 first.resolve({ok:true,revision:writes[0].writeId})
 await posted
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
 await queue.flush()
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
