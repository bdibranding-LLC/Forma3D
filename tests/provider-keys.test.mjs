import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createKeyStore} from '../server/provider-keys.mjs'

const example='synthetic-test-credential'
const windows=process.platform==='win32'
async function fixture(t){
 const base=await mkdtemp(join(tmpdir(),'forma-key-test-'))
 t.after(()=>rm(base,{recursive:true,force:true}))
 return {base,keys:createKeyStore(base,{})}
}

test('session keys stay out of files and metadata, respect write order and expire on restart',async t=>{
 const {base,keys}=await fixture(t)
 assert.deepEqual(await keys.status(),{meshy:null,tripo:null})
 await Promise.all([keys.set('tripo','first-key'),keys.remove('tripo'),keys.set('tripo',' '+example+' ')])
 assert.deepEqual(await keys.status(),{meshy:null,tripo:'session'})
 assert.equal(await keys.get('tripo'),example)
 assert.equal(await createKeyStore(base,{}).get('tripo'),null)
 assert.deepEqual(await readdir(base),[])
 await keys.remove('tripo')
 assert.equal(await keys.get('tripo'),null)
})

test('environment credentials are read-only overrides and never returned in status or errors',async t=>{
 const {base}=await fixture(t)
 const keys=createKeyStore(base,{MESHY_API_KEY:example,TRIPO_API_KEY:'another-example'})
 assert.deepEqual(await keys.status(),{meshy:'environment',tripo:'environment'})
 assert.equal(await keys.get('meshy'),example)
 assert.equal(await keys.get('tripo'),'another-example')
 for(const provider of ['meshy','tripo']){
  await assert.rejects(keys.remove(provider),/environment/)
  await assert.rejects(keys.set(provider,example),error=>error.status===400&&!error.message.includes(example))
 }
 assert.deepEqual(await readdir(base),[])
})

test('invalid keys, providers and options fail before writes without resetting a prior key',async t=>{
 const {base,keys}=await fixture(t)
 await keys.set('meshy',example)
 for(const key of [null,{},'','short','x'.repeat(513),example+'\ninvalid',example+' space']){
  await assert.rejects(keys.set('meshy',key),error=>error.status===400&&!error.message.includes(example))
 }
 for(const p of ['../test','constructor','__proto__',['tripo'],null]){
  await assert.rejects(keys.get(p),/Choose/)
  await assert.rejects(keys.set(p,example),/Choose/)
  await assert.rejects(keys.remove(p),/Choose/)
 }
 await assert.rejects(keys.set('meshy','different','true'),/remember/)
 assert.equal(await keys.get('meshy'),example)
 assert.deepEqual(await readdir(base),[])
})

test('damaged files never become credentials or break unrelated provider reads',async t=>{
 const {base,keys}=await fixture(t)
 const file=join(base,'tripo.dpapi')
 await keys.set('meshy',example)
 await writeFile(file,Buffer.alloc(20000))
 await assert.rejects(keys.get('tripo'),/damaged/)
 assert.equal(await keys.get('meshy'),example)
 await keys.remove('tripo')
 await mkdir(file)
 await assert.rejects(keys.set('tripo',example),/unavailable/)
 await assert.rejects(keys.remove('tripo'),/unavailable/)
 assert.equal(await keys.get('meshy'),example)
})

test('Windows remembered keys use provider-bound encryption and survive restart only when requested',{skip:!windows||
 (process.env.GITHUB_ACTIONS?'Windows key protection through PowerShell timed out on GitHub-hosted runners.':false)},async t=>{
 const {base,keys}=await fixture(t)
 await keys.set('meshy',example,true)
 const file=join(base,'meshy.dpapi')
 const bytes=await readFile(file)
 assert.ok(!bytes.includes(example))
 assert.deepEqual(await readdir(base),['meshy.dpapi'])
 const reopened=createKeyStore(base,{})
 assert.deepEqual(await reopened.status(),{meshy:'saved',tripo:null})
 assert.equal(await reopened.get('meshy'),example)
 await writeFile(join(base,'tripo.dpapi'),bytes)
 await assert.rejects(reopened.get('tripo'),/could not open/)
 await reopened.remove('tripo')
 assert.equal(await createKeyStore(base,{MESHY_API_KEY:'override-key'}).get('meshy'),'override-key')
 await reopened.set('meshy','session-replacement')
 assert.equal(await reopened.get('meshy'),'session-replacement')
 assert.equal(await createKeyStore(base,{}).get('meshy'),null)
 assert.deepEqual(await readdir(base),[])
})

test('no plaintext fallback if persistent storage is unavailable',{skip:windows},async t=>{
 const {base,keys}=await fixture(t)
 await keys.set('tripo',example)
 await assert.rejects(keys.set('tripo','new-credential',true),/requires Windows/)
 assert.deepEqual(await readdir(base),[])
 assert.equal(await keys.get('tripo'),example)
})
