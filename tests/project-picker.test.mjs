import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,readFile,rm,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createApp} from '../server/app.mjs'
import {createWorkspaceStore} from '../server/workspace.mjs'
import {openWorkspace,loadPickedWorkspace} from '../src/storage.js'
import {createSaveQueue} from '../src/saveQueue.js'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {sceneProject} from '../src/sceneModel.js'

async function folder(t){
 const path=await mkdtemp(join(tmpdir(),'forma-picker-'))
 t.after(()=>rm(path,{recursive:true,force:true}))
 return path
}
function workspace(){
 const actor=character('Actor')
 actor.notes={0:'private note'}
 const projects=[actor,objectProject('Prop'),environmentProject('Room'),sceneProject('Set')]
 return {writeId:randomUUID(),version:1,projects,current:actor.id,hairTags:{one:['local']},
  versions:{[actor.id]:[{id:randomUUID(),name:'Draft',project:actor}]}}
}
async function fixture(t){
 const root=await folder(t),data=join(root,'data')
 await mkdir(data)
 const server=createApp(data)
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(()=>new Promise(r=>server.close(r)))
 const origin='http://127.0.0.1:'+server.address().port
 const calls=[]
 let scope
 function send(route,method='GET',input,headers={}){
  return fetch(origin+'/api/'+route,{method,headers:{...server.access.editorHeaders(),origin,
   ...(scope?{'x-forma-scope':scope}:{}),...headers},body:input&&JSON.stringify(input)})
 }
 async function request(route,method='GET',input){
  calls.push(method+' '+route)
  const response=await send(route,method,input)
  const value=await response.json()
  if(!response.ok)throw Object.assign(Error(value.error),{status:response.status})
  if(route==='health')scope=value.scope
  return value
 }
 return {data,root,server,request,send,calls}
}

test('choose lists only names, modes and identifiers, then hydrates once and saves only a changed selection',async t=>{
 const {request,calls}=await fixture(t)
 const first=workspace()
 await request('workspace','POST',first)
 calls.length=0
 const launch=await openWorkspace(null,request)
 assert.deepEqual(calls,['GET health','GET workspace/summary'])
 assert.equal(launch.db,null)
 assert.equal(launch.saved,null)
 assert.equal(launch.chooseProject,true)
 assert.deepEqual(launch.summary,{revision:first.writeId,current:first.current,
  projects:first.projects.map(({id,name,mode})=>({id,name,mode:mode||'character'}))})
 for(const id of [null,first.current,first.projects[2].id]){
  calls.length=0
  const {saved,db}=await loadPickedWorkspace(launch.summary,id,request)
  assert.equal(saved.current,first.current)
  assert.equal(db.current,id??first.current)
  assert.deepEqual(db.versions,first.versions)
  assert.deepEqual(db.hairTags,first.hairTags)
  const queue=createSaveQueue(saved,input=>request('workspace','POST',input),()=>{})
  queue.edit(db)
  await queue.flush()
  assert.ok(queue.savedRevision)
  queue.dispose()
  assert.deepEqual(calls,id&&id!==first.current?['GET workspace','POST workspace']:['GET workspace'])
 }
 assert.equal((await request('workspace/summary')).current,first.projects[2].id)
 assert.deepEqual((await request('workspace')).projects,first.projects)
 assert.deepEqual(await request('recovery'),{items:[]})
})

test('stale picker selections refresh without saving or choosing the wrong project',async t=>{
 const {request,calls,data}=await fixture(t)
 const first=workspace()
 await request('workspace','POST',first)
 const {summary}=await openWorkspace(null,request)
 const updated={...first,projects:first.projects.slice(0,2),revision:first.writeId,writeId:randomUUID()}
 await request('workspace','POST',updated)
 calls.length=0
 const stale=await loadPickedWorkspace(summary,first.projects[2].id,request)
 assert.deepEqual(calls,['GET workspace','GET workspace/summary'])
 assert.equal(stale.db,undefined)
 assert.equal(stale.summary.revision,updated.writeId)
 assert.equal(stale.summary.projects.length,2)
 assert.equal((await loadPickedWorkspace(stale.summary,first.current,request)).saved.revision,updated.writeId)
 await unlink(join(data,'workspace.json'))
 await assert.rejects(loadPickedWorkspace(stale.summary,first.current,request),/unavailable/)
 assert.equal(await request('workspace/summary'),null)
})

