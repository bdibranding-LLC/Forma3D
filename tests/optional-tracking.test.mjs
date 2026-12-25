import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,rm,writeFile,readFile,link,mkdir,symlink,realpath,copyFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {modelDigests,checkModels} from '../tools/tracking_models.mjs'
import {folderModels} from '../src/trackingWorker.js'
import {availableModels,trackerFiles,trackerSupport,verifiedModel} from '../src/trackingChannels.js'
import {inspectTrackingFolder} from '../server/tracking.mjs'
import {createApp} from '../server/app.mjs'

test('a missing or invalid model only disables its own tracker',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-trackers-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const files=Object.keys(modelDigests)
 const expected=Object.fromEntries(files.map(file=>[file,createHash('sha256').update(file).digest('hex')]))
 assert.deepEqual(checkModels(dir,expected),{enabled:false,missing:files,invalid:[]})
 await writeFile(join(dir,files[0]),files[0])
 assert.deepEqual(checkModels(dir,expected).missing,files.slice(1))
 for(const file of files.slice(1))await writeFile(join(dir,file),file)
 assert.equal(checkModels(dir,expected).enabled,true)
 const verified=checkModels(dir,expected,files[1])
 assert.equal(verified.content.toString(),files[1])
 await writeFile(join(dir,files[1]),'unverified')
 assert.equal(verified.content.toString(),files[1])
 assert.equal(checkModels(dir,expected,files[0]).content.toString(),files[0])
 assert.equal(checkModels(dir,expected,files[1]).content,undefined)
 assert.deepEqual(checkModels(dir,expected),{enabled:true,missing:[],invalid:[files[1]]})
})

test('capture combines rig support with verified models and all face dependencies',async()=>{
 const rig={body:true,face:true,fingers:true,lipSync:true,tongue:true,useAudio:true}
 const pose=availableModels({enabled:true,missing:[trackerFiles.hand],invalid:[trackerFiles.face]},folderModels)
 assert.deepEqual(pose,{pose:folderModels.pose})
 assert.deepEqual(trackerSupport(rig,pose),{body:true,face:false,fingers:false,lipSync:false,tongue:false,useAudio:false})
 assert.deepEqual(trackerSupport(rig,{face:folderModels.face}),{...rig,body:false,fingers:false})
 assert.deepEqual(trackerSupport({...rig,fingers:false},folderModels),{...rig,fingers:false})
 assert.deepEqual(availableModels(null,folderModels),{})
 await assert.rejects(verifiedModel('pose',new Uint8Array([1,2,3]).buffer),/Unverified/)
})

test('folder URLs and optional asset imports match the three published digests',async()=>{
 const notices=await readFile(new URL('../THIRD_PARTY_NOTICES.md',import.meta.url),'utf8')
 const assets=await readFile(new URL('../src/trackingAssets.js',import.meta.url),'utf8')
 assert.deepEqual(Object.keys(folderModels),['pose','face','hand'])
 assert.deepEqual(Object.values(folderModels),Object.keys(modelDigests).map(name=>'/studio/tracking/'+name))
 for(const [key,url] of Object.entries(folderModels)){
  const name=url.split('/').at(-1),hash=modelDigests[name]
  assert.ok(assets.includes("import "+key+" from './"+name+"?url'"),name)
  assert.ok(notices.split('\n').some(line=>line.includes('src/'+name)&&line.includes(hash)),name)
 }
})

async function fixture(t,trackingPath=''){
 const dir=await realpath(await mkdtemp(join(tmpdir(),'forma-tracking-')))
 const revision=crypto.randomUUID()
 await writeFile(join(dir,'settings.json'),JSON.stringify({revision,preferences:{trackingPath}}))
 const app=createApp(dir)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{
  await new Promise(resolve=>app.close(resolve))
  await rm(dir,{recursive:true,force:true})
 })
 const origin='http://127.0.0.1:'+app.address().port
 const editor=app.access.editorHeaders(),bridge=app.access.bridgeHeaders()
 const get=(path,headers)=>fetch(origin+path,{headers})
 const post=(path,input,headers=editor)=>fetch(origin+path,{method:'POST',headers:{origin,...headers},body:JSON.stringify(input)})
 const response=await post('/api/session',{})
 const cookie=response.headers.getSetCookie().find(c=>c.endsWith('Path=/studio/')).split(';')[0]
 const media={cookie,'sec-fetch-site':'same-origin'}
 return {dir,get,post,editor,bridge,media,revision}
}

test('tracking rejects hard-linked files, linked folders and linked ancestors',async t=>{
 const dir=await realpath(await mkdtemp(join(tmpdir(),'forma-tracking-links-')))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const folder=join(dir,'models'),alias=join(dir,'alias'),name=Object.keys(modelDigests)[0]
 await mkdir(join(folder,'inner'),{recursive:true})
 await writeFile(join(folder,name),'fixture')
 try{
  await link(join(folder,name),join(dir,'copy'))
  await symlink(folder,alias,process.platform==='win32'?'junction':'dir')
 }catch(e){
  if(['EPERM','EACCES','ENOTSUP','ENOSYS'].includes(e.code))return t.skip('No link privileges')
  throw e
 }
 const expected={[name]:createHash('sha256').update('fixture').digest('hex')}
 assert.deepEqual(checkModels(folder,expected).invalid,[name])
 for(const path of [alias,join(alias,'inner')])assert.throws(()=>inspectTrackingFolder(path),{status:400})
})

