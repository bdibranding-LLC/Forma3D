import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {strFromU8,unzipSync} from 'fflate'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {createSaveQueue} from '../src/saveQueue.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {importAfterSave} from '../src/storage.js'
import {portableContent,portableBlob,portableEstimate,packageLimit} from '../src/portableProject.js'

const MiB=1024**2
const part=(name,size)=>({key:crypto.randomUUID()+'.glb',kind:'Body',type:'glb',name,size,stage:3,
 enabled:true,scale:1,position:[0,0,0],rotation:[0,0,0]})

function delayed(t){
 const actor={...character('Actor'),files:[part('Body.glb')]}
 const scene=sceneProject('Desk')
 Object.assign(scene,addInstance(scene,actor))
 const saved={version:1,projects:[scene,actor],current:scene.id,revision:crypto.randomUUID()}
 const gate=Promise.withResolvers(),writes=[]
 const queue=createSaveQueue(saved,async input=>{
  writes.push(input)
  await gate.promise
  return {ok:true,revision:input.writeId}
 },()=>{},30000)
 t.after(()=>queue.dispose())
 queue.edit({...saved,hairTags:{}})
 queue.flush()
 return {scene,actor,saved,gate,writes,queue}
}

test('one scene ZIP waits for autosave and queued edits, then contains the last confirmed revision',async t=>{
 const {queue,gate,scene,writes,saved}=delayed(t)
 let packed=0
 const zip=queue.flush().then(async()=>{
  const revision=queue.revisionFor(scene)
  assert.ok(revision)
  packed++
  return buildScenePackage(scene,{revision,read:async()=>{
   const bytes=await readFile(new URL('../examples/Scout.glb',import.meta.url))
   return bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength)
  }})
 })
 queue.edit({...saved,hairTags:{one:['Edited']}})
 await Promise.resolve()
 assert.equal(packed,0)
 gate.resolve()
 const {blob}=await zip
 assert.equal(packed,1)
 assert.equal(writes.length,2)
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 assert.equal(JSON.parse(strFromU8(files['Scene.forma.json'])).source.revision,writes[1].writeId)
})

test('switching away or editing the selected scene while waiting invalidates the earlier export',async t=>{
 for(const change of ['selection','content']){
  const {scene,actor,saved,queue,gate}=delayed(t)
  const result=queue.flush()
  queue.edit(change==='selection'?{...saved,current:actor.id}:{...saved,projects:[{...scene,name:'Changed'},actor]})
  gate.resolve()
  await result
  assert.ok(queue.savedRevision)
  assert.equal(queue.revisionFor(scene),null)
 }
})

test('portable import posts once after acknowledgement and never posts through a conflict',async t=>{
 const {queue,gate,writes,saved}=delayed(t)
 const file=new Blob(['package']),requests=[]
 const request=async(...args)=>{requests.push(args);return {revision:crypto.randomUUID()}}
 const pending=importAfterSave(queue,file,request)
 queue.edit({...saved,hairTags:{one:['Edited']}})
 await Promise.resolve()
 assert.equal(requests.length,0)
 gate.resolve()
 const {local}=await pending
 assert.equal(writes.length,2)
 assert.deepEqual(local.hairTags.one,['Edited'])
 assert.deepEqual(requests,[['portable?revision='+writes[1].writeId,'POST',file]])
 const second=delayed(t)
 const blocked=importAfterSave(second.queue,file,request)
 second.gate.reject(Object.assign(Error('Conflict'),{status:409}))
 await assert.rejects(blocked,/Finish saving/)
 assert.equal(second.queue.conflict,true)
 assert.equal(requests.length,1)
})

test('portable size counts shared files once, flags overage without reads, and accounts for metadata',async()=>{
 const actor={...character('A'),files:[part('First.glb',135*MiB)]}
 const other={...character('B'),files:[part('Second.glb',135*MiB)]}
 const scene=sceneProject('Shared')
 for(const source of [actor,other,actor])Object.assign(scene,addInstance(scene,source))
 const full=portableContent(scene),tooBig=portableEstimate(full)
 assert.equal(tooBig.known,270*MiB)
 assert.equal(tooBig.largest.length,2)
 assert.ok(tooBig.remaining< -14*MiB)
 assert.equal(tooBig.blocked,true)
 let reads=0
 await assert.rejects(portableBlob(full,()=>{reads++}),/too large/)
 assert.equal(reads,0)
 scene.instances[1].enabled=false
 const single=portableEstimate(portableContent(scene))
 assert.equal(single.known,135*MiB)
 assert.equal(single.blocked,false)
 assert.equal(single.largest.length,1)
 assert.equal(single.remaining,packageLimit-single.total)
 const small=portableContent({...actor,files:[part('Español.glb',64)]})
 const blob=await portableBlob(small,()=>new Uint8Array(64))
 assert.equal(blob.size,portableEstimate(small).total)
})

test('unknown portable sizes and out-of-date records still check actual bytes',async()=>{
 const project={...character('Actor'),files:[part('Unknown.glb'),part('Big.glb',30*MiB),part('Small.glb',10)]}
 const content=portableContent(project),size=portableEstimate(content)
 assert.equal(size.unknown,1)
 assert.equal(size.blocked,false)
 assert.deepEqual(size.largest.map(f=>f.name),['Big.glb','Small.glb'])
 await assert.rejects(portableBlob(content,()=>({byteLength:201*MiB})),/200/)
 const oversized=portableContent({...project,files:[part('Too big.glb',201*MiB)]})
 assert.equal(portableEstimate(oversized).tooLarge,true)
 await assert.rejects(portableBlob(oversized,()=>assert.fail('unexpected read')),/200/)
})
