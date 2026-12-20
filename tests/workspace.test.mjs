import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'

const db={version:1,current:'a',projects:[{id:'a',name:'Brandon'},{id:'b',name:'Second'}]}
async function fixture(t,folder){
 const dir=folder||await mkdtemp(join(tmpdir(),'forma-saves-'))
 const app=createApp(dir)
 await new Promise(r=>app.listen(0,'127.0.0.1',r))
 const close=()=>new Promise(r=>app.close(r))
 t.after(async()=>{
  if(app.listening)await close()
  if(!folder)await rm(dir,{recursive:true,force:true})
 })
 const origin='http://127.0.0.1:'+app.address().port
 const headers=app.access.editorHeaders()
 const read=path=>fetch(origin+'/api/'+path,{headers})
 const get=async(path='workspace')=>{
  const response=await read(path)
  assert.equal(response.status,200)
  return response.json()
 }
 const save=body=>fetch(origin+'/api/workspace',{method:'POST',headers:{...headers,origin,'Content-Type':'application/json'},body:JSON.stringify(body)})
 return {read,get,save,dir,close}
}

test('legacy workspaces migrate without changing bytes until an accepted edit',async t=>{
 const {get,save,dir,read}=await fixture(t)
 const file=join(dir,'workspace.json')
 const raw=JSON.stringify({...db,hairTags:{x:['Curly']}},null,2)
 await writeFile(file,raw)
 const legacy=await get()
 assert.equal(legacy.revision,(await get()).revision)
 assert.match(legacy.revision,/^legacy-/)
 assert.equal(await readFile(file,'utf8'),raw)
 assert.equal((await save(db)).status,409)
 assert.equal((await save({...db,writeId:randomUUID()})).status,409)
 assert.deepEqual(await get('recovery'),{items:[]})
 const writeId=randomUUID()
 const versions={a:[{id:'v1',project:db.projects[0],name:'Shape'}]}
 const request={...legacy,writeId,versions}
 assert.deepEqual(await (await save(request)).json(),{ok:true,revision:writeId})
 assert.deepEqual(await get(),{...legacy,versions,revision:writeId})
 assert.equal(await readFile(file+'.bak','utf8'),raw)
 const {items}=await get('recovery')
 assert.equal(items.length,1)
 const [item]=items
 assert.deepEqual(item.projectIds,['a','b'])
 assert.equal(item.name,'Brandon')
 assert.equal(new Date(item.savedAt).toISOString(),item.savedAt)
 assert.deepEqual(await get('recovery/'+item.id),legacy)
 assert.deepEqual((await get()).versions,versions)
 for(const name of ['bad-key',item.id+'.json','..%2Fworkspace','%2E%2E%5Cworkspace','0'+item.id]){
  assert.equal((await read('recovery/'+name)).status,404)
 }
})

test('only one stale-tab competitor wins, and the loser cannot erase named versions',async t=>{
 const {get,save,dir}=await fixture(t)
 assert.equal(await get(),null)
 assert.equal((await save(db)).status,400)
 assert.equal((await save({...db,writeId:'not-an-id'})).status,400)
 assert.equal((await save({...db,versions:[],writeId:randomUUID()})).status,400)
 const first={...db,revision:null,writeId:randomUUID()}
 assert.equal((await save(first)).status,200)
 assert.equal((await save(first)).status,200)
 const base=await get()
 const requests=Array.from({length:6},(_,i)=>({...base,versions:{a:[{id:'v'+i,name:'Look '+i,project:db.projects[0]}]},writeId:randomUUID()}))
 const status=await Promise.all(requests.map(async body=>(await save(body)).status))
 assert.deepEqual(status.slice().sort(),[200,409,409,409,409,409])
 const winner=requests[status.indexOf(200)]
 assert.equal((await save(winner)).status,200)
 const latest=await get()
 assert.deepEqual(latest,{...base,revision:winner.writeId,versions:winner.versions})
 // Legacy sendBeacon, delayed previous save, altered duplicate, and revision reuse.
 for(const stale of [db,first,{...winner,versions:{}},{...winner,revision:randomUUID()},
  {...latest,writeId:latest.revision},{...latest,writeId:first.writeId}]){
  assert.equal((await save(stale)).status,409)
 }
 assert.deepEqual(await get(),latest)
 assert.equal((await get('recovery')).items.length,1)
 assert.equal((await readdir(join(dir,'revisions'))).length,1)
})

test('rollback copies are bounded, readable after restart and preserve named versions',async t=>{
 const {get,save,close,dir}=await fixture(t)
 let revision=null
 for(let i=0;i<33;i++){
  const writeId=randomUUID()
  const request={...db,writeId,revision,versions:{a:[{id:'v'+i,project:db.projects[0],name:'Look '+i}]}}
  assert.equal((await save(request)).status,200)
  revision=writeId
 }
 const {items}=await get('recovery')
 assert.equal(items.length,30)
 assert.equal((await readdir(join(dir,'revisions'))).length,30)
 assert.equal((await get('recovery/'+items[0].id)).versions.a[0].id,'v31')
 assert.equal((await get('recovery/'+items.at(-1).id)).versions.a[0].id,'v2')
 assert.equal((await get()).versions.a[0].id,'v32')
 await close()
 const restarted=await fixture(t,dir)
 assert.deepEqual(await restarted.get('recovery'),{items})
 assert.equal((await restarted.get()).revision,revision)
})

test('a backup failure leaves the workspace intact and the next save can retry',async t=>{
 const {save,get,dir}=await fixture(t)
 await save({...db,writeId:randomUUID()})
 const original=await get()
 const request={...original,current:'b',writeId:randomUUID()}
 const blocker=join(dir,'workspace.json.bak')
 await mkdir(blocker)
 assert.equal((await save(request)).status,500)
 assert.deepEqual(await get(),original)
 await rm(blocker,{recursive:true})
 assert.equal((await save(request)).status,200)
 assert.equal((await get()).current,'b')
 assert.equal((await get('recovery')).items.length,1)
})
