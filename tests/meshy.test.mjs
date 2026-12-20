import test from 'node:test'
import assert from 'node:assert/strict'
import {meshy} from '../server/meshy.mjs'

const base='https://api.meshy.ai/openapi/v2'
const id='018a210d-8ba4-705c-b111-1f1776f7f578'
const key='fake-key-for-testing'
const image=Buffer.from([255,216,255,224,0,16,74,70])
const input={mime:'image/jpeg',image}
const glb='https://assets.meshy.ai/output/model.glb?Expires=10000&Signature=private'
const reply=(data,status=200)=>async()=>Response.json(data,{status})

test('Meshy verifies a key with a free balance read even at zero credits',async()=>{
 const calls=[]
 assert.equal(await meshy.check(key,async(url,init)=>{
  calls.push([url,init])
  return Response.json({balance:0,monthly_credits:0,permanent_credits:0})
 }),true)
 assert.equal(calls.length,1)
 const [[url,init]]=calls
 assert.equal(url,base+'/balance')
 assert.equal(init.method,'GET')
 assert.equal(init.headers.Authorization,'Bearer '+key)
 assert.equal(init.redirect,'error')
 assert.equal(init.body,undefined)
 await assert.rejects(meshy.check(key,reply({})),/balance/)
})

test('Meshy submits a textured GLB once and follows v2 task updates',async()=>{
 const calls=[]
 const responses=[
  {status:'PENDING',progress:0},
  {status:'IN_PROGRESS',progress:37},
  {status:'SUCCEEDED',output:{model_urls:{glb}}}
 ]
 const fetcher=async(url,init)=>{
  calls.push([url,init])
  return Response.json({id,type:'image-to-3d',...responses.shift()},{status:init.method==='POST'?202:200})
 }
 assert.equal(await meshy.submit(key,input,fetcher),id)
 assert.deepEqual(await meshy.poll(key,id,fetcher),{status:'pending',progress:37})
 assert.deepEqual(await meshy.poll(key,id,fetcher),{status:'done',progress:100,url:glb})
 assert.deepEqual(calls.map(([url,init])=>[url,init.method]),[
  [base+'/image-to-3d','POST'],[base+'/tasks/'+id,'GET'],[base+'/tasks/'+id,'GET']
 ])
 for(const [,init] of calls){
  assert.equal(init.headers.Authorization,'Bearer '+key)
  assert.equal(init.redirect,'error')
 }
 assert.equal(calls[0][1].headers['Content-Type'],'application/json')
 assert.deepEqual(JSON.parse(calls[0][1].body),{
  image_url:'data:image/jpeg;base64,'+image.toString('base64'),
  ai_model:'meshy-7.5',should_texture:true,texture_model:'meshy-7',target_formats:['glb']
 })
})

test('Meshy never echoes credentials or provider diagnostics in failures and never retries a paid request',async()=>{
 for(const [status,pattern] of [[401,/key/],[402,/credits/],[403,/access/],[429,/limit/],[503,/dashboard/]]){
  await assert.rejects(meshy.submit(key,input,reply({message:key+' '+glb},status)),e=>{
   assert.match(e.message,pattern)
   assert.doesNotMatch(e.message,/fake-key|Signature/)
   return true
  })
 }
 let requests=0
 await assert.rejects(meshy.submit(key,input,async()=>{requests++;throw Error(key)}),/dashboard/)
 assert.equal(requests,1)
 await assert.rejects(meshy.submit(key,input,reply({id:'../other'})),/dashboard/)
 await assert.rejects(meshy.check(key,async()=>new Response(key)),/connection/)
 for(const status of ['CANCELED','FAILED']){
  const result=await meshy.poll(key,id,reply({status,task_error:{message:key+' '+glb}}))
  assert.equal(result.status,'error')
  assert.doesNotMatch(result.error,/fake-key|Signature/)
 }
})

test('Meshy limits task paths, image types and signed downloads to expected origins',async()=>{
 let calls=0
 const unexpected=async()=>{calls++}
 await assert.rejects(meshy.submit(key,{image,mime:'text/plain'},unexpected),/PNG/)
 await assert.rejects(meshy.poll(key,'../balance',unexpected),/task ID/)
 await assert.rejects(meshy.check('line\nbreak',unexpected),/key/)
 assert.equal(calls,0)
 assert.equal(meshy.acceptsHost('assets.meshy.ai'),true)
 assert.equal(meshy.acceptsHost('assets.meshy.ai.example.org'),false)
 for(const url of [null,'private','http://assets.meshy.ai/a','https://assets.meshy.ai:4000/a',
  'https://example.org/a','https://assets.meshy.ai@example.org/', 'https://user@assets.meshy.ai/']){
  const result=await meshy.poll(key,id,reply({status:'SUCCEEDED',output:{model_urls:{glb:url}}}))
  assert.equal(result.status,'error')
  assert.ok(!('url' in result))
 }
 await assert.rejects(meshy.poll(key,id,reply({id:'wrong',status:'PENDING'})),/unexpected task/)
})
