import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,readFile,readdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cleanupDefaults,cleanupOptions} from '../src/cleanupProfiles.js'
import {importKind,attachImport} from '../src/importCleanup.js'
import {included,setPart} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {sceneSnapshot} from '../src/sceneModel.js'
import {createApp,checkAsset} from '../server/app.mjs'
import {cleanupPreview} from '../server/modelCleanup.mjs'

const prop=()=>({key:randomUUID()+'.glb',name:'Scout.GLB',type:'glb',kind:'Prop',stage:4,size:2048,enabled:true})

test('import cleanup classifies local models and leaves fitted parts in body coordinates',()=>{
 const file=prop()
 assert.equal(importKind(file),'prop')
 for(const [kind,stage,result] of [['3D model',1,'head'],['Body',3,'character'],['3D model',3,'character'],
  ['Top',3,'part'],['Trousers',3,'part'],['Footwear',3,'part'],['Pendant',4,null],['Piercing',4,null]]){
  assert.equal(importKind({...file,kind,stage}),result)
 }
 for(const patch of [{type:'obj'},{type:'png'},{generatedBy:'meshy'},{originalKey:prop().key},{walkCycle:true},{videoMotion:true}]){
  assert.equal(importKind({...file,...patch}),null)
 }
 const profile={...cleanupDefaults.aio,yaw:90,character:{height:1.8,ground:true,triangles:500},texture:1024}
 const settings={gameProfile:'aio',cleanupProfiles:{aio:profile}}
 assert.deepEqual(cleanupOptions(settings,'part'),{...cleanupOptions(settings,'character'),
  kind:'part',height:0,ground:false,triangles:0,yaw:0})
})

test('imported originals and cleaned copies remain selectable without duplicating visible scene meshes',()=>{
 const project=objectProject('Imported'),other=prop(),original=prop()
 Object.assign(project,attachImport(project,other,null))
 const copy={asset:{key:randomUUID()+'.glb',size:1024},cleanup:{kind:'prop',profile:'unreal'}}
 Object.assign(project,attachImport(project,original,copy))
 assert.equal(project.active,copy.asset.key)
 const clean=project.files.find(f=>f.key===project.active)
 assert.deepEqual(clean,{...original,...copy.asset,name:'Scout (clean).glb',originalKey:original.key,cleanup:copy.cleanup})
 assert.deepEqual(project.files.find(f=>f.key===original.key),{...original,enabled:false})
 assert.deepEqual(sceneSnapshot(project).files.map(f=>f.key),[other.key,clean.key])
 const edited={...original,position:[1,2,3],scale:2,objectEdits:{color:'#dedeff'}}
 project.files=setPart(project,edited)
 assert.deepEqual(included(project),[other,edited])
 const second={...copy,asset:{...copy.asset,key:randomUUID()+'.glb'}}
 Object.assign(project,attachImport(project,original,second))
 assert.deepEqual(included(project),[other,{...clean,...edited,...second.asset,name:clean.name}])
 project.files=setPart(project,{...clean,enabled:true})
 assert.deepEqual(included(project),[other,clean])
})

function glb(patch={}){
 const doc={asset:{version:'2.0'},scenes:[{}],meshes:[{primitives:[{}]}],...patch}
 const json=JSON.stringify(doc),chunk=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
 const header=Buffer.alloc(20)
 ;[0x46546c67,2,20+chunk.length,chunk.length,0x4e4f534a].forEach((n,i)=>header.writeUInt32LE(n,i*4))
 return Buffer.concat([header,chunk])
}

