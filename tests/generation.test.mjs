import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {createKeyStore} from '../server/provider-keys.mjs'
import {attachGenerated,newAssembly} from '../src/generatedModel.js'
import {exportParts} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'

// A 32 × 32 PNG and a self-contained triangle, independent of the studio packs.
const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAEklEQVR4nGNgGAWjYBSMAuwAAAQgAAGGsz1EAAAAAElFTkSuQmCC'
// Three more 32 px grayscale swatches make reordered or skipped views detectable.
const left='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAFklEQVR4nGMIJQAYRhWMKhhVMFIVAABtM1QQKinkjAAAAABJRU5ErkJggg=='
const back='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAFklEQVR4nGNYRQAwjCoYVTCqYKQqAADWRqgfEyUOBgAAAABJRU5ErkJggg=='
const right='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAFklEQVR4nGP4TwAwjCoYVTCqYKQqAAA/aPwuq5iY/wAAAABJRU5ErkJggg=='
function triangle(){
 const vertices=Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0]).buffer)
 const doc=JSON.stringify({asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{mesh:0}],
  meshes:[{primitives:[{attributes:{POSITION:0}}]}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]}],
  bufferViews:[{buffer:0,byteLength:36}],buffers:[{byteLength:36,uri:'data:application/octet-stream;base64,'+vertices.toString('base64')}]})
 const data=Buffer.from(doc.padEnd(Math.ceil(doc.length/4)*4))
 const header=Buffer.alloc(20)
 const words=[0x46546c67,2,20+data.length,data.length,0x4e4f534a]
 words.forEach((n,i)=>header.writeUInt32LE(n,i*4))
 return Buffer.concat([header,data])
}
const privateData=/test-secret-|private-signature|data:image|file_mock/
const input=provider=>({id:randomUUID(),projectId:'studio',provider,stage:provider==='meshy'?1:3,image,confirmed:true})
const modelUrl='https://assets.meshy.ai/output/model.glb?private-signature'
const done=glb=>Response.json({id:'task',status:'SUCCEEDED',output:{model_urls:{glb}}})

async function fixture(t){
 const base=await mkdtemp(join(tmpdir(),'forma-generation-'))
 const replies=[],calls=[],localFetch=globalThis.fetch
 t.mock.method(globalThis,'fetch',()=>{throw Error('Unexpected network access')})
 async function fetcher(url,options){
  calls.push({url,...options})
  const next=replies.shift()
  if(!next||next instanceof Error)throw next||Error('Unexpected provider call')
  return next
 }
 let app,origin,scope
 async function close(){
  if(app?.listening)await new Promise(resolve=>app.close(resolve))
 }
 t.after(async()=>{await close();await rm(base,{recursive:true,force:true})})
 const request=(path,data,headers={})=>localFetch(origin+'/api/'+path,{
  method:data?'POST':'GET',headers:{origin,'Content-Type':'application/json',...app.access.editorHeaders(),
   ...(scope?{'X-Forma-Scope':scope}:{}),...headers},
  body:typeof data==='string'?data:JSON.stringify(data)
 })
 async function restart(){
  await close()
  app=createApp(base,{fetcher,keys:createKeyStore(base,{})})
  await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
  origin='http://127.0.0.1:'+app.address().port
  scope=(await (await request('health')).json()).scope
  assert.ok(scope)
 }
 await restart()
 async function localOnly(value){
  const {revision,preferences}=await (await request('settings')).json()
  const response=await request('settings',{revision,preferences:{...preferences,localOnly:value}})
  assert.ok(response.ok,await response.text())
 }
 async function post(action,data={},expected=200,headers){
  const res=await request('generation/'+action,data,headers)
  const text=await res.text()
  assert.doesNotMatch(text,privateData)
  if(expected==='error')assert.ok(!res.ok,text)
  else assert.equal(res.status,expected,text)
  return JSON.parse(text)
 }
 const save=provider=>post('save',{provider,key:'test-secret-'+provider})
 return {base,calls,replies,restart,request,post,save,localOnly,bridgeHeaders:()=>app.access.bridgeHeaders()}
}

