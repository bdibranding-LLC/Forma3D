import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,mkdir,rm,readdir,rename} from 'node:fs/promises'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {createSaveQueue} from '../src/saveQueue.js'
import {randomUUID} from 'node:crypto'
import {openWorkspace} from '../src/storage.js'
import {assetURL,renderKey} from '../src/workspaceSession.js'
// The retention case saves back to back and expects one dated backup per edit.
process.env.FORMA_BACKUP_SPACING='0'


async function fixture(t){
 const temp=join(process.cwd(),'.temp')
 await mkdir(temp,{recursive:true})
 const base=await mkdtemp(join(temp,'forma-prefs-')), data=join(base,'data')
 await mkdir(data)
 let app,url
 async function start(){
  if(app)await new Promise(resolve=>app.close(resolve))
  app=createApp(data)
  await new Promise(r=>app.listen(0,'127.0.0.1',r))
  url='http://127.0.0.1:'+app.address().port
 }
 await start()
 t.after(async()=>{await new Promise(resolve=>app.close(resolve));await rm(base,{recursive:true,force:true})})
 const request=(route,body,headers={})=>fetch(url+'/api/'+route,{method:body?'POST':'GET',
  headers:{origin:url,'content-type':'application/json',...app.access.editorHeaders(),...headers},
  body:body?JSON.stringify(body):undefined})
 const bridge=(route,body)=>request(route,body,app.access.bridgeHeaders())
 async function get(route='settings'){
  const r=await request(route)
  assert.equal(r.status,200,route)
  return r.json()
 }
 async function update(patch){
  const {revision,preferences}=await get()
  const r=await request('settings',{revision,preferences:{...preferences,...patch}})
  const value=await r.json()
  assert.equal(r.status,200,value.error)
  return value
 }
 return {base,data,request,bridge,get,update,start}
}
const project=(revision=null)=>({revision,writeId:randomUUID(),version:1,current:'p',projects:[{id:'p',name:'Example'}]})

test('preferences persist across restart without entering workspace JSON and stale settings fail',async t=>{
 const {request,get,start,update,data}=await fixture(t)
 const original=await get()
 assert.equal(original.preferences.retention,30)
 const saved=await update({language:'es',saveDelay:1000,theme:'light',prefix:'Robot',quality:'low'})
 assert.notEqual(saved.revision,original.revision)
 assert.equal((await request('settings',original)).status,409)
 assert.equal((await request('workspace',project())).status,200)
 await start()
 assert.deepEqual((await get()).preferences,saved.preferences)
 assert.ok(!(await readFile(join(data,'workspace.json'),'utf8')).includes('saveDelay'))
})
test('unsafe or malformed settings never replace a valid configuration',async t=>{
 const {request,get}=await fixture(t)
 const {revision,preferences}=await get()
 for(const patch of [{retention:0},{saveDelay:-4},{fps:500},{theme:'systematic'},{localOnly:1},{stray:true},
   {projectPath:'relative'},{exportPath:'//host/share'},{libraryPath:'https://test'},{device:'unknown'},{blenderPath:'bad.exe'}]){
  const r=await request('settings',{revision,preferences:{...preferences,...patch}})
  assert.equal(r.status,400,JSON.stringify(patch))
 }
 assert.equal((await request('settings',{revision,preferences},{origin:'https://outside.example'})).status,403)
 assert.equal((await request('settings/choose',{kind:'other'})).status,400)
 assert.equal((await get()).picker,process.platform==='win32')
 assert.equal((await get()).revision,revision)
})
test('workspace switch preserves old data, rejects edits from the previous window and persists after restart',async t=>{
 const {request,get,data,base,update,start}=await fixture(t)
 const next=join(base,'other'),out=join(base,'new exports')
 await mkdir(next);await mkdir(out)
 const before=await get('health')
 const first=project()
 assert.equal((await request('workspace',first)).status,200)
 const old=await readFile(join(data,'workspace.json'))
 const changed=await update({projectPath:next,exportPath:out})
 assert.ok(changed.reload)
 const nextSession=(await get('health')).jobSession
 assert.ok(nextSession)
 assert.notEqual(nextSession,before.jobSession)
 await update({theme:'light'})
 assert.equal((await get('health')).jobSession,nextSession)
 assert.equal(await get('workspace'),null)
 assert.equal((await request('workspace',project(),{'X-Forma-Scope':before.scope})).status,409)
 assert.equal((await request('assets/'+randomUUID()+'.png?scope='+before.scope)).status,409)
 assert.equal((await request('workspace',project())).status,200)
 await start()
 assert.notEqual((await get('health')).jobSession,nextSession)
 assert.equal((await get()).paths.data,next)
 assert.equal((await get()).paths.exports,out)
 assert.deepEqual(await readFile(join(data,'workspace.json')),old)
 await update({projectPath:''})
 assert.equal((await get('workspace')).revision,first.writeId)
})
test('invalid configuration blocks workspace access until repaired and preserves the damaged file',async t=>{
 const {request,bridge,data,get,start,update}=await fixture(t)
 await writeFile(join(data,'settings.json'),'{broken')
 await start()
 assert.ok((await get()).issue)
 assert.equal((await request('workspace')).status,503)
 assert.equal((await request('workspace',project())).status,503)
 assert.equal((await bridge('health')).status,403)
 assert.ok((await update({})).reload)
 assert.equal(await get('workspace'),null)
 const backup=(await readdir(data)).find(name=>name.endsWith('.bak'))
 assert.equal(await readFile(join(data,backup),'utf8'),'{broken')
})
test('a disconnected folder never falls back to reading or writing the original workspace',async t=>{
 const {request,base,get,start,update}=await fixture(t)
 const next=join(base,'different')
 await mkdir(next)
 const first=project()
 await request('workspace',first)
 await update({projectPath:next})
 await rename(next,join(base,'unavailable'))
 await start()
 assert.ok((await get()).issue)
 assert.equal((await request('workspace')).status,503)
 assert.equal((await request('workspace',project(first.writeId))).status,503)
 assert.ok((await update({projectPath:''})).reload)
 assert.equal((await get('workspace')).revision,first.writeId)
})
test('library inspection previews a local pack and an explicit refresh detects changes',async t=>{
 const {request,base,get,update}=await fixture(t)
 const pack=join(base,'pack'),media=join(pack,'public')
 await mkdir(media,{recursive:true})
 await writeFile(join(media,'studio-reel.mp4'),'local fixture')
 const report=await (await request('settings/library',{path:pack})).json()
 assert.equal(report.assets.reel,true)
 assert.equal((await get()).preferences.libraryPath,'')
 assert.ok((await update({libraryPath:pack})).reload)
 const {preferences,revision}=await get()
 const rejected=await request('settings',{revision,preferences:{...preferences,exportPath:media}})
 assert.equal(rejected.status,400)
 await writeFile(join(media,'studio-reel.mp4'),'')
 const result=await request('settings',{revision,preferences,refreshLibrary:true})
 assert.equal((await result.json()).reload,true)
 assert.equal((await get('health')).assets.reel,false)
})
test('recovery window follows the configured limit and retains only the newest snapshots',async t=>{
 const {request,get,update}=await fixture(t)
 await update({retention:5})
 let revision=null
 for(let i=0;i<8;i++){
  const saved=project(revision)
  saved.projects[0].brief='Edit '+i
  assert.equal((await request('workspace',saved)).status,200)
  revision=saved.writeId
 }
 const {items}=await get('recovery')
 assert.equal(items.length,5)
 assert.equal((await get('recovery/'+items[0].id)).current,'p')
})
test('explicit privacy choices stop the local bridge without blocking the editor',async t=>{
 const {bridge,get,update}=await fixture(t)
 await update({integrations:'read'})
 assert.equal((await bridge('workspace',project())).status,403)
 assert.equal((await bridge('workspace')).status,200)
 await update({integrations:'off'})
 assert.equal((await bridge('workspace')).status,403)
 assert.equal(await get('workspace'),null)
})
test('cache cleanup removes only completed job descriptors and keeps personal files',async t=>{
 const {request,data,get}=await fixture(t)
 const id=randomUUID(),dir=join(data,'jobs',id)
 await mkdir(dir,{recursive:true})
 await writeFile(join(dir,'job.json'),JSON.stringify({source:'import',parts:[],output:join(data,'Example-'+id.slice(0,8)+'.blend')}))
 await writeFile(join(dir,'other.txt'),'keep')
 await writeFile(join(data,'other.txt'),'keep')
 assert.equal((await get()).cache.count,1)
 const {revision}=await get()
 assert.equal((await request('settings/clear-cache',{revision})).status,200)
 assert.deepEqual(await readdir(dir),['other.txt'])
 assert.equal(await readFile(join(data,'other.txt'),'utf8'),'keep')
})

