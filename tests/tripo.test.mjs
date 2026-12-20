import test from 'node:test'
import assert from 'node:assert/strict'
import {tripo} from '../server/tripo.mjs'

const base='https://openapi.tripo3d.ai/v3'
const key='fixture-key',id=crypto.randomUUID()
const image=Buffer.from('89504e470d0a1a0a','hex')
const success=data=>Response.json({code:0,data})
const poll=task=>tripo.poll(key,id,async()=>success({task_id:id,...task}))

test('Tripo checks credentials with a balance query only and accepts a zero balance',async()=>{
 const calls=[]
 assert.equal(await tripo.check(key,async(url,options)=>{
  calls.push({url,...options})
  return success({balance:0})
 }),true)
 assert.deepEqual(calls,[{url:base+'/account/balance',method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',body:undefined}])
 await assert.rejects(tripo.check(key,async()=>success({})),/balance/)
})

test('Tripo uploads only the selected image and submits its file token for textured GLB generation',async()=>{
 for(const [mime,name] of [['image/png','reference.png'],['image/jpeg','reference.jpg']]){
  const calls=[]
  const taskId=await tripo.submit(key,{image,mime},async(url,opts)=>{
   calls.push({url,...opts})
   return success(calls.length===1?{file_token:'file_abc'}:{task_id:id})
  })
  assert.equal(taskId,id)
  assert.deepEqual(calls.map(c=>c.url),[base+'/files',base+'/generation/image-to-model'])
  assert.ok(calls.every(c=>c.method==='POST'&&c.headers.Authorization==='Bearer '+key&&c.redirect==='error'))
  const [upload,submit]=calls
  assert.equal(upload.headers['Content-Type'],undefined)
  assert.deepEqual([...upload.body.keys()],['file'])
  const file=upload.body.get('file')
  assert.equal(file.name,name)
  assert.equal(file.type,mime)
  assert.deepEqual(Buffer.from(await file.arrayBuffer()),image)
  assert.equal(submit.headers['Content-Type'],'application/json')
  assert.deepEqual(JSON.parse(submit.body),{input:'file_abc',model:'v3.1-20260211',texture:true,pbr:true})
 }
})

test('Tripo rejects unsupported inputs, never retries paid submissions and redacts provider errors',async()=>{
 let calls=0
 const fetcher=async()=>{calls++;return success({file_token:'https://example.org/photo.png'})}
 await assert.rejects(tripo.submit(key,{image,mime:'image/webp'},fetcher),/PNG or JPEG/)
 await assert.rejects(tripo.submit(key,{image:Buffer.alloc(0),mime:'image/png'},fetcher),/PNG or JPEG/)
 await assert.rejects(tripo.check('bad\nheader',fetcher),/API key/)
 await assert.rejects(tripo.poll(key,'../account/balance',fetcher),/task ID/)
 assert.equal(calls,0)
 await assert.rejects(tripo.submit(key,{image,mime:'image/png'},fetcher),/image upload/)
 assert.equal(calls,1)
 calls=0
 await assert.rejects(tripo.submit(key,{image,mime:'image/png'},async()=>{
  if(++calls===1)return success({file_token:'file_abc'})
  throw Error(key)
 }),e=>e.status===502&&/second charge/.test(e.message)&&!e.message.includes(key))
 assert.equal(calls,2)
 for(const [status,code] of [[401,1002],[403,2010],[429,1007],[400,2008],[500,1000]]){
  await assert.rejects(tripo.check(key,async()=>Response.json({code,message:key},{status})),
   e=>e.status===(status===500?502:status)&&!e.message.includes(key))
 }
})

test('Tripo polling accepts only the current task and exact trusted download hosts',async()=>{
 const calls=[]
 const running=await tripo.poll(key,id,async(url,opts)=>{
  calls.push({url,...opts})
  return success({task_id:id,status:'running',progress:42})
 })
 assert.deepEqual(calls,[{url:base+'/tasks/'+id,method:'GET',headers:{Authorization:'Bearer '+key},redirect:'error',body:undefined}])
 assert.deepEqual(running,{status:'pending',progress:42})
 await assert.rejects(poll({task_id:'other',status:'success'}),/confirm this task/)
 for(const host of ['cdn.tripo3d.ai','tripo-data.rg1.data.tripo3d.com']){
  const url='https://'+host+'/out/model.glb?Signature=fixture'
  assert.equal(tripo.acceptsHost(host),true)
  assert.deepEqual(await poll({status:'success',output:{model_url:url}}),{status:'done',progress:100,url})
 }
 for(const url of ['http://cdn.tripo3d.ai/x','https://cdn.tripo3d.ai.evil.example/x','https://127.0.0.1',
  'https://user@cdn.tripo3d.ai/x','https://cdn.tripo3d.ai:9090/x',null]){
  assert.equal((await poll({status:'success',output:{model_url:url}})).status,'error')
 }
 for(const status of ['queued','unknown'])assert.equal((await poll({status})).status,'pending')
 for(const status of ['failed','banned','expired','cancelled']){
  const result=await poll({status,error_message:key})
  assert.equal(result.status,'error')
  assert.ok(!result.error.includes(key))
 }
 assert.match((await poll({status:'success',files_expired:true})).error,/expired/)
})
