import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,readdir,writeFile} from 'node:fs/promises'
import {deflateSync} from 'node:zlib'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {setTimeout as wait} from 'node:timers/promises'
import {BoxGeometry,Mesh,MeshStandardMaterial} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {addSkinMaps} from '../src/portraitGLB.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {character} from '../src/model.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {outdoorDefaults,cinemaDefaults} from '../src/atmosphereSettings.js'
import {defaultDynamics} from '../src/director.js'
import {movieSettings,defaultMovie,movieFrames} from '../src/cyclesMovie.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {scenePackageBlockers} from '../src/scenePackageChecks.js'
import {createApp} from '../server/app.mjs'
import {moviePlan} from '../server/cyclesMovie.mjs'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}
const real=process.env.FORMA_TEST_BLENDER==='1'
const revision=crypto.randomUUID()
async function shot(portrait=false){
 const actor=character('Test actor'),scene=sceneProject('Film')
 actor.files=[{name:'Body.glb',kind:'Body',type:'glb',key:crypto.randomUUID()+'.glb',enabled:true,walkCycle:portrait}]
 Object.assign(scene,addInstance(scene,actor,[0,0,0]))
 scene.cameraViews=[0,1].map(i=>cameraRecord({position:[i*.12,1.48,1.4],target:[0,1.48,0],quaternion:[0,0,0,1],
  width:1280,height:720,fov:36},'Cam '+i))
 scene.director={fps:24,dynamics:{...defaultDynamics,enabled:true},shots:scene.cameraViews.map(view=>({
  cameraId:view.id,seconds:.125,move:'cut',focus:0,aperture:1,trackId:null
 }))}
 scene.atmosphere={...outdoorDefaults,enabled:true,fog:.001,weather:'rain',amount:.04,response:true,breeze:2,
  cinema:{...cinemaDefaults,enabled:true,grade:'amber'}}
 const exporter=new GLTFExporter()
 let model
 if(portrait){
  const settings={...bodyDefaults,detail:'portrait',film:{beard:'short',sweat:.6}}
  const body=bodyModel(settings)
  const samples=unwrapHead(body.getObjectByName('Head sculpt'),settings.height)
  const {root,bones}=rigBody(body,settings)
  const bytes=await exporter.parseAsync(root,{binary:true,animations:[walkClip(bones,settings.height)]})
  model=addSkinMaps(bytes,encodeSkinMaps(skinMaps(samples,128),deflateSync))
 }else{
  const mat=new MeshStandardMaterial()
  mat.name='Shirt'
  const body=new Mesh(new BoxGeometry(.45,.5,.2),mat)
  body.position.y=1.5
  model=await exporter.parseAsync(body,{binary:true})
 }
 const hdr=new Blob(['#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n',Buffer.alloc(32,128)])
 const options={...defaultMovie,edge:320,first:2,last:3,hdr}
 return {scene,options,...await buildScenePackage(scene,{revision,cycles:options,read:async()=>model})}
}

test('Cycles renders use camera aspect, bounded frame ranges and sampled cloth guides without executable inputs',async()=>{
 const {manifest,blob,options,render,scene}=await shot()
 assert.equal(movieFrames(scene),6)
 assert.equal(manifest.baked.frames,6)
 const {guides}=manifest.instances[0].components[0]
 assert.equal(guides.length,1)
 assert.equal(guides[0].kind,'cloth')
 assert.equal(guides[0].keys.length,7)
 assert.notDeepEqual(guides[0].keys[0],guides[0].keys[6])
 assert.equal(blob.type,'application/vnd.forma3d.cycles')
 assert.equal(render.width,320)
 assert.equal(render.height,180)
 const metadata=Buffer.from(await blob.arrayBuffer())
 const record=JSON.parse(metadata.toString('utf8',12,12+metadata.readUInt32LE(8)))
 record.manifest.assets[0].file='client path'
 record.render.output='client path'
 record.render.width=1234
 const plan=moviePlan(record)
 assert.ok(!JSON.stringify(plan).includes('client path'))
 assert.deepEqual(plan.render,render)
 const view=scene.cameraViews[0]
 for(const patch of [{first:-1},{last:6},{quality:'custom'},{shutter:400},{edge:8000}])
  assert.throws(()=>movieSettings({...options,...patch},view,6))
 record.manifest.baked.cameras.pop()
 assert.throws(()=>moviePlan(record))
 const item=scene.instances[0]
 item.project.files[0].rigSource='brandon'
 assert.equal(scenePackageBlockers(scene,'en',true).length,0)
 assert.equal(scenePackageBlockers(scene).length,1)
 item.project.source='brandon'
 assert.equal(scenePackageBlockers(scene,'en',true).length,1)
})