test('generation requires editor access, online mode, a key, valid input and explicit confirmation',async t=>{
 const {request,post,save,calls,localOnly,bridgeHeaders}=await fixture(t)
 const job=input('meshy')
 for(const action of ['providers','save','check','remove','start','poll','recent']){
  assert.ok(!(await request('generation/'+action)).ok)
  await post(action,job,403,bridgeHeaders())
 }
 await post('providers',{},403,{origin:'https://outside.example'})
 await post('providers',{},403,{'X-Forma-Scope':''})
 await post('providers',{},409,{'X-Forma-Scope':'stale'})
 await post('save','{"key":test-secret-invalid}',400)
 assert.equal((await post('providers')).localOnly,true)
 assert.equal((await save('meshy')).keys.meshy,'session')
 await post('check',job,403)
 await post('start',job,403)
 await localOnly(false)
 for(const change of [{provider:'tripo'},{provider:'constructor'},{confirmed:'true'},{image:'https://outside.example'},{stage:0},{id:'../bad'}])
  await post('start',{...job,...change},400)
 assert.equal((await post('remove',job)).keys.meshy,null)
 await post('check',job,400)
 assert.equal(calls.length,0)
})

for(const [provider,target,stage] of [['meshy','head',1],['tripo','body',3],['meshy','object',4],['tripo','object',4]])
test(provider+' '+target+' generation runs once across duplicate requests and a restart',async t=>{
 const {base,request,post,calls,replies,restart,save,localOnly}=await fixture(t)
 const job={...input(provider),stage},{projectId,id}=job
 const ref={id,projectId,stage}
 const bytes=triangle()
 const tripo=data=>Response.json({code:0,data})
 if(provider==='meshy')replies.push(Response.json({balance:0}),Response.json({id:'task'},{status:202}),done(modelUrl))
 else replies.push(tripo({balance:0}),tripo({file_token:'file_mock'}),tripo({task_id:'task'}),
  tripo({task_id:'task',status:'success',output:{model_url:'https://cdn.tripo3d.ai/model.glb?private-signature'}}))
 replies.push(new Response(bytes))
 await save(provider)
 await post('start',job,403)
 await localOnly(false)
 await post('start',{...job,confirmed:false},400)
 assert.equal(calls.length,0)
 assert.deepEqual(await post('check',{provider}),{ok:true})
 const [a,b]=await Promise.all([post('start',job),post('start',job)])
 assert.equal(a.status,'pending')
 assert.equal(a.imageCount,1)
 assert.deepEqual(b,a)
 assert.deepEqual(await post('start',job),a)
 await post('start',{...job,projectId:'other'},404)
 await restart()
 assert.equal((await post('providers')).keys[provider],null)
 assert.deepEqual((await post('recent',ref)).jobs,[a])
 await writeFile(join(base,'generation',randomUUID()+'.json'),'{')
 assert.deepEqual(await post('recent',ref),{jobs:[a],unreadable:true})
 assert.deepEqual((await post('recent',{...ref,projectId:'other'})).jobs,[])
 await post('poll',{...ref,projectId:'other'},404)
 for(const other of [1,3,4].filter(value=>value!==stage)){
  assert.deepEqual((await post('recent',{...ref,stage:other})).jobs,[])
  await post('poll',{...ref,stage:other},404)
 }
 await post('poll',ref,400)
 await save(provider)
 await localOnly(true)
 await post('poll',ref,403)
 await localOnly(false)
 const [result,duplicate]=await Promise.all([post('poll',ref),post('poll',ref)])
 assert.equal(result.status,'done')
 assert.equal(result.asset.size,bytes.length)
 assert.deepEqual(duplicate,result)
 assert.deepEqual(await post('poll',ref),result)
 if(target==='object'){
  const previous={key:randomUUID()+'.obj',type:'obj',kind:'Prop',enabled:true,stage,position:[1,2,3]}
  const project={...objectProject('Desk'),id:projectId,files:[previous]}
  const next={...project,...attachGenerated(project,result)}
  assert.equal(next.stage,4)
  assert.equal(next.active,result.asset.key)
  assert.equal(next.files[1].kind,'Prop')
  assert.equal(next.files[1].generatedBy,provider)
  assert.match(next.files[1].name,/ object .+\.glb$/)
  assert.deepEqual(exportParts(next).map(f=>f.key),[previous.key,result.asset.key])
  assert.deepEqual(attachGenerated(next,result).files,next.files)
  const standalone=newAssembly([],result)
  assert.equal(standalone.mode,'object')
  assert.deepEqual(standalone.files,[next.files[1]])
 }
 assert.deepEqual(Buffer.from(await (await request('assets/'+result.asset.key)).arrayBuffer()),bytes)
 assert.doesNotMatch(await readFile(join(base,'generation',id+'.json'),'utf8'),privateData)
 assert.doesNotMatch(await readFile(join(base,'settings.json'),'utf8'),privateData)
 assert.equal(calls.length,provider==='meshy'?4:5)
 for(const call of calls)assert.equal(call.redirect,'error')
 for(const call of calls.slice(0,-1))assert.equal(call.headers.Authorization,'Bearer test-secret-'+provider)
 assert.equal(new Headers(calls.at(-1).headers).has('authorization'),false)
})