async function editor(t,preferences={}){
 const base=await mkdtemp(join(tmpdir(),'forma-import-test-'))
 const settings=join(base,'settings.json')
 await writeFile(settings,JSON.stringify({revision:randomUUID(),preferences:{libraryPath:base,...preferences}}))
 const app=createApp(base,{fetcher:()=>assert.fail('Unexpected provider request')})
 t.after(async()=>{await new Promise(done=>app.close(done));await rm(base,{recursive:true,force:true})})
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 const origin='http://127.0.0.1:'+app.address().port
 let scope=''
 async function api(path,value,headers={}){
  const binary=Buffer.isBuffer(value)
  const response=await fetch(origin+'/api/'+path,{method:value===undefined?'GET':'POST',
   headers:{origin,...app.access.editorHeaders(),'X-Forma-Scope':scope,
    'Content-Type':binary?'model/gltf-binary':'application/json',...headers},
   body:binary?value:JSON.stringify(value)})
  const model=response.headers.get('content-type')==='model/gltf-binary'
  return {status:response.status,body:model?Buffer.from(await response.arrayBuffer()):await response.json()}
 }
 scope=(await api('health')).body.scope
 async function upload(bytes){
  const {status,body}=await api('assets/glb',bytes)
  assert.equal(status,201,body.error)
  return body.key
 }
 return {api,upload,settings,files:join(base,'assets'),bridge:app.access.bridgeHeaders()}
}

test('legacy profiles inherit their own cleanup choice once and save independent import switches',async t=>{
 const cleanupProfiles=JSON.parse(JSON.stringify(cleanupDefaults))
 for(const profile of Object.values(cleanupProfiles))delete profile.imports
 cleanupProfiles.aio.enabled=false
 cleanupProfiles.unreal.texture=2048
 const {api,settings}=await editor(t,{cleanupProfiles})
 const {preferences,revision,issue}=(await api('settings')).body
 assert.ok(!issue,issue)
 const {aio,unreal}=preferences.cleanupProfiles
 assert.equal(aio.imports,false)
 assert.equal(unreal.imports,true)
 assert.equal(unreal.texture,2048)
 for(const value of [1,null,'false']){
  unreal.imports=value
  assert.equal((await api('settings',{preferences,revision})).status,400)
 }
 unreal.imports=false
 aio.imports=true
 assert.equal((await api('settings',{preferences,revision})).status,200)
 assert.deepEqual(JSON.parse(await readFile(settings,'utf8')).preferences.cleanupProfiles,preferences.cleanupProfiles)
 assert.deepEqual((await api('settings')).body.preferences.cleanupProfiles,preferences.cleanupProfiles)
})

test('import cleanup requires the current editor and accepts only local GLB keys and supported roles',async t=>{
 const {api,upload,bridge,files}=await editor(t)
 const key=await upload(glb()),request={key,kind:'prop'}
 assert.equal((await api('cleanup',request,{authorization:''})).status,401)
 assert.equal((await api('cleanup',request,bridge)).status,403)
 assert.equal((await api('cleanup',request,{'X-Forma-Scope':''})).status,403)
 assert.equal((await api('cleanup',request,{'X-Forma-Scope':randomUUID()})).status,409)
 assert.equal((await api('cleanup?key='+key,request)).status,403)
 assert.equal((await api('cleanup')).status,403)
 for(const patch of [{key:'../'+key},{key:key.replace('.glb','.obj')},{key:'file.glb'},{path:key},{height:2},
  {blenderPath:'local'},{kind:'Body'},{kind:undefined},{preview:123},{preview:'bad'}]){
  assert.equal((await api('cleanup',{...request,...patch})).status,400)
 }
 assert.equal((await api('cleanup',{...request,preview:randomUUID()})).status,409)
 assert.equal((await api('cleanup/preview',request)).status,400)
 assert.equal((await api('cleanup/preview',{...request,preview:randomUUID()})).status,409)
 assert.equal((await api('cleanup/preview',request,bridge)).status,403)
 for(const patch of [{images:[{uri:'../private.png'}]},{images:[{uri:'data:image/png,bad'}]},{scenes:[{},{}]}]){
  await writeFile(join(files,key),glb(patch))
  assert.equal((await api('cleanup',request)).status,400)
 }
 assert.deepEqual(await readdir(files),[key])
})

test('rigged, animated and morph-target imports bypass Blender and preserve the uploaded bytes',async t=>{
 const {api,upload,files}=await editor(t)
 const originals=[]
 for(const [kind,extra] of [['character',{skins:[{}]}],['part',{animations:[{}]}],['head',{meshes:[{primitives:[{targets:[{}]}]}]}]]){
  const bytes=glb(extra),key=await upload(bytes)
  originals.push(key)
  assert.deepEqual(await api('cleanup',{key,kind}),{status:200,body:{protected:true}})
  assert.deepEqual(await readFile(join(files,key)),bytes)
 }
 assert.deepEqual((await readdir(files)).sort(),originals.sort())
})