async function fixture(t,scene,overrides={}){
 const temp=await mkdtemp(join(tmpdir(),'forma-cycles-test-'))
 const data=join(temp,'data')
 await mkdir(data)
 await writeFile(join(data,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),preferences:{
  startup:'last',localOnly:true,libraryPath:data,device:process.env.FORMA_TEST_DEVICE==='auto'?'auto':'cpu'
 }}))
 const server=createApp(data,undefined,overrides)
 await new Promise(done=>server.listen(0,'127.0.0.1',done))
 t.after(async()=>{
  await new Promise(done=>server.close(done))
  await rm(temp,{recursive:true,force:true,maxRetries:4})
 })
 const origin='http://127.0.0.1:'+server.address().port
 const headers={origin,...server.access.editorHeaders()}
 const api=(path,body,custom)=>fetch(origin+'/api/'+path,{headers:{...headers,...custom},method:body?'POST':'GET',body})
 headers['X-Forma-Scope']=(await (await api('health')).json()).scope
 const response=await api('workspace',JSON.stringify({version:1,projects:[scene],writeId:revision,current:scene.id}))
 assert.ok(response.ok,await response.text())
 return {api,temp}
}

test('local Cycles job stages only GLBs, reports progress and serves frames by job and index',async t=>{
 const {scene,blob}=await shot(real&&process.env.FORMA_TEST_PORTRAIT==='1')
 const {api,temp}=await fixture(t,scene,real?{}:{findBlender:()=>true,
  run:async(blender,env,file,dir,progress,signal,movie)=>{
   assert.ok(movie)
   const {render,output}=JSON.parse(await readFile(file,'utf8'))
   assert.ok(!(await readdir(dir)).some(name=>name.endsWith('.py')))
   for(let i=render.first;i<=render.last;i++){
    await writeFile(join(output,'frame-00000'+i+'.png'),'frame '+i)
    progress('sampling',i-render.first+1)
   }
  }})
 const response=await api('cycles-movie',blob)
 let job=await response.json()
 assert.equal(response.status,202,job.error)
 for(let i=0;i<1200&&['queued','running'].includes(job.status);i++){
  await wait(150)
  job=await (await api('build/'+job.id)).json()
 }
 assert.equal(job.status,'done',job.error)
 assert.equal(job.frames,2)
 assert.equal(job.completed,2)
 assert.ok(job.path.startsWith(join(temp,'exports')))
 const prefix='cycles-movie/'+job.id+'/'
 assert.equal((await api(prefix+'1.png')).status,404)
 const frames=await Promise.all([2,3].map(async i=>Buffer.from(await (await api(prefix+i+'.png')).arrayBuffer())))
 assert.notDeepEqual(frames[0],frames[1])
 if(real){
  const info=JSON.parse(await readFile(join(job.path,'sequence.json'),'utf8'))
  assert.equal(info.fps,24)
  assert.equal(info.hdr,true)
  assert.ok(!(await readdir(job.path)).some(name=>name.endsWith('.hdr')))
  for(const frame of frames){
   assert.equal(frame.toString('ascii',1,4),'PNG')
   assert.equal(frame.readUInt32BE(16),320)
   assert.equal(frame.readUInt32BE(20),180)
  }
  if(process.env.FORMA_TEST_CAPTURE)await writeFile(process.env.FORMA_TEST_CAPTURE,frames[1],{flag:'wx'})
 }
})

test('Cycles queue checks storage and stops a cancelled worker',async t=>{
 const {scene,blob}=await shot()
 let low=true
 const {api}=await fixture(t,scene,{findBlender:()=>true,probe:async()=>({free:low?100:1e10}),
  run:(_,e,file,dir,onProgress,signal)=>new Promise((_,fail)=>signal.addEventListener('abort',()=>fail(signal.reason),{once:true}))})
 assert.equal((await api('cycles-movie',blob)).status,507)
 low=false
 const job=await (await api('cycles-movie',blob)).json()
 await api('build/'+job.id+'/cancel','{}')
 for(let i=0;i<100;i++){
  await wait(25)
  const saved=await (await api('build/'+job.id)).json()
  if(saved.status==='cancelled')return
 }
 assert.fail('Render did not stop')
})