test('failed submissions are never repeated, and an untrusted GLB host is never contacted',async t=>{
 const {post,save,localOnly,calls,replies}=await fixture(t)
 await localOnly(false)
 await save('meshy')
 replies.push(Response.json({message:'test-secret-meshy'},{status:401}),Error('test-secret-meshy'),
  Response.json({id:'task'},{status:202}),done('https://assets.meshy.ai.example.org/model.glb?private-signature'))
 await post('check',{provider:'meshy'},'error')
 const failed=input('meshy')
 const lost=await post('start',failed)
 assert.equal(lost.status,'error')
 assert.deepEqual(await post('start',failed),lost)
 const job=await post('start',input('meshy'))
 assert.equal((await post('poll',job)).status,'error')
 assert.equal(calls.length,4)
})

test('bad or unavailable downloads can be resumed without resubmitting the image',async t=>{
 const {post,save,localOnly,calls,replies}=await fixture(t)
 await localOnly(false)
 await save('meshy')
 replies.push(Response.json({id:'task'},{status:202}))
 const job=await post('start',input('meshy'))
 for(const failure of [Error(modelUrl),Response.redirect('https://outside.example'),new Response('invalid GLB')]){
  replies.push(done(modelUrl),failure)
  await post('poll',job,'error')
 }
 replies.push(done(modelUrl),new Response(triangle()))
 assert.equal((await post('poll',job)).status,'done')
 assert.equal(calls.filter(c=>c.method==='POST').length,1)
 assert.equal(calls.filter(c=>c.url===modelUrl).length,4)
})

test('multi-view validates the full set before uploading any pixels',async t=>{
 const {post,save,calls,localOnly}=await fixture(t)
 assert.equal((await post('providers')).multiView,true)
 const job={...input('tripo'),image:undefined,images:[image,null,back,null]}
 await save('tripo')
 await post('start',job,403)
 await localOnly(false)
 await post('start',{...job,confirmed:false},400)
 await post('start',{...job,image},400)
 for(const images of [null,{},[],[image,left],[image,left,back,right,image],[null,left,back,right],
  [image,null,null,null],[image,null,image,null],[image,left,null,'https://example.org/side.png'],
  [image,left,back,right+'!'],[image,left,null,false],[image,left,null,'']])
  await post('start',{...job,images},400)
 assert.equal(calls.length,0)
 assert.deepEqual((await post('recent',job)).jobs,[])
})

