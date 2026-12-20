import test,{before} from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {registerHooks} from 'node:module'
import {mkdir,mkdtemp,readFile,readdir,realpath,rm,writeFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join,dirname} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'
import {defaultLighting,renderSettings} from '../src/renderSettings.js'
export * from '../server/studio.mjs'

// Mock only library discovery and the Blender process. Exercise the real
// build queue, settings, filesystem and HTTP endpoints in a temporary folder.
let createApp,template,worker
export const studioLibrary=()=>({assets:{template},hairRoots:new Map(),env:{}})
export const blenderExecutable=()=>'test-blender'
export function spawn(exe,args){
 assert.equal(exe,'test-blender')
 const child=Object.assign(new EventEmitter(),{stdout:new EventEmitter(),stderr:new EventEmitter()})
 const file=args.at(-1)
 readFile(file,'utf8').then(text=>worker(JSON.parse(text),file))
  .then(()=>child.emit('close',0),e=>child.emit('error',e))
 return child
}
before(async()=>{
 const server=new URL('../server/',import.meta.url).href
 const hook=registerHooks({resolve(name,ctx,next){
  if(ctx.parentURL===server+'app.mjs'&&name==='node:child_process'||
    ctx.parentURL?.startsWith(server)&&name==='./studio.mjs')return {url:import.meta.url,shortCircuit:true}
  return next(name,ctx)
 }})
 try{({createApp}=await import('../server/app.mjs'))}finally{hook.deregister()}
})

// Minimal metadata fixture for the worker-output checks.
function glb(extra={}){
 const json=JSON.stringify({asset:{version:'2.0'},meshes:[{}],...extra})
 const data=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
 const header=Buffer.alloc(20)
 const words=[0x46546c67,2,20+data.length,data.length,0x4e4f534a]
 words.forEach((v,i)=>header.writeUInt32LE(v,i*4))
 return Buffer.concat([header,data])
}
const animated=glb({skins:[{joints:[0]}],animations:[{channels:[{}],samplers:[{}]}]})
async function fixture(t,installed=true){
 template=installed
 // The Windows sandbox temp path may contain Blender frame placeholders.
 const temp=fileURLToPath(new URL('../.temp/',import.meta.url))
 await mkdir(temp,{recursive:true})
 const folder=await realpath(await mkdtemp(join(temp,'forma-rig-')))
 const data=join(folder,'data'),exports=join(folder,'exports')
 await mkdir(data);await mkdir(exports)
 await writeFile(join(data,'settings.json'),JSON.stringify({revision:'test',preferences:{exportPath:exports}}))
 const app=createApp(data)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>app.close(resolve));await rm(folder,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+app.address().port
 const headers={origin,...app.access.editorHeaders()},mcp={origin,...app.access.bridgeHeaders()}
 const request=(path,body,bridge=false)=>fetch(origin+'/api/'+path,{headers:bridge?mcp:headers,
  method:body?'POST':'GET',body:Buffer.isBuffer(body)?body:JSON.stringify(body)})
 const upload=async(type,bytes)=>{
  const response=await request('assets/'+type,bytes)
  const result=await response.json()
  assert.equal(response.status,201,result.error)
  return {key:result.key,position:[0,0,0],rotation:[0,0,0],scale:1,name:'Body'}
 }
 const part=await upload('glb',glb())
 const input={name:'Walker',source:'import',parts:[part],hair:0,move:2,shirt:null,brandonWalk:true}
 async function build(changes={}){
  const result=await request('build',{...input,...changes})
  assert.equal(result.status,202)
  const {id}=await result.json()
  for(let i=0;i<100;i++){
   const job=await (await request('build/'+id)).json()
   if(['done','error'].includes(job.status))return job
   await delay(10)
  }
  assert.fail('Timed out waiting for the worker')
 }
 return {request,upload,build,input,part,data,exports}
}

test('walk output is private staging and only the verified GLB is returned alongside the Blender file',async t=>{
 const {request,build,input,data,exports}=await fixture(t)
 worker=async(job,file)=>{
  assert.equal(job.walkOutput,join(dirname(file),'walk.glb'))
  assert.equal(dirname(job.output),exports)
  await writeFile(job.output,'BLENDER')
  await writeFile(job.walkOutput,animated)
 }
 const job=await build()
 assert.equal(job.status,'done',job.error)
 assert.match(job.path,/\.blend$/)
 assert.equal(job.walkOutput,undefined)
 assert.match(job.walkAsset.key,/^[a-f0-9-]{36}\.glb$/)
 assert.notEqual(job.walkAsset.key,input.parts[0].key)
 assert.equal(job.walkAsset.size,animated.length)
 const bytes=await (await request('assets/'+job.walkAsset.key)).arrayBuffer()
 assert.deepEqual(Buffer.from(bytes),animated)
 assert.equal((await request('build/'+job.id,undefined,true)).status,403)
 assert.deepEqual(await readdir(join(data,'jobs',job.id)),['job.json'])
 worker=async job=>{
  assert.ok(!('walkOutput' in job))
  await writeFile(job.output,'BLENDER')
 }
 for(const brandonWalk of [undefined,false]){
  const normal=await build({brandonWalk})
  assert.equal(normal.status,'done',normal.error)
  assert.equal(normal.walkAsset,undefined)
 }
})

test('walk build rejects MCP, paths, other sources, extra meshes and render requests',async t=>{
 const {request,upload,input,part,data}=await fixture(t)
 const obj=await upload('obj',Buffer.from('v 1 0 0\nf 1 2 3\n'))
 const render=renderSettings({width:3,height:4,position:[0,0,1],target:[0,0,0],quaternion:[0,0,0,1],fov:30},defaultLighting,'preview')
 assert.equal((await request('build',input,true)).status,403)
 for(const changes of [{source:'brandon'},{parts:[obj]},{parts:[part,part]},{render},{walkOutput:'../outside.glb'},{brandonWalk:'true'}])
  assert.equal((await request('build',{...input,...changes})).status,400)
 assert.ok(!(await readdir(data)).includes('jobs'))
})

test('a walk requires the installed template',async t=>{
 const {request,input}=await fixture(t,false)
 assert.equal((await request('build',input)).status,503)
})

test('a failed worker, non-GLB or static model cannot publish an asset',async t=>{
 const {build,data,part}=await fixture(t)
 for(const output of [null,Buffer.from('bad'),glb(),glb({images:[{uri:'external.png'}]}),animated]){
  worker=async job=>{
   await writeFile(job.output,'BLENDER')
   if(output)await writeFile(job.walkOutput,output)
   if(output===animated)throw Error('worker failed after export')
  }
  const job=await build()
  assert.equal(job.status,'error')
  assert.equal(job.walkAsset,undefined)
  assert.deepEqual(await readdir(join(data,'assets')),[part.key])
 }
})
