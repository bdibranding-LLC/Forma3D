import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createApp} from '../server/app.mjs'
import {objectProject} from '../src/objectModel.js'
import {portableAssetType,portableBlob,portableContent,portableFileLimit,previewPortable} from '../src/portableProject.js'

function project(){
 const p=objectProject('Mesa')
 p.files=['obj','jpg','obj'].map((type,i)=>({key:randomUUID()+'.'+type,type,kind:i===1?'Reference':'Prop',
  stage:4,enabled:i!==2,name:'File '+i+'.'+type,scale:1,rotation:[0,0,0],position:[0,0,0]}))
 return p
}

async function fixture(t){
 const data=await mkdtemp(join(tmpdir(),'forma-export-stream-'))
 const folder=join(data,'assets')
 await mkdir(folder)
 const server=createApp(data)
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(async()=>{
  await new Promise(r=>server.close(r))
  await rm(data,{recursive:true,force:true})
 })
 const origin='http://127.0.0.1:'+server.address().port
 const headers={origin,...server.access.editorHeaders()}
 const {scope}=await (await fetch(origin+'/api/health',{headers})).json()
 const send=(key,limit=portableFileLimit,extra={},signal)=>fetch(origin+'/api/portable/asset',{method:'POST',
  headers:{...headers,'x-forma-scope':scope,...extra},body:JSON.stringify({key,limit}),signal})
 return {folder,send}
}

test('streamed portable export is byte-identical to the original v1 package and omits unselected files',async t=>{
 const {folder,send}=await fixture(t)
 const p=project()
 const assets=[Buffer.from('v 0 0 0\nf 1 1 1\n'.repeat(12_000)),Buffer.from('ffd8010203040506','hex'),Buffer.from('v 1 1 1\nf 1 1 1\n')]
 for(const [i,file] of p.files.entries())await writeFile(join(folder,file.key),assets[i])
 for(const all of [false,true]){
  const content=portableContent(p,{hidden:all,references:all})
  const requests=[]
  const archive=await portableBlob(content,async(file,limit)=>{
   requests.push(file.key)
   const response=await send(file.key,limit)
   assert.equal(response.status,200)
   assert.equal(response.headers.get('Cache-Control'),'no-store')
   assert.equal(response.headers.get('Content-Type'),portableAssetType)
   response.arrayBuffer=()=>assert.fail('Asset loaded as a contiguous array')
   response.blob=()=>assert.fail('Entire response buffered before hashing')
   return response
  })
  const parts=all?assets:assets.slice(0,1)
  assert.deepEqual(requests,p.files.slice(0,parts.length).map(f=>f.key))
  const entries=parts.map((b,i)=>({key:p.files[i].key,bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}))
  const metadata=Buffer.from(JSON.stringify({schema:'forma3d/project/1',project:content.project,assets:entries}))
  const header=Buffer.alloc(12)
  header.write('FORMA3D\n')
  header.writeUInt32LE(metadata.length,8)
  assert.deepEqual(Buffer.from(await archive.arrayBuffer()),Buffer.concat([header,metadata,...parts]))
  assert.equal((await previewPortable(archive)).entries.length,parts.length)
 }
})

test('streaming keeps the 32-byte digest out of the payload across every possible final split',async()=>{
 const content=portableContent(project())
 const model=Buffer.from('v 1 1 1\nf 1 1 1\n')
 const wire=Buffer.concat([model,createHash('sha256').update(model).digest()])
 const expected=Buffer.from(await (await portableBlob(content,()=>model)).arrayBuffer())
 for(let i=1;i<=wire.length;i++){
  const body=new ReadableStream({start(c){
   c.enqueue(wire.subarray(0,i))
   c.enqueue(wire.subarray(i))
   c.close()
  }})
  const blob=await portableBlob(content,()=>new Response(body,{headers:{
   'Content-Type':portableAssetType,'Content-Length':wire.length}}))
  assert.deepEqual(Buffer.from(await blob.arrayBuffer()),expected)
 }
})

test('portable asset reads require the current editor, valid keys and a bounded remaining size',async t=>{
 const {folder,send}=await fixture(t)
 const key=project().files[0].key
 await writeFile(join(folder,key),'v 1 1 1\nf 1 1 1\n')
 assert.equal((await send(key,100,{authorization:''})).status,401)
 assert.equal((await send(key,100,{'x-forma-scope':''})).status,403)
 assert.equal((await send(key,100,{'x-forma-scope':'switched'})).status,409)
 assert.equal((await send(key,100,{origin:'http://localhost'})).status,403)
 assert.equal((await send('../workspace.json')).status,400)
 assert.equal((await send(key,7)).status,413)
 assert.equal((await send(key,portableFileLimit+1)).status,400)
 assert.equal((await send(randomUUID()+'.obj')).status,404)
 const dir=randomUUID()+'.obj'
 await mkdir(join(folder,dir))
 assert.equal((await send(dir)).status,400)
})

test('truncated, wrong-type, interrupted or oversized portable responses cannot become downloads',async()=>{
 const content=portableContent(project())
 const response=(size,type=portableAssetType,body=new Uint8Array(40))=>new Response(body,
  {headers:{'Content-Type':type,'Content-Length':size}})
 await assert.rejects(portableBlob(content,()=>response(41)),/Incomplete/)
 await assert.rejects(portableBlob(content,()=>response(40,portableAssetType,new Uint8Array(41))),/Invalid portable asset size/)
 await assert.rejects(portableBlob(content,()=>response(40,'text/html')),/Invalid portable/)
 await assert.rejects(portableBlob(content,()=>response(portableFileLimit+33)),/200/)
 const interrupted=new ReadableStream({start(controller){controller.error(new DOMException('Cancelled','AbortError'))}})
 await assert.rejects(portableBlob(content,()=>response(40,portableAssetType,interrupted)),{name:'AbortError'})
})
