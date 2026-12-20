import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createApp,checkAsset} from '../server/app.mjs'
test('reject invalid models and external files',()=>{
 assert.throws(()=>checkAsset('glb',Buffer.from('foo')))
 assert.throws(()=>checkAsset('obj',Buffer.from('mtllib ../file.mtl\nv 0 0 0\n')))
 assert.throws(()=>checkAsset('html',Buffer.from('<h1>')) )
})
test('isolated workspace, safe upload, no cross-origin builds',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-test-'))
 const app=createApp(dir);await new Promise(r=>app.listen(0,'127.0.0.1',r))
 t.after(async()=>{app.close();await rm(dir,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+app.address().port
 const headers=app.access.editorHeaders()
 const post=(path,data,from=origin)=>fetch(origin+'/api/'+path,{method:'POST',headers:{...headers,origin:from,'Content-Type':'application/json'},body:JSON.stringify(data)})
 assert.equal((await post('build',{},'https://evil.example')).status,403)
 assert.equal((await post('build',{source:'import',parts:[]})).status,400)
 const s={version:1,projects:[{id:'abc',name:'Example'}],current:'abc'}
 const revision=randomUUID()
 assert.equal((await post('workspace',{...s,writeId:revision})).status,200)
 assert.deepEqual(await (await fetch(origin+'/api/workspace',{headers})).json(),{...s,revision})
 assert.equal((await post('assets/obj','garbage')).status,400)
 const upload=await fetch(origin+'/api/assets/obj',{method:'POST',headers:{...headers,origin},body:'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n'})
 assert.equal(upload.status,201);const {key}=await upload.json()
 assert.match(key,/^[a-f0-9-]+\.obj$/);assert.equal((await fetch(origin+'/api/assets/'+key,{headers})).status,200)
 assert.equal((await post('build',{source:'import',parts:[{key:'../../foo'}]})).status,400)
})
