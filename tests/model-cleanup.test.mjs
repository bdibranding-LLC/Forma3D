import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cleanupDefaults,cleanupRecord,importOptions,validCleanupProfiles} from '../src/cleanupProfiles.js'
import {preferenceDefaults} from '../src/preferenceDefaults.js'
import {newAssembly,attachGenerated} from '../src/generatedModel.js'
import {included,setPart} from '../src/model.js'
import {objectExportInfo} from '../src/objectExportInfo.js'
import {createApp,checkAsset} from '../server/app.mjs'
import {describeAsset} from '../server/gameHandoff.mjs'

const asset=()=>({key:randomUUID()+'.glb',size:2048})
const report={profile:'unreal',kind:'prop',yaw:90,applied:['height','ground','triangles'],skipped:[],
 before:{triangles:5000,size:[2,2,2],texture:4096},after:{triangles:3000,size:[1,1,1],texture:2048}}

test('cleanup settings stay local to the selected profile and kind',()=>{
 const p=structuredClone(preferenceDefaults)
 assert.ok(validCleanupProfiles(p.cleanupProfiles))
 const u=p.cleanupProfiles.unreal
 assert.equal(u.islands,false)
 assert.equal(u.head.ground,false)
 assert.equal(u.prop.ground,true)
 // Simulate the editor replacing only the profile being edited.
 p.cleanupProfiles.unreal={...u,prop:{height:1.4,triangles:500,ground:false},yaw:90}
 assert.equal(importOptions(p,4).height,1.4)
 assert.equal(importOptions(p,4).triangles,500)
 assert.equal(importOptions(p,1).height,0)
 assert.equal(importOptions(p,3).kind,'character')
 assert.equal(importOptions({...p,gameProfile:'aio'},4).yaw,0)
 assert.equal(importOptions({...p,gameProfile:'aio'},4).height,0)
 assert.equal(importOptions(p,4).lods,undefined)
 assert.throws(()=>importOptions(p,2))
 for(const changes of [{weld:1},{texture:4000},{yaw:10},{collision:'yes'},{script:'test'},
  ...[{height:-2},{height:Infinity},{height:null},{triangles:2.5},{triangles:-2},{ground:'no'}].map(patch=>({head:{...u.head,...patch}}))]){
  assert.equal(validCleanupProfiles({...cleanupDefaults,unreal:{...u,...changes}}),false)
 }
})

test('cleanup preserves the download, other objects and existing edits across version changes',()=>{
 const other=asset(),original=asset(),copy=asset()
 const p=newAssembly([],{stage:4,provider:'meshy',asset:other})
 Object.assign(p,attachGenerated(p,{stage:4,provider:'tripo',asset:original}))
 p.files[1].position=[2,0,0]
 Object.assign(p,attachGenerated(p,{stage:4,provider:'tripo',asset:copy,original,cleanup:report}))
 assert.deepEqual(included(p).map(f=>f.key),[other.key,copy.key])
 assert.deepEqual(p.files[1].position,[2,0,0])
 assert.equal(p.files.length,3)
 p.files=setPart(p,{...p.files[1],enabled:true})
 assert.deepEqual(included(p).map(f=>f.key),[other.key,original.key])
 p.files=setPart(p,{...p.files[2],enabled:true})
 assert.deepEqual(included(p).map(f=>f.key),[other.key,copy.key])
 for(const stage of [1,3]){
  const job={stage,provider:'meshy',asset:copy,original,cleanup:{...report,kind:stage===1?'head':'character'}}
  const model=newAssembly([],job)
  assert.equal(model.files.length,2)
  assert.deepEqual(included(model).map(f=>f.key),[copy.key])
  assert.equal(model.files[1].key,original.key)
  assert.equal(model.files[1].cleanup,undefined)
 }
})

test('game exports keep cleanup metrics but discard unexpected fields and identifiers',()=>{
 const job={stage:4,provider:'tripo',original:asset(),asset:asset(),cleanup:{...report,private:'secret',before:{...report.before,notes:'secret'}}}
 const p=newAssembly([],job)
 const options={profile:'unreal',...preferenceDefaults.gameProfiles.unreal}
 const info=objectExportInfo(p,options)
 const doc={scenes:[{extras:{forma3d:info}}]}
 const meta=describeAsset(doc,{kind:'prop'},p,preferenceDefaults)
 assert.deepEqual(meta.parts[0].cleanup,report)
 for(const value of ['secret',job.asset.key.slice(0,8),job.original.key.slice(0,8)])assert.ok(!JSON.stringify(meta).includes(value))
 for(const patch of [{profile:'elsewhere'},{kind:'folder'},{applied:['private']},{yaw:'url'},{before:{...report.before,size:[1,'secret',0]}}])
  assert.equal(cleanupRecord({...report,...patch}),null)
})

function protectedGlb(extra){
 const doc={asset:{version:'2.0'},scenes:[{}],meshes:[{primitives:[{}]}],...extra}
 const json=JSON.stringify(doc),chunk=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
 const header=Buffer.alloc(20)
 ;[0x46546c67,2,20+chunk.length,chunk.length,0x4e4f534a].forEach((n,i)=>header.writeUInt32LE(n,i*4))
 return Buffer.concat([header,chunk])
}