test('saving respects the chosen delay and explicit flush bypasses the timer',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 let writes=0
 const q=createSaveQueue(null,input=>{writes++;return {ok:true,revision:input.writeId}},()=>{},1000)
 t.after(()=>q.dispose())
 q.edit({n:1})
 t.mock.timers.tick(999)
 assert.equal(writes,0)
 t.mock.timers.tick(1)
 await Promise.resolve()
 assert.equal(writes,1)
 q.edit({n:2})
 await q.flush()
 assert.equal(writes,2)
})
test('a pinned character opens without changing the stored workspace',async t=>{
 const workspace={revision:'r1',projects:[{id:'a',source:'import',files:[]},{id:'b',source:'import',files:[]}],current:'a'}
 t.mock.method(globalThis,'fetch',async path=>Response.json(path==='/api/health'?{assets:{},scope:'folder-a',jobSession:'worker-a',preferences:{startup:'b'}}:workspace))
 const {db,saved,chooseProject}=await openWorkspace()
 assert.equal(chooseProject,false)
 assert.equal(db.current,'b')
 assert.equal(db,saved)
 assert.equal(workspace.current,'a')
 const key=randomUUID()+'.glb'
 assert.equal(assetURL(key),'/api/assets/'+key+'?scope=folder-a')
 assert.equal(renderKey('b'),'forma-image-worker-a-b')
})

test('startup offers saved projects before loading a model and respects resume and pinned preferences',async t=>{
 const workspace={revision:'r1',current:'a',projects:[{id:'a',name:'First',source:'import',files:[]},{id:'b',name:'Studio',source:'import',files:[]}]}
 let preferences={},saved=workspace
 t.mock.method(globalThis,'fetch',async(path,{method})=>{
  assert.equal(method,'GET')
  return Response.json(path==='/api/health'?{assets:{},preferences,scope:'pick',jobSession:'session'}:saved)
 })
 for(const [startup,choose,id] of [[undefined,true,'a'],['choose',true,'a'],['last',false,'a'],['b',false,'b'],['missing',true,'a']]){
  preferences=startup?{startup}:{}
  const loaded=await openWorkspace()
  assert.equal(loaded.chooseProject,choose)
  assert.equal(loaded.db.current,id)
  assert.equal(loaded.db,loaded.saved)
 }
 saved=null
 preferences={startup:'choose'}
 assert.equal((await openWorkspace()).chooseProject,false)
})
