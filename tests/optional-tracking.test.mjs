import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {modelDigests,checkModels} from '../tools/tracking_models.mjs'

test('capture requires one complete, verified model set',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-trackers-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const files=Object.keys(modelDigests)
 const expected=Object.fromEntries(files.map(file=>[file,createHash('sha256').update(file).digest('hex')]))
 assert.deepEqual(checkModels(dir,expected),{enabled:false,missing:files,invalid:[]})
 await writeFile(join(dir,files[0]),files[0])
 assert.deepEqual(checkModels(dir,expected).missing,files.slice(1))
 for(const file of files.slice(1))await writeFile(join(dir,file),file)
 assert.equal(checkModels(dir,expected).enabled,true)
 await writeFile(join(dir,files[1]),'unverified')
 assert.deepEqual(checkModels(dir,expected),{enabled:false,missing:[],invalid:[files[1]]})
})

test('recommended models match the filenames imported by the worker and the published digests',async()=>{
 const notices=await readFile(new URL('../THIRD_PARTY_NOTICES.md',import.meta.url),'utf8')
 const worker=await readFile(new URL('../src/poseTracker.js',import.meta.url),'utf8')
 assert.equal(Object.keys(modelDigests).length,3)
 for(const [name,hash] of Object.entries(modelDigests)){
  assert.ok(worker.includes('./'+name+'?url'),name)
  assert.ok(notices.split('\n').some(line=>line.includes('src/'+name)&&line.includes(hash)),name)
 }
})
