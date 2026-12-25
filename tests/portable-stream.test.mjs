import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdtemp,readFile,readdir,rm,mkdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Readable} from 'node:stream'
import {checkAsset,createApp} from '../server/app.mjs'
import {importPortable} from '../server/portable.mjs'
import {objValidator,portableReader} from '../server/portableStream.mjs'
import {packageLimit,portableBlob,portableContent} from '../src/portableProject.js'
import {objectProject} from '../src/objectModel.js'

function mesh(){
 const binary=1024*1024
 const doc=JSON.stringify({asset:{version:'2.0'},buffers:[{byteLength:binary}],meshes:[{}]})
 const n=Math.ceil(doc.length/4)*4
 const bytes=Buffer.alloc(28+n+binary,32)
 bytes.write('glTF')
 bytes.writeUInt32LE(2,4)
 bytes.writeUInt32LE(bytes.length,8)
 bytes.writeUInt32LE(n,12)
 bytes.write('JSON',16)
 bytes.write(doc,20)
 bytes.writeUInt32LE(binary,20+n)
 bytes.write('BIN\0',24+n)
 return bytes
}
const obj=Buffer.from('# 模型\r\nv 1 0 0\nf 1 1 1')
const glb=mesh()
async function pack(text=obj,model=glb){
 const project=objectProject('Stream')
 project.files=['glb','obj'].map(type=>({
  key:randomUUID()+'.'+type,name:'Mesh.'+type,type,kind:'Prop',enabled:true,stage:4,
  position:[0,0,0],rotation:[0,0,0],scale:1
 }))
 const blob=await portableBlob(portableContent(project),f=>f.type==='glb'?model:text)
 return Buffer.from(await blob.arrayBuffer())
}
async function fixture(t){
 const data=await mkdtemp(join(tmpdir(),'forma-portable-stream-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const revision=randomUUID(),saves=[]
 const state={data,workspace:{read:async()=>({revision,projects:[]}),save:async db=>saves.push(db)}}
 const settings={active:state},folder=join(data,'assets')
 await mkdir(folder)
 await writeFile(join(folder,'existing'),'keep')
 const load=(stream,options)=>importPortable({state,settings,revision,stream,checkAsset,...options})
 return {load,settings,saves,folder}
}

test('portable upload stages verified files until exact EOF, reads only the GLB metadata and restores every byte',async t=>{
 const {load,folder,saves}=await fixture(t)
 const bytes=await pack()
 async function* split(){
  for(let i=0;i<1500;i++)yield bytes.subarray(i,i+1)
  for(let i=1500;i<bytes.length;i+=8191)yield bytes.subarray(i,i+8191)
  const files=(await readdir(folder)).filter(f=>f!=='existing')
  assert.equal(files.length,2)
  assert.ok(files.every(f=>f.endsWith('.tmp')))
  assert.equal(saves.length,0)
 }
 let size
 const saved=await load(split(),{checkAsset:(type,prefix,total)=>{
  size=prefix.length
  assert.equal(total,glb.length)
  return checkAsset(type,prefix,total)
 }})
 assert.equal(size,20+glb.readUInt32LE(12))
 assert.equal(saves.length,1)
 const [a,b]=saved.projects[0].files
 assert.deepEqual(await readFile(join(folder,a.key)),glb)
 assert.deepEqual(await readFile(join(folder,b.key)),obj)
 assert.equal((await readdir(folder)).length,3)
})

test('portable uploads roll back aborted, truncated, oversized, switched, corrupt and trailing data',async t=>{
 const {load,folder,saves,settings}=await fixture(t)
 const bytes=await pack()
 const damaged=Buffer.from(bytes)
 damaged[damaged.length-1]^=1
 const bad=Buffer.from(glb)
 bad.writeUInt32LE(glb.length,12)
 async function* interrupt(){
  yield bytes.subarray(0,bytes.length-5)
  throw Error('interrupted')
 }
 await assert.rejects(load(interrupt()),/interrupted/)
 await assert.rejects(load(Readable.from([bytes.subarray(0,-1)])),/incomplete/)
 await assert.rejects(load(Readable.from([bytes,Buffer.from('x')])),/Unexpected data/)
 await assert.rejects(load(Readable.from([damaged])),/Damaged file/)
 await assert.rejects(load(Readable.from([await pack(obj,bad)])),/Truncated GLB/)
 await assert.rejects(load(Readable.from([await pack(Buffer.concat([obj,Buffer.from('\nmtllib extra.mtl')]))])),/Use an OBJ/)
 await assert.rejects(load(Readable.from([]),{length:packageLimit+1}),{status:413})
 async function* switchWorkspace(){
  yield bytes.subarray(0,65536)
  settings.updating=true
  yield bytes.subarray(65536)
 }
 await assert.rejects(load(switchWorkspace()),{status:409})
 assert.equal(saves.length,0)
 assert.deepEqual(await readdir(folder),['existing'])
 assert.equal(await readFile(join(folder,'existing'),'utf8'),'keep')
})

test('OBJ validation agrees across every byte split, including UTF-8, long rows and disallowed directives',()=>{
 const valid=obj.toString()
 for(const text of [valid,'v\n.5\nf\n1','v 1\n  f 1',valid+'\r\n   mtllib mesh.mtl',
  valid+'\u2028 \tCALL foo',valid+'\rcSh',valid+'\ncalligraphy',valid+'\n   csh_command','f 1 2 3']){
  const expect=/^v\s+[-+.\d]/m.test(text)&&/^f\s+\d/m.test(text)&&!/^\s*(mtllib|call|csh)\b/im.test(text)
  const bytes=Buffer.from(text)
  for(let i=0;i<=bytes.length;i++){
   const validator=objValidator()
   const validate=()=>{validator.push(bytes.subarray(0,i));validator.push(bytes.subarray(i));validator.finish()}
   if(expect)assert.doesNotThrow(validate)
   else assert.throws(validate,/Use an OBJ/)
  }
 }
 const validator=objValidator()
 validator.push(obj)
 validator.push(Buffer.alloc(1024*1024,32))
 validator.push(Buffer.from('\n  mtl'))
 assert.throws(()=>validator.push(Buffer.from('lib extra.mtl\n')),/Use an OBJ/)
})

test('portable reader caps processing slices even when a source yields one big chunk',async()=>{
 const bytes=Buffer.alloc(1024*1024)
 const reader=portableReader(Readable.from([bytes]),bytes.length)
 let consumed=0
 await reader.consume(bytes.length,chunk=>{
  assert.ok(chunk.length<=128*1024)
  consumed+=chunk.length
 })
 await reader.finish()
 assert.equal(consumed,bytes.length)
})

test('portable HTTP endpoint accepts a chunked editor upload without a declared length',async t=>{
 const data=await mkdtemp(join(tmpdir(),'forma-http-stream-'))
 const server=createApp(data)
 await new Promise(r=>server.listen(0,'127.0.0.1',r))
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(data,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+server.address().port
 const headers={origin,...server.access.editorHeaders()}
 const {scope}=await (await fetch(origin+'/api/health',{headers})).json()
 const revision=randomUUID(),current=objectProject('Existing')
 const db=JSON.stringify({version:1,writeId:revision,projects:[current],current:current.id})
 const saved=await fetch(origin+'/api/workspace',{method:'POST',headers,body:db})
 assert.ok(saved.ok,await saved.text())
 const b=await pack()
 const response=await fetch(origin+'/api/portable?revision='+revision,{method:'POST',
  headers:{...headers,'x-forma-scope':scope},duplex:'half',
  body:Readable.from([b.subarray(0,7),b.subarray(7,2047),b.subarray(2047)])})
 const doc=await response.json()
 assert.equal(response.status,201,doc.error)
 assert.equal(doc.projects[0].files.length,2)
})