test('editor-only summary binds to the current folder and skips full data for an empty first launch',async t=>{
 const {request,send,server,calls,root}=await fixture(t)
 const launch=await openWorkspace(null,request)
 assert.equal(launch.chooseProject,false)
 assert.equal(launch.db.projects.length,1)
 assert.equal(launch.saved,null)
 assert.deepEqual(calls,['GET health','GET workspace/summary'])
 const read=headers=>send('workspace/summary','GET',null,headers)
 assert.equal((await read({authorization:''})).status,401)
 assert.equal((await read(server.access.bridgeHeaders())).status,403)
 assert.equal((await read({'x-forma-scope':''})).status,403)
 assert.equal((await read({'x-forma-scope':'stale'})).status,409)
 await request('workspace','POST',workspace())
 const {summary}=await openWorkspace(null,request)
 const {revision,preferences}=await request('settings')
 const projectPath=join(root,'other')
 await mkdir(projectPath)
 await request('settings','POST',{revision,preferences:{...preferences,projectPath}})
 await assert.rejects(loadPickedWorkspace(summary,summary.current,request),{status:409})
 assert.equal((await read()).status,409)
 assert.equal((await openWorkspace(null,request)).saved,null)
})

test('cached metadata survives restart, validates file changes and cannot mask damage or replace recovery data',async t=>{
 const data=await folder(t),file=join(data,'workspace.json'),cache=file+'.summaries'
 const first=workspace()
 first.projects[0].brief='heavy workspace payload'.repeat(30000)
 await createWorkspaceStore(data).save(first)
 const raw=await readFile(file,'utf8')
 const cached=await readFile(cache,'utf8')
 assert.doesNotMatch(cached,/private note|heavy workspace payload|hairTags|Draft/)
 const parse=JSON.parse
 let full=0
 t.mock.method(JSON,'parse',(text,...rest)=>{
  if(text.includes('heavy workspace payload'))full++
  return parse(text,...rest)
 })
 const warm=await createWorkspaceStore(data).summary()
 assert.equal(full,0)
 assert.equal(warm.revision,first.writeId)
 await writeFile(cache,cached.replace('Actor','Wrong'))
 const reopened=createWorkspaceStore(data)
 assert.deepEqual(await reopened.summary(),warm)
 assert.equal(full,1)
 assert.deepEqual(await reopened.summary(),warm)
 assert.equal(full,1)
 await writeFile(file,raw.replace('Actor','Other'))
 assert.equal((await reopened.summary()).projects[0].name,'Other')
 assert.equal(full,2)
 await writeFile(file,'{')
 await assert.rejects(reopened.summary(),SyntaxError)
 assert.equal(await readFile(file,'utf8'),'{')
})

test('legacy migration waits for opening, and last or pinned startup bypasses the summary',async t=>{
 const {request,data,calls}=await fixture(t)
 const {version,projects,current}=workspace()
 const raw=JSON.stringify({version,projects,current})
 await writeFile(join(data,'workspace.json'),raw)
 const launch=await openWorkspace(null,request)
 assert.match(launch.summary.revision,/^legacy-/)
 const selected=await loadPickedWorkspace(launch.summary,current,request)
 assert.equal(selected.saved.versions[current][0].name,'Starting look')
 assert.equal(selected.db,selected.saved)
 for(const startup of ['last',projects[1].id]){
  const {revision,preferences}=await request('settings')
  await request('settings','POST',{revision,preferences:{...preferences,startup}})
  calls.length=0
  const result=await openWorkspace(null,request)
  assert.deepEqual(calls,['GET health','GET workspace'])
  assert.equal(result.db.current,startup==='last'?current:startup)
  assert.equal(result.db,result.saved)
  assert.equal(result.chooseProject,false)
 }
 assert.equal(await readFile(join(data,'workspace.json'),'utf8'),raw)
})