test('replaced previews expire and a settings change during acceptance rolls back only the new copy',async t=>{
 const {upload,files}=await editor(t)
 const bytes=glb(),key=await upload(bytes),previews=cleanupPreview()
 t.after(()=>previews.discard())
 const first=await previews.stage(key,{},bytes)
 const second=await previews.stage(key,{},glb({nodes:[{}]}))
 await assert.rejects(previews.read(key,first.preview,()=>{}),{status:409})
 await assert.rejects(previews.read('other',second.preview,()=>{}),{status:409})
 assert.deepEqual(await previews.read(key,second.preview,()=>{}),glb({nodes:[{}]}))
 const save=()=>assert.fail('A stale preview must not be saved')
 await assert.rejects(previews.accept(key,first.preview,files,()=>{},save),{status:409})
 let checks=0
 const changed=()=>{if(++checks===2)throw Error('Settings changed')}
 await assert.rejects(previews.accept(key,second.preview,files,changed,save),/Settings changed/)
 await assert.rejects(previews.accept(key,second.preview,files,()=>{},save),{status:409})
 assert.deepEqual(await readdir(files),[key])
 assert.deepEqual(await readFile(join(files,key)),bytes)
})

if(process.env.FORMA_TEST_BLENDER==='1')test('manual cleanup binds the preview to Scout, its role and recipe, and saves one reviewed copy',async t=>{
 const unreal={...cleanupDefaults.unreal,enabled:false,imports:false,prop:{height:1.75,triangles:7000,ground:true}}
 const {api,upload,files}=await editor(t,{cleanupProfiles:{...cleanupDefaults,unreal}})
 const original=await readFile('examples/Scout.glb'),key=await upload(original)
 const {status,body}=await api('cleanup',{key,kind:'prop'})
 assert.equal(status,200,body.error)
 assert.ok(body.preview)
 assert.deepEqual(await readdir(files),[key])
 const {before,after}=body.cleanup
 assert.ok(after.triangles>0&&after.triangles<before.triangles)
 assert.ok(Math.abs(after.size[1]-1.75)<.0001)
 const accept=(patch={})=>api('cleanup',{key,kind:'prop',preview:body.preview,...patch})
 const view=()=>api('cleanup/preview',{key,kind:'prop',preview:body.preview})
 const preview=await view()
 assert.equal(preview.status,200)
 assert.deepEqual((await view()).body,preview.body)
 assert.deepEqual(await readdir(files),[key])
 const other=await upload(original)
 assert.equal((await accept({key:other})).status,409)
 assert.equal((await accept({kind:'part'})).status,409)
 await writeFile(join(files,key),glb())
 assert.equal((await accept()).status,409)
 await writeFile(join(files,key),original)
 async function changeHeight(height){
  const {preferences,revision}=(await api('settings')).body
  preferences.cleanupProfiles.unreal.prop.height=height
  assert.equal((await api('settings',{preferences,revision})).status,200)
 }
 await changeHeight(1.9)
 assert.equal((await accept()).status,409)
 await changeHeight(1.75)
 const results=await Promise.all([accept(),accept()])
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409])
 assert.equal((await accept()).status,409)
 const saved=results.find(r=>r.status===200).body
 assert.deepEqual(saved.cleanup,body.cleanup)
 const copy=await readFile(join(files,saved.asset.key))
 assert.deepEqual(copy,preview.body)
 assert.equal((await view()).status,409)
 assert.equal(copy.length,saved.asset.size)
 const beforeSlots=checkAsset('glb',original).materials
 const cleaned=checkAsset('glb',copy)
 assert.ok(cleaned.meshes.length)
 assert.deepEqual(saved.materialMap,body.materialMap)
 assert.ok(Object.keys(saved.materialMap).length)
 for(const [index,target] of Object.entries(saved.materialMap)){
  assert.equal(beforeSlots[index].name,cleaned.materials[target].name)
 }
 assert.deepEqual(await readFile(join(files,key)),original)
 assert.deepEqual((await readdir(files)).sort(),[key,other,saved.asset.key].sort())
})
