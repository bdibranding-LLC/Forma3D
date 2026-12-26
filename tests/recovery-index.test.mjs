import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,readFile,readdir,rm,stat,unlink,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createWorkspaceStore} from '../server/workspace.mjs'
// These cases save back to back and expect one dated backup per content edit.
process.env.FORMA_BACKUP_SPACING='0'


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

test('a burst of autosaves keeps its first state, then one dated backup per interval',async t=>{
 const {utimes}=await import('node:fs/promises')
 const data=await mkdtemp(join(tmpdir(),'forma-backup-spacing-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const store=createWorkspaceStore(data,30,60000),file=join(data,'workspace.json')
 const backups=async()=>(await readdir(join(data,'revisions')).catch(()=>[])).length
 let revision=null,step=0,current=[{id:'one',name:'Design'}]
 async function save(projects=current){
  current=projects
  const writeId=randomUUID(),before=await readFile(file,'utf8').catch(()=>null)
  await store.save({version:1,current:'one',projects:projects.map(p=>({...p,step:++step})),revision,writeId})
  revision=writeId
  if(before!==null)assert.equal(await readFile(file+'.bak','utf8'),before,'the previous state is always the fallback')
 }
 await save()
 assert.equal(await backups(),0)
 await save()
 assert.equal(await backups(),1,'the state before a burst is kept')
 for(let i=0;i<5;i++)await save()
 assert.equal(await backups(),1,'saves inside the interval add no dated backup')
 const later=new Date(Date.now()+61000)
 await utimes(file,later,later)
 await save()
 assert.equal(await backups(),2,'a state saved an interval later is kept')
 await save()
 assert.equal(await backups(),2)
 await save([{id:'one',name:'Design'},{id:'two',name:'Added'}])
 assert.equal(await backups(),3,'adding a project keeps the state before it')
 await save()
 assert.equal(await backups(),3)
 await save([{id:'one',name:'Design'}])
 assert.equal(await backups(),4,'removing a project keeps the state before it')
 const listed=await createWorkspaceStore(data,30,60000).list({startup:true})
 assert.ok(listed.items.length>=4)
})
