import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,utimes,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {character} from '../src/model.js'
// These cases save back to back and expect one dated backup per content edit.
process.env.FORMA_BACKUP_SPACING='0'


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
 const recover=(id,scope)=>fetch(origin+'/api/recovery/open-copy',{method:'POST',headers:{...headers,origin,'Content-Type':'application/json','x-forma-scope':scope},body:JSON.stringify({id})})
 return {read,get,save,dir,close,recover}
}

test('startup recovery skips damaged backups and opens an independent, editable workspace',async t=>{
 const {dir,save,get,read,recover,close}=await fixture(t)
 const first=character('First'),second=character('Second')
 const media=randomUUID()+'.obj',older=randomUUID()+'.glb'
 const piece=kind=>({kind,key:randomUUID()+'.glb'})
 const look=()=>({type:'look',pieces:[piece('Top')],piercingFiles:[piece('Piercing')],charm:piece('Pendant')})
 const liveLook=look(),versionLook=look()
 const wardrobeFiles=[liveLook,versionLook].flatMap(item=>[...item.pieces,...item.piercingFiles,item.charm])
 first.files=[{key:media}]
 first.wardrobeItems=[liveLook]
 const versions={[second.id]:[{name:'Before',project:{...second,files:[{key:older}],wardrobeItems:[versionLook]}}]}
 const saved={version:1,current:first.id,projects:[first,second],versions,writeId:randomUUID()}
 const {scope}=await get('health')
 assert.equal((await save(saved)).status,200)
 await writeFile(join(dir,'assets',media),'object bytes')
 await writeFile(join(dir,'assets',older),'version-only bytes')
 for(const file of wardrobeFiles)await writeFile(join(dir,'assets',file.key),file.key)
 await mkdir(join(dir,'materials'))
 await writeFile(join(dir,'materials','wood.tile'),'wood')
 assert.equal((await save({...saved,projects:[{...first,name:'Changed'},second],writeId:randomUUID(),revision:saved.writeId})).status,200)
 const bad=Date.now()+'-'+randomUUID()
 await writeFile(join(dir,'revisions',bad+'.json'),'{')
 const damage='{"current":'
 await writeFile(join(dir,'workspace.json'),damage)
 assert.equal((await read('workspace')).status,400)
 const before=await readdir(dir)
 const {items}=await get('recovery?startup=1')
 assert.equal(items.length,1)
 assert.equal(items[0].name,'First')
 assert.deepEqual(items[0].projectIds,[first.id,second.id])
 // Cancelling the picker doesn't submit anything or change the active folder.
 assert.deepEqual(await get('recovery?startup=1'),{items})
 assert.deepEqual(await readdir(dir),before)
 assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),damage)
 assert.equal((await recover(items[0].id,'wrong-folder')).status,409)
 assert.equal((await recover(bad,scope)).status,400)
 assert.equal((await recover('../workspace.json',scope)).status,404)
 const response=await recover(items[0].id,scope)
 const result=await response.json()
 assert.equal(response.status,201,result.error)
 const copy=result.preferences.projectPath
 assert.notEqual(copy,dir)
 assert.equal(await readFile(join(copy,'assets',media),'utf8'),'object bytes')
 assert.equal(await readFile(join(copy,'assets',older),'utf8'),'version-only bytes')
 for(const file of wardrobeFiles)assert.equal(await readFile(join(copy,'assets',file.key),'utf8'),file.key)
 assert.equal(await readFile(join(copy,'materials','wood.tile'),'utf8'),'wood')
 assert.notEqual((await get('health')).scope,scope)
 const loaded=await get()
 assert.deepEqual(loaded.projects,saved.projects)
 assert.deepEqual(loaded.versions,versions)
 assert.notEqual(loaded.revision,saved.writeId)
 assert.equal((await save({...loaded,projects:[first,{...second,brief:'Recovered edit'}],writeId:randomUUID()})).status,200)
 await close()
 const restarted=await fixture(t,dir)
 assert.equal((await restarted.get()).projects[1].brief,'Recovered edit')
 assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),damage)
 assert.equal(await readFile(join(dir,'revisions',bad+'.json'),'utf8'),'{')
})