test('folder checks reject network locations, sets with no verified models and unknown media',async t=>{
 const {dir,get,post,editor,bridge,media,revision}=await fixture(t)
 const names=Object.keys(modelDigests)
 const folder=join(dir,'models')
 await mkdir(folder)
 await writeFile(join(folder,names[1]),'incorrect')
 await writeFile(join(folder,'other.task'),'private')
 const probe='/api/settings/tracking'
 const res=await post(probe,{path:folder})
 assert.equal(res.status,200)
 assert.deepEqual(await res.json(),{enabled:false,missing:[names[0],names[2]],invalid:[names[1]]})
 assert.equal((await post(probe,{path:folder},bridge)).status,403)
 assert.equal((await post(probe,{path:folder},media)).status,401)
 assert.equal((await post('/api/settings',{revision,preferences:{trackingPath:folder}})).status,400)
 assert.equal((await (await get('/api/settings',editor)).json()).preferences.trackingPath,'')
 for(const path of ['//host/share','relative',{},'',join(dir,'absent')])
  assert.throws(()=>inspectTrackingFolder(path),{status:400})
 assert.equal((await get(folderModels.pose)).status,401)
 assert.equal((await get(folderModels.pose,bridge)).status,403)
 assert.equal((await get(folderModels.pose,media)).status,404)
 assert.equal((await get(folderModels.pose+'?name=x',media)).status,403)
})

test('missing tracking drive leaves the editor and other preferences usable',async t=>{
 const {get,post,editor,media,revision}=await fixture(t,join(tmpdir(),'absent-'+crypto.randomUUID()))
 const {preferences,issue}=await (await get('/api/settings',editor)).json()
 assert.ok(!issue)
 assert.equal((await get('/api/workspace',editor)).status,200)
 assert.equal((await get(folderModels.face,media)).status,400)
 assert.equal((await post('/api/settings',{revision,preferences:{...preferences,theme:'light'}})).status,200)
})

test('[library] a partial folder can be saved, used and rechecked without a restart',async t=>{
 if(!checkModels(resolve('src')).enabled||checkModels(resolve('src')).missing.length)return t.skip('Local model folder unavailable.')
 const {dir,post,get,media,revision}=await fixture(t)
 const folder=join(dir,'models')
 await mkdir(folder)
 const restore=key=>copyFile(resolve('src',trackerFiles[key]),join(folder,trackerFiles[key]))
 await restore('pose')
 await writeFile(join(folder,trackerFiles.face),'wrong')
 assert.equal((await post('/api/settings',{revision,preferences:{trackingPath:folder}})).status,200)
 const models=async()=>availableModels(await (await post('/api/settings/tracking',{path:folder})).json(),folderModels)
 assert.deepEqual(await models(),{pose:folderModels.pose})
 const response=await get(folderModels.pose,media)
 assert.equal(response.status,200)
 assert.ok((await verifiedModel('pose',await response.arrayBuffer())).length)
 assert.equal((await get(folderModels.face,media)).status,409)
 assert.equal((await get(folderModels.hand,media)).status,409)
 await restore('hand')
 assert.equal((await models()).hand,folderModels.hand)
 assert.equal((await get(folderModels.hand,media)).status,200)
 await writeFile(join(folder,trackerFiles.pose),'bad data')
 assert.equal((await get(folderModels.pose,media)).status,409)
 assert.equal((await get(folderModels.hand,media)).status,200)
})

test('[library] only the approved models are served to an authenticated local worker',async t=>{
 const folder=resolve('src')
 const report=checkModels(folder)
 if(report.missing.length||report.invalid.length)return t.skip('Local model folder unavailable.')
 const {get,post,media,revision}=await fixture(t)
 const result=await post('/api/settings',{revision,preferences:{trackingPath:folder}})
 assert.equal(result.status,200)
 const saved=await result.json()
 assert.equal(saved.reload,false)
 for(const [name,hash] of Object.entries(modelDigests)){
  const response=await get('/studio/tracking/'+name,media)
  assert.equal(response.status,200)
  assert.equal(response.headers.get('cache-control'),'no-store')
  assert.equal(createHash('sha256').update(new Uint8Array(await response.arrayBuffer())).digest('hex'),hash)
 }
 assert.equal((await get(folderModels.pose,{cookie:media.cookie})).status,401)
 for(const name of ['poseTracker.js','constructor','other.task','x%2Fface_landmarker.task'])
  assert.equal((await get('/studio/tracking/'+name,media)).status,404)
 assert.equal((await post('/api/settings',{revision:saved.revision,preferences:{trackingPath:''}})).status,200)
 assert.equal((await get(folderModels.hand,media)).status,404)
})