async function localJob(t){
 const base=await mkdtemp(join(tmpdir(),'forma-cleanup-test-'))
 const app=createApp(base,{fetcher:()=>assert.fail('Unexpected provider request')})
 t.after(async()=>{await new Promise(done=>app.close(done));await rm(base,{recursive:true,force:true})})
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 const origin='http://127.0.0.1:'+app.address().port
 let scope=''
 const api=async(path,value,auth=app.access.editorHeaders())=>{
  const response=await fetch(origin+'/api/'+path,{method:value?'POST':'GET',
   headers:{origin,...auth,'Content-Type':'application/json','X-Forma-Scope':scope},body:JSON.stringify(value)})
  return {status:response.status,body:await response.json()}
 }
 scope=(await api('health')).body.scope
 const ref={projectId:randomUUID(),id:randomUUID(),stage:4}
 const files=join(base,'assets'),jobs=join(base,'generation'),key=asset().key
 await mkdir(files);await mkdir(jobs)
 async function record(bytes,patch={}){
  await writeFile(join(files,key),bytes)
  await writeFile(join(jobs,ref.id+'.json'),JSON.stringify({...ref,provider:'tripo',status:'done',asset:{key,size:bytes.length},...patch}))
 }
 const clean=(patch,auth)=>api('generation/clean',{...ref,...patch},auth)
 const accept=preview=>api('generation/accept',{...ref,preview})
 return {api,clean,accept,record,files,key,bridge:app.access.bridgeHeaders()}
}

test('offline cleanup is editor-only and bypasses Blender for rigs, morphs and animation',async t=>{
 const {api,record,clean,bridge,files,key}=await localJob(t)
 for(const extra of [{skins:[{}]},{animations:[{}]},{meshes:[{primitives:[{targets:[{}]}]}]}]){
  const glb=protectedGlb(extra)
  await record(glb)
  assert.deepEqual(await clean({key:'../other.glb',blenderPath:'test'}),{status:200,body:{protected:true}})
  assert.deepEqual(await readFile(join(files,key)),glb)
 }
 assert.equal((await clean({},bridge)).status,403)
 assert.equal((await clean({stage:1})).status,404)
 assert.equal((await clean({id:'../other'})).status,400)
 await record(protectedGlb({images:[{uri:'../private.png'}]}))
 assert.equal((await clean()).status,400)
 await record(protectedGlb({}),{status:'pending'})
 assert.equal((await clean()).status,400)
 await record(protectedGlb({}),{asset:{key:'../external.glb',size:12}})
 assert.equal((await clean()).status,400)
 const {revision,preferences}=(await api('settings')).body
 assert.equal(preferences.localOnly,true)
 preferences.cleanupProfiles.unreal.prop.height=-2
 assert.equal((await api('settings',{preferences,revision})).status,400)
 preferences.cleanupProfiles.unreal.prop.height=0
 preferences.cleanupProfiles.unreal.enabled=false
 assert.equal((await api('settings',{preferences,revision})).status,200)
 assert.match((await clean()).body.error,/Turn on automatic cleanup/)
 assert.deepEqual(await readdir(files),[key])
})

if(process.env.FORMA_TEST_BLENDER==='1')test('local Blender cleans Scout once and retains the original when settings change',async t=>{
 const {api,record,clean,accept,files,key}=await localJob(t)
 const original=await readFile('examples/Scout.glb')
 await record(original)
 const run=async()=>{
  let {body,status}=await clean()
  assert.equal(status,200,body.error)
  if(body.preview){
   const {preview}=body
   assert.equal((await accept(randomUUID())).status,409)
   const result=await accept(preview)
   assert.equal(result.status,200,result.body.error)
   assert.equal((await accept(preview)).status,409)
   body=result.body
  }
  assert.ok(body.asset.key!==key)
  const bytes=await readFile(join(files,body.asset.key))
  assert.equal(body.asset.size,bytes.length)
  assert.ok(checkAsset('glb',bytes).meshes.length)
  return body
 }
 const draft=await clean()
 assert.ok(draft.body.preview)
 assert.deepEqual(await readdir(files),[key])
 const first=await run()
 assert.equal((await accept(draft.body.preview)).status,409)
 assert.deepEqual(await run(),first)
 const {revision,preferences}=(await api('settings')).body
 preferences.cleanupProfiles.unreal.prop={height:1.75,triangles:7000,ground:true}
 assert.equal((await api('settings',{revision,preferences})).status,200)
 const second=await run()
 assert.notEqual(first.asset.key,second.asset.key)
 assert.ok(Math.abs(second.cleanup.after.size[1]-1.75)<.0001)
 assert.ok(second.cleanup.after.triangles<second.cleanup.before.triangles)
 assert.deepEqual(await readFile(join(files,key)),original)
 assert.equal((await readdir(files)).length,3)
})