test('startup offers the last edit before a switch ahead of the older dated checkpoint',async t=>{
 const {dir,save,get,recover}=await fixture(t)
 const a=character('Before'),b=character('Other')
 const {scope}=await get('health')
 assert.ok((await save({version:1,current:a.id,projects:[a,b],writeId:randomUUID()})).ok)
 const projects=[{...a,name:'Edited A'},b]
 assert.ok((await save({...await get(),projects,writeId:randomUUID()})).ok)
 assert.ok((await save({...await get(),current:b.id,writeId:randomUUID()})).ok)
 await writeFile(join(dir,'workspace.json'),'damaged')
 const {items}=await get('recovery?startup=1')
 assert.deepEqual(items.map(item=>item.name),['Edited A','Before'])
 assert.match(items[0].id,/^backup-/)
 assert.ok(items[0].savedAt>=items[1].savedAt)
 assert.deepEqual((await get('recovery')).items,[items[1]])
 assert.equal((await recover(items[0].id,scope)).status,201)
 assert.deepEqual((await get()).projects,projects)
 assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),'damaged')
})

test('startup ignores selection-only duplicates and sorts older .bak files by date',async t=>{
 const {dir,save,get}=await fixture(t)
 assert.ok((await save({...db,writeId:randomUUID()})).ok)
 assert.ok((await save({...await get(),hairTags:{example:['Curly']},writeId:randomUUID()})).ok)
 const dated=await get('recovery')
 const path=join(dir,'workspace.json.bak')
 const other={...db,revision:randomUUID(),current:'b'}
 await writeFile(path,JSON.stringify(other))
 assert.deepEqual(await get('recovery?startup=1'),dated)
 await writeFile(path,JSON.stringify({...other,hairTags:{example:['Long']}}))
 const older=new Date('2020-01-01T00:00:00Z')
 await utimes(path,older,older)
 const {items}=await get('recovery?startup=1')
 assert.deepEqual(items.map(item=>item.name),['Brandon','Second'])
 assert.match(items[1].id,/^backup-/)
})

test('31 saved switches remember the last selection and retain the checkpoint before the edit',async t=>{
 const {save,get,close,dir}=await fixture(t)
 assert.ok((await save({...db,writeId:randomUUID()})).ok)
 const projects=[{...db.projects[0],brief:'Edited A'},db.projects[1]]
 assert.ok((await save({...await get(),projects,writeId:randomUUID()})).ok)
 for(let i=0;i<31;i++){
  const previous=await get()
  const result=await save({...previous,current:previous.current==='a'?'b':'a',writeId:randomUUID()})
  assert.ok(result.ok)
 }
 await close()
 const restarted=await fixture(t,dir)
 const latest=await restarted.get()
 assert.equal(latest.current,'b')
 assert.equal(latest.projects[0].brief,'Edited A')
 const {items}=await restarted.get('recovery')
 assert.equal(items.length,1)
 assert.deepEqual((await restarted.get('recovery/'+items[0].id)).projects,db.projects)
 // A real change submitted at the same time as a selection still gets a backup.
 assert.ok((await restarted.save({...latest,current:'a',hairTags:{example:['Curly']},writeId:randomUUID()})).ok)
 assert.equal((await restarted.get('recovery')).items.length,2)
})

test('startup can fall back to the last .bak before a first content edit and rejects stale choices',async t=>{
 const {dir,save,get,recover}=await fixture(t)
 const a=character('Draft'),b=character('Other')
 const {scope}=await get('health')
 const first={version:1,current:a.id,projects:[a,b],writeId:randomUUID()}
 assert.ok((await save(first)).ok)
 assert.ok((await save({...await get(),current:b.id,writeId:randomUUID()})).ok)
 assert.equal((await save({...await get(),writeId:first.writeId})).status,409)
 assert.deepEqual(await get('recovery'),{items:[]})
 await writeFile(join(dir,'workspace.json'),'damaged')
 const {items}=await get('recovery?startup=1')
 assert.equal(items.length,1)
 assert.equal(items[0].name,'Draft')
 const alternate={version:1,projects:[b],current:b.id,revision:randomUUID()}
 await writeFile(join(dir,'workspace.json.bak'),JSON.stringify(alternate))
 assert.equal((await recover(items[0].id,scope)).status,404)
 const fresh=await get('recovery?startup=1')
 assert.equal((await recover(fresh.items[0].id,scope)).status,201)
 assert.deepEqual((await get()).projects,[b])
 assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),'damaged')
})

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
 const request={...original,current:'b',projects:[original.projects[0],{id:'b',name:'Edited'}],writeId:randomUUID()}
 const blocker=join(dir,'workspace.json.bak')
 await mkdir(blocker)
 assert.equal((await save(request)).status,500)
 assert.deepEqual(await get(),original)
 await rm(blocker,{recursive:true})
 assert.equal((await save(request)).status,200)
 assert.equal((await get()).current,'b')
 assert.equal((await get('recovery')).items.length,1)
})