for(const provider of ['meshy','tripo'])
test(provider+' multi-view creates a single textured model and resumes after restart without storing photos',async t=>{
 const {post,save,calls,replies,restart,base,localOnly}=await fixture(t)
 const images=provider==='meshy'?[image,left,back,right]:[image,null,back,right]
 const job={...input(provider),stage:4,image:undefined,images}
 const ref={id:job.id,projectId:job.projectId,stage:job.stage}
 const count=images.filter(Boolean).length
 const tripo=data=>Response.json({code:0,data})
 if(provider==='meshy')replies.push(
  Response.json({id:'task',type:'multi-image-to-3d',status:'PENDING'},{status:202}),
  Response.json({id:'task',type:'image-to-3d',status:'SUCCEEDED',output:{model_urls:{glb:modelUrl}}}),
  Response.json({id:'task',type:'multi-image-to-3d',status:'IN_PROGRESS',progress:34}),
  Response.json({id:'task',type:'multi-image-to-3d',status:'SUCCEEDED',output:{model_urls:{glb:modelUrl}}}))
 else replies.push(tripo({file_token:'file_mock_front'}),tripo({file_token:'file_mock_back'}),tripo({file_token:'file_mock_right'}),
  tripo({task_id:'task'}),tripo({task_id:'task',type:'image_to_model',status:'success'}),
  tripo({task_id:'task',type:'multiview_to_model',status:'running',progress:34}),
  tripo({task_id:'task',type:'multiview_to_model',status:'success',output:{model_url:'https://cdn.tripo3d.ai/object.glb?private-signature'}}))
 replies.push(new Response(triangle()))
 await localOnly(false)
 await save(provider)
 const [a,b]=await Promise.all([post('start',job),post('start',job)])
 assert.deepEqual(a,b)
 assert.equal(a.status,'pending')
 assert.equal(a.imageCount,count)
 if(provider==='meshy'){
  assert.equal(calls.length,1)
  assert.equal(calls[0].url,'https://api.meshy.ai/openapi/v2/multi-image-to-3d')
  assert.deepEqual(JSON.parse(calls[0].body),{image_urls:images,
   ai_model:'meshy-7.5',should_texture:true,texture_model:'meshy-7',target_formats:['glb']})
 }else{
  assert.equal(calls.length,count+1)
  for(const [index,view] of images.filter(Boolean).entries()){
   assert.equal(calls[index].url,'https://openapi.tripo3d.ai/v3/files')
   const file=calls[index].body.get('file')
   assert.equal(file.name,'reference.png')
   assert.deepEqual(Buffer.from(await file.arrayBuffer()),Buffer.from(view.split(',')[1],'base64'))
  }
  assert.equal(calls.at(-1).url,'https://openapi.tripo3d.ai/v3/generation/multiview-to-model')
  assert.deepEqual(JSON.parse(calls.at(-1).body),{inputs:[{front:'file_mock_front'},{back:'file_mock_back'},{right:'file_mock_right'}],
   model:'v3.1-20260211',texture:true,pbr:true})
 }
 const submissions=calls.length
 const record=join(base,'generation',job.id+'.json')
 assert.doesNotMatch(await readFile(record,'utf8'),privateData)
 await restart()
 await save(provider)
 assert.deepEqual((await post('recent',ref)).jobs,[a])
 assert.deepEqual(await post('start',job),a)
 assert.equal(calls.length,submissions)
 await post('poll',ref,'error')
 assert.equal((await post('poll',ref)).progress,34)
 const result=await post('poll',ref)
 assert.equal(result.imageCount,count)
 assert.equal(result.status,'done')
 assert.equal(result.asset.size,triangle().length)
 assert.equal(calls.length,submissions+4)
 assert.doesNotMatch(await readFile(record,'utf8'),privateData)
})

test('partial uploads and uncertain Tripo multi-view submissions never trigger another request on retry',async t=>{
 const {post,save,calls,replies,localOnly}=await fixture(t)
 await save('tripo')
 await localOnly(false)
 const upload=()=>Response.json({code:0,data:{file_token:'file_mock'}})
 for(const partial of [true,false]){
  const start=calls.length
  const job={...input('tripo'),image:undefined,images:[image,left,null,null]}
  replies.push(upload())
  if(!partial)replies.push(upload())
  replies.push(Error('test-secret-tripo'))
  const failed=await post('start',job)
  assert.equal(failed.status,'error')
  if(!partial)assert.match(failed.error,/second charge/)
  assert.deepEqual(await post('start',job),failed)
  assert.deepEqual(await post('poll',job),failed)
  assert.equal(calls.length-start,partial?2:3)
  assert.equal(calls.at(-1).url.endsWith('/files'),partial)
 }
})
