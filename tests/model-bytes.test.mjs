import test from 'node:test'
import assert from 'node:assert/strict'
import {modelBytes} from '../src/modelBytes.js'

const LARGE=8*1024**2
function server(files){
 const calls=[]
 async function request(url,{headers={},signal}={}){
  calls.push({url,tag:headers['If-None-Match']??null,headers})
  await new Promise(done=>setTimeout(done,5))
  signal?.throwIfAborted()
  const file=files[url]
  if(!file)return new Response(null,{status:404})
  if(headers['If-None-Match']===file.tag)return new Response(null,{status:304,headers:{ETag:file.tag}})
  return new Response(file.bytes,{headers:file.tag?{ETag:file.tag}:{}})
 }
 return {calls,request}
}
function browserStorage({full=false}={}){
 const entries=new Map()
 const store={
  async match(url){return entries.get(url)?.clone()},
  async put(url,response){if(full)throw new DOMException('Full','QuotaExceededError');entries.delete(url);entries.set(url,response)},
  async delete(url){return entries.delete(url)},
  async keys(){return [...entries.keys()]}
 }
 return {entries,async open(){return store}}
}
const settle=()=>new Promise(done=>setTimeout(done,20))
const big=fill=>new Uint8Array(LARGE).fill(fill)

test('characters that need the same model share one download',async()=>{
 const {calls,request}=server({'/studio/a.glb':{bytes:big(1),tag:'W/"1"'}})
 const storage=browserStorage()
 const results=await Promise.all([1,2,3,4].map(()=>modelBytes('/studio/a.glb',{storage,request})))
 assert.equal(calls.length,1)
 assert.ok(results.every(bytes=>bytes===results[0]&&bytes.byteLength===LARGE))
 // A different session header is a different request.
 await Promise.all([modelBytes('/studio/a.glb',{storage:null,request,headers:{'X-Forma-Session':'a'}}),
  modelBytes('/studio/a.glb',{storage:null,request,headers:{'X-Forma-Session':'b'}})])
 assert.equal(calls.length,3)
})

test('a stored model is reused only after the server confirms it is unchanged',async()=>{
 const files={'/studio/a.glb':{bytes:big(1),tag:'W/"1"'}}
 const {calls,request}=server(files),storage=browserStorage()
 await modelBytes('/studio/a.glb',{storage,request})
 await settle()
 assert.equal(storage.entries.size,1)
 const again=new Uint8Array(await modelBytes('/studio/a.glb',{storage,request}))
 assert.deepEqual([calls.length,calls[1].tag],[2,'W/"1"'])
 assert.deepEqual([again.length,again[0],again.at(-1)],[LARGE,1,1],'the stored bytes are returned after a 304')
 files['/studio/a.glb']={bytes:big(2),tag:'W/"2"'}
 const changed=new Uint8Array(await modelBytes('/studio/a.glb',{storage,request}))
 assert.equal(changed[0],2,'a changed file replaces the stored copy')
 await settle()
 assert.equal(new Uint8Array(await modelBytes('/studio/a.glb',{storage,request}))[0],2)
 assert.equal(calls.at(-1).tag,'W/"2"')
})

test('small files, files without a version and full storage are never stored',async()=>{
 const files={'/small.glb':{bytes:new Uint8Array(1024),tag:'W/"s"'},'/plain.glb':{bytes:big(3),tag:null},'/studio/a.glb':{bytes:big(1),tag:'W/"1"'}}
 const {calls,request}=server(files),storage=browserStorage()
 await modelBytes('/small.glb',{storage,request})
 await modelBytes('/plain.glb',{storage,request})
 await settle()
 assert.equal(storage.entries.size,0)
 const full=browserStorage({full:true})
 assert.equal((await modelBytes('/studio/a.glb',{storage:full,request})).byteLength,LARGE)
 await settle()
 assert.equal(full.entries.size,0)
 const broken={async open(){throw Error('Storage is disabled')}}
 assert.equal((await modelBytes('/studio/a.glb',{storage:broken,request})).byteLength,LARGE)
 assert.equal((await modelBytes('/studio/a.glb',{storage:undefined,request})).byteLength,LARGE)
 assert.ok(calls.every(call=>call.tag===null))
})

test('only the newest stored models are kept',async()=>{
 const files=Object.fromEntries(Array.from({length:10},(_,i)=>['/m'+i+'.glb',{bytes:big(i),tag:'W/"'+i+'"'}]))
 const {request}=server(files),storage=browserStorage()
 for(const url of Object.keys(files)){await modelBytes(url,{storage,request});await settle()}
 assert.deepEqual([...storage.entries.keys()],Object.keys(files).slice(2))
})

test('a missing file fails with its status and an unreadable stored copy is downloaded again',async()=>{
 const files={'/studio/a.glb':{bytes:big(1),tag:'W/"1"'}}
 const {calls,request}=server(files),storage=browserStorage()
 await assert.rejects(modelBytes('/missing.glb',{storage,request}),error=>error.status===404)
 await modelBytes('/studio/a.glb',{storage,request})
 await settle()
 const store=await storage.open()
 store.match=async()=>({headers:new Headers({ETag:'W/"1"'}),arrayBuffer:async()=>{throw Error('evicted')}})
 assert.equal((await modelBytes('/studio/a.glb',{storage,request})).byteLength,LARGE)
 assert.deepEqual(calls.slice(-2).map(call=>call.tag),['W/"1"',null])
})

test('one cancelled view does not stop the download for the others',async()=>{
 const {calls,request}=server({'/studio/a.glb':{bytes:big(1),tag:'W/"1"'}})
 const first=new AbortController(),second=new AbortController()
 const a=modelBytes('/studio/a.glb',{storage:null,request,signal:first.signal})
 const b=modelBytes('/studio/a.glb',{storage:null,request,signal:second.signal})
 first.abort(new DOMException('Closed','AbortError'))
 await assert.rejects(a,{name:'AbortError'})
 assert.equal((await b).byteLength,LARGE)
 assert.equal(calls.length,1)
 // When every view has gone, the download itself stops.
 const only=new AbortController()
 const c=modelBytes('/studio/a.glb',{storage:null,request,signal:only.signal})
 only.abort(new DOMException('Closed','AbortError'))
 await assert.rejects(c,{name:'AbortError'})
 assert.equal((await modelBytes('/studio/a.glb',{storage:null,request})).byteLength,LARGE)
 assert.equal(calls.length,3)
 const gone=new AbortController()
 gone.abort(new DOMException('Closed','AbortError'))
 await assert.rejects(modelBytes('/studio/a.glb',{storage:null,request,signal:gone.signal}),{name:'AbortError'})
 assert.equal(calls.length,3)
})
