import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {Worker} from 'node:worker_threads'
import {unzipSync,strFromU8} from 'fflate'
import {workflowArchive} from '../src/workflowArchive.js'
import {character,steps} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {environmentProject} from '../src/environmentModel.js'

const file=name=>({key:randomUUID()+'.glb',name,type:'glb',kind:'Prop',enabled:true})
const unpack=async blob=>unzipSync(new Uint8Array(await blob.arrayBuffer()))
const json=bytes=>JSON.parse(strFromU8(bytes))

test('workflow ZIP worker streams scoped files once, including hidden and wardrobe assets',async t=>{
 const project=character('Design'),hidden={...file('Hidden'),enabled:false}
 const piercing=file('Piercing'),piece=file('Piece'),charm=file('Charm')
 project.files=[hidden]
 project.done=[0]
 project.wardrobeItems=[{piercingFiles:[piercing],pieces:[piece,hidden],charm}]
 const expected=[hidden,piercing,piece,charm]
 const worker=new Worker(`
  const {parentPort,workerData}=require('node:worker_threads')
  globalThis.self={postMessage:value=>parentPort.postMessage(value)}
  const urls=new Set(workerData.urls)
  globalThis.fetch=async url=>{
   if(!urls.delete(url))throw Error('Unexpected asset URL or duplicate')
   return {ok:true,body:new ReadableStream({start(controller){
    controller.enqueue(Uint8Array.of(1,2))
    controller.enqueue(Uint8Array.of(3,4))
    controller.close()
   }})}
  }
  import(workerData.url).then(()=>self.onmessage({data:workerData.payload}))
 `,{eval:true,workerData:{
  url:new URL('../src/workflowWorker.js',import.meta.url).href,
  urls:expected.map(f=>'/api/assets/'+f.key+'?scope=synthetic'),
  payload:{project,scope:'synthetic',localOnly:true,hairInfo:{label:'Trim'}}
 }})
 t.after(()=>worker.terminate())
 let progress
 const blob=await new Promise((resolve,reject)=>{
  worker.on('error',reject)
  worker.on('message',data=>{
   if(data.progress)progress=data.progress
   else if(data.blob)resolve(data.blob)
   else reject(Error('Worker failed to read '+data.assetName))
  })
  worker.on('exit',()=>reject(Error('Worker stopped before returning the archive')))
 })
 assert.deepEqual(progress,{completed:4,total:4,bytes:blob.size})
 assert.equal(blob.type,'application/zip')
 const zip=await unpack(blob),doc=json(zip['project.json'])
 for(const f of expected)assert.deepEqual([...zip['assets/'+f.key]],[1,2,3,4])
 assert.equal(doc.hairInfo.label,'Trim')
 assert.equal(doc.steps.length,steps.length)
 assert.ok(doc.steps.every(s=>!('tutorial' in s)))
 assert.ok(strFromU8(zip['workflow.txt']).startsWith('[x] '+steps[0].title))
})

test('workflow scene preserves motion originals and shares one GLB between identical room recipes',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const project=sceneProject('Studio'),actor=character('Actor'),room=environmentProject('Room')
 const original=file('Original'),animated=file('Animated')
 actor.files=[original]
 for(const source of [actor,room,room])Object.assign(project,addInstance(project,source))
 const item=project.instances[0]
 item.enabled=false
 item.motion={original:structuredClone(item.project)}
 item.project.files=[animated]
 t.mock.method(globalThis,'fetch',async url=>new Response(url))
 const zip=await unpack(await workflowArchive({project}))
 const paths=json(zip['environments/index.json'])
 assert.equal(paths.length,2)
 assert.equal(paths[0].file,paths[1].file)
 assert.equal(strFromU8(zip[paths[0].file].subarray(0,4)),'glTF')
 for(const f of [animated,original])assert.equal(strFromU8(zip['assets/'+f.key]),'/api/assets/'+f.key)
 assert.ok(!zip['workflow.txt'])
})

test('workflow ZIP rejects missing assets and keeps object metadata separate from character steps',async t=>{
 const project=objectProject('Chair')
 project.notes={0:'private'}
 const zip=await unpack(await workflowArchive({project}))
 assert.equal(json(zip['project.json']).notes,undefined)
 assert.ok(!zip['workflow.txt'])
 project.files=[file('Missing.glb')]
 t.mock.method(globalThis,'fetch',async()=>new Response(null,{status:404}))
 await assert.rejects(workflowArchive({project}),{assetName:'Missing.glb'})
})
