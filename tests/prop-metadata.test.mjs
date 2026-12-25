import assert from 'node:assert/strict'
import {test} from 'node:test'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {propClips,scanPropClips} from '../src/propClips.js'
import {assetURL,bindWorkspace} from '../src/workspaceSession.js'

const files=Array.from({length:20},(_,i)=>({key:crypto.randomUUID()+'.glb',name:'Prop '+i}))

test('20 GLBs use 20 scoped JSON responses without fetching the binary chunks',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-clips-'))
 const app=createApp(dir)
 t.after(async()=>{
  bindWorkspace({})
  await new Promise(resolve=>app.close(resolve))
  await rm(dir,{recursive:true,force:true})
 })
 const glb=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const json=glb.subarray(20,20+glb.readUInt32LE(12))
 assert.ok(json.length<glb.length/2)
 await mkdir(join(dir,'assets'),{recursive:true})
 await Promise.all(files.map(f=>writeFile(join(dir,'assets',f.key),glb)))
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+app.address().port,headers=app.access.editorHeaders()
 const get=globalThis.fetch
 const health=await (await get(origin+'/api/health',{headers})).json()
 assert.equal(health.glbMetadata,true)
 bindWorkspace(health)
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
  const response=await get(origin+url,{...opts,headers})
  requests.push([response.status,response.headers.get('content-type'),+response.headers.get('content-length')])
  return response
 })
 const result=await scanPropClips(files,new AbortController().signal)
 assert.deepEqual(result.failed,[])
 assert.deepEqual(requests,files.map(()=>[200,'application/json',json.length]))
 const first=origin+assetURL(files[0].key),meta=first+'&part=json'
 assert.deepEqual(Buffer.from(await (await get(meta,{headers})).arrayBuffer()),json)
 assert.deepEqual(result.supported,files.flatMap(f=>propClips(JSON.parse(json)).filter(c=>c.supported).map(c=>f.name+' · '+c.name)))
 assert.equal((await get(meta)).status,401)
 assert.equal((await get(meta.replace(/scope=[^&]+/,'scope=other'),{headers})).status,409)
 const range=await get(first,{headers:{...headers,Range:'bytes=0-19'}})
 assert.equal(range.status,206)
 assert.deepEqual(Buffer.from(await range.arrayBuffer()),glb.subarray(0,20))
 await writeFile(join(dir,'assets',files[0].key),glb.subarray(0,22))
 assert.equal((await get(meta,{headers})).status,400)
})

test('clip discovery bounds concurrency, preserves ordering and stops on cancellation or workspace switch',async t=>{
 bindWorkspace({scope:'initial',glbMetadata:true})
 t.after(()=>bindWorkspace({}))
 let running=0,peak=0,count=0
 const gate=Promise.withResolvers()
 t.mock.method(globalThis,'fetch',async url=>{
  const i=files.findIndex(f=>url.includes(f.key))
  count++
  peak=Math.max(peak,++running)
  await Promise.resolve()
  if(i===0)await gate.promise
  if(i===8)gate.resolve()
  running--
  if(i===7)return new Response('',{status:404})
  return Response.json({scenes:[{nodes:[0]}],nodes:[{mesh:0}],meshes:[{primitives:[{}]}],
   accessors:[{type:'SCALAR',count:2},{type:'VEC3',count:2}],
   animations:[{name:'Slide',samplers:[{input:0,output:1}],channels:[{target:{node:0,path:i===9?'weights':'translation'},sampler:0}]}]})
 })
 const report=await scanPropClips(files,new AbortController().signal)
 assert.equal(peak,4)
 assert.deepEqual(report.failed,['Prop 7'])
 assert.deepEqual(report.skipped,['Prop 9 · Slide'])
 assert.deepEqual(report.supported,files.filter((_,i)=>i!==7&&i!==9).map(f=>f.name+' · Slide'))
 for(const abort of [true,false]){
  const controller=new AbortController()
  count=0
  const request=scanPropClips(files,controller.signal)
  if(abort)controller.abort()
  else bindWorkspace({scope:'different',glbMetadata:true})
  await assert.rejects(request,{name:'AbortError'})
  assert.equal(count,4)
 }
})
