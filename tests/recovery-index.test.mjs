import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,readFile,readdir,rm,stat,unlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createWorkspaceStore} from '../server/workspace.mjs'

async function fixture(t,count=5){
 const data=await mkdtemp(join(tmpdir(),'forma-recovery-index-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const index=join(data,'workspace.json.summaries')
 const store=createWorkspaceStore(data)
 let revision=null
 for(let i=0;i<=count;i++){
  const writeId=randomUUID()
  await store.save({version:1,current:'one',projects:[{id:'one',name:'Design '+i,brief:'private content '.repeat(8192)},
   {id:'two',name:'Other'}],revision,writeId})
  revision=writeId
 }
 return {data,index,store,path:id=>join(data,'revisions',id+'.json')}
}

test('a fresh store lists saved summaries without reparsing full revisions or the matching fallback',async t=>{
 const {data,index,store}=await fixture(t)
 const raw=await readFile(index,'utf8')
 assert.doesNotMatch(raw,/private content/)
 assert.ok(raw.length<4096)
 const expected=await store.list()
 assert.equal(expected.items.length,5)
 const fresh=createWorkspaceStore(data)
 const parse=JSON.parse
 let fullReads=0
 t.mock.method(JSON,'parse',(text,...rest)=>{
  if(text.includes('private content'))fullReads++
  return parse(text,...rest)
 })
 assert.deepEqual(await fresh.list({startup:true}),expected)
 assert.deepEqual(await fresh.list(),expected)
 assert.equal(fullReads,0)
 assert.equal((await fresh.recover(expected.items[0].id)).projects[0].name,'Design 4')
 assert.equal(fullReads,1)
})

test('a changed or corrupt revision invalidates the cache, and a mismatched fallback is retained',async t=>{
 const {data,store,path}=await fixture(t)
 const {items}=await store.list()
 const [first,second]=items
 const raw=await readFile(path(first.id),'utf8')
 await writeFile(path(first.id),raw.replace('Design 4','Edited 4'))
 await writeFile(path(second.id),'{')
 const {items:listed}=await store.list({startup:true})
 assert.ok(!listed.some(item=>item.id===second.id))
 assert.equal(listed.find(item=>item.id===first.id).name,'Edited 4')
 assert.equal(listed.find(item=>item.id.startsWith('backup-')).name,'Design 4')
 await assert.rejects(store.recover(second.id),SyntaxError)
 await unlink(path(first.id))
 await writeFile(join(data,'workspace.json.bak'),'{')
 const fresh=await createWorkspaceStore(data).list({startup:true})
 assert.deepEqual(fresh.items,items.slice(2))
})

test('missing, malformed, tampered and unwritable summary files never block saves or recovery',async t=>{
 const {data,index,store}=await fixture(t)
 const expected=await store.list({startup:true})
 const original=await readFile(index,'utf8')
 for(const replacement of ['{',original.replace('Design 1','Bad name'),null]){
  if(replacement===null)await unlink(index)
  else await writeFile(index,replacement)
  assert.deepEqual(await createWorkspaceStore(data).list({startup:true}),expected)
  assert.ok((await stat(index)).isFile())
  assert.doesNotMatch(await readFile(index,'utf8'),/Bad name/)
 }
 await unlink(index)
 await mkdir(index)
 const blocked=createWorkspaceStore(data,2)
 assert.deepEqual((await blocked.list()).items,expected.items.slice(0,2))
 const next={...await blocked.read(),writeId:randomUUID(),hairTags:{one:['Edit']}}
 await blocked.save(next)
 const fresh=createWorkspaceStore(data,2)
 assert.equal((await fresh.read()).revision,next.writeId)
 const {items}=await fresh.list({startup:true})
 assert.equal(items.length,2)
 assert.equal((await fresh.recover(items[0].id)).projects[0].name,'Design 5')
 assert.equal((await readdir(join(data,'revisions'))).length,2)
 assert.ok(!(await readdir(data)).some(name=>name.endsWith('.tmp')))
})
