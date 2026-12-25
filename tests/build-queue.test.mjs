import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,writeFile,mkdir,readdir,realpath,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {randomUUID} from 'node:crypto'
import {setTimeout as wait} from 'node:timers/promises'
import {createApp} from '../server/app.mjs'
import {buildSpace,volume} from '../server/buildSpace.mjs'
import {renderSettings,defaultLighting} from '../src/renderSettings.js'

const camera={width:96,height:960,position:[0,.8,4],target:[0,.8,0],quaternion:[0,0,0,1],fov:28}
const render=renderSettings(camera,defaultLighting,'preview')
async function fixture(t,options){
 // Blender interprets # and braces in some Windows sandbox paths.
 const temp=/[#{}]/.test(tmpdir())?resolve('.temp'):tmpdir()
 await mkdir(temp,{recursive:true})
 const root=await mkdtemp(join(temp,'forma-queue-')),base=join(root,'work'),exports=join(root,'exports')
 await mkdir(base)
 await writeFile(join(base,'settings.json'),JSON.stringify({revision:randomUUID(),preferences:{libraryPath:base,device:'cpu'}}))
 const app=createApp(base,{},options)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{await new Promise(resolve=>app.close(resolve));await rm(root,{recursive:true,force:true,maxRetries:4})})
 const origin='http://127.0.0.1:'+app.address().port
 let scope=''
 async function api(path,input,status=200,headers={}){
  const res=await fetch(origin+'/api/'+path,{method:input?'POST':'GET',headers:{
    origin,...app.access.editorHeaders(),'X-Forma-Scope':scope,'Content-Type':'application/json',...headers},
   body:Buffer.isBuffer(input)?input:JSON.stringify(input)})
  const value=await res.json()
  assert.equal(res.status,status,value.error)
  return value
 }
 scope=(await api('health')).scope
 const {key}=await api('assets/glb',await readFile('examples/Scout.glb'),201)
 const scene={name:'Test',source:'import',move:2,hair:0,shirt:null,
  parts:[{name:'Scout',key,kind:'Prop',position:[0,0,0],rotation:[0,0,0],scale:1}]}
 const enqueue=(spec=render)=>api('build',{...scene,render:spec},202)
 async function until(id,ready){
  const start=Date.now()
  while(Date.now()-start<90000){
   const job=await api('build/'+id)
   if(ready(job))return job
   assert.ok(['queued','running'].includes(job.status),job.error??job.status)
   await wait(35)
  }
  assert.fail('Timed out waiting for job')
 }
 return {root,base,exports,scene,api,enqueue,until}
}

test('storage allowances combine work, staged actors and output on a shared device',async()=>{
 const info=await volume(join(tmpdir(),randomUUID(),'missing'))
 assert.ok(info.free>=0)
 const project={instances:[{project:{source:'brandon'}}]}
 const report=await buildSpace({project,data:tmpdir(),exports:tmpdir()},async()=>({dev:3,free:800e6}))
 assert.ok(report.estimate>=770e6)
 assert.equal(report.volumes.length,3)
 assert.ok(report.volumes.every(v=>v.low&&v.required===report.estimate+778e6))
 const unknown=await buildSpace({project,data:tmpdir(),exports:tmpdir()},async()=>{throw Error()})
 assert.equal(unknown.volumes[0].free,null)
 assert.equal(unknown.low,false)
})

test('a full destination blocks Blender before launch, switching folders permits retry',async t=>{
 let started=0
 const {root,scene,api,until}=await fixture(t,{
  probe:async path=>({dev:path,free:path.endsWith('exports')?1024:1e10}),
  findBlender:()=>{started++;return 'test'},
  run:async(blender,env,file)=>writeFile(JSON.parse(await readFile(file)).output,'finished')
 })
 const low=await api('build/space',scene)
 assert.ok(low.low&&low.volumes[1].low&&!low.volumes[0].low)
 await api('build',scene,507)
 assert.equal(started,0)
 const {preferences,revision}=await api('settings')
 preferences.exportPath=join(root,'elsewhere')
 await mkdir(preferences.exportPath)
 await api('settings',{preferences,revision})
 assert.equal((await api('build/space',scene)).low,false)
 const job=await api('build',scene,202)
 await api('build/'+job.id+'/cancel',{},404)
 assert.ok((await until(job.id,j=>j.status==='done')).path.startsWith(await realpath(preferences.exportPath)))
 assert.equal(started,1)
})

test('space is rechecked after queuing even when the first probe passed',async t=>{
 let count=0
 const {scene,api,until}=await fixture(t,{
  probe:async path=>({dev:path,free:++count>2?0:1e10}),
  findBlender:()=> 'test',run:async()=>assert.fail('Unexpected Blender launch')
 })
 const job=await api('build',scene,202)
 assert.match((await until(job.id,j=>j.status==='error')).error,/Insufficient space/)
})

async function exerciseCancellation(t,native){
 let runs=0
 const fake={
  findBlender:()=> 'test',
  run:async(blender,env,file,dir,stage,signal)=>{
   runs++
   const {output}=JSON.parse(await readFile(file))
   await writeFile(join(env.FORMA_RENDER_TEMP,'partial.png'),'partial')
   await writeFile(join(dir,'scratch'),'temporary')
   stage('sampling')
   await wait(runs===1?2500:250,null,{signal})
   await writeFile(output,'complete',{flag:'wx'})
  }
 }
 const {api,enqueue,until,exports,base}=await fixture(t,native?{}:fake)
 const first=await enqueue({...render,width:960}),second=await enqueue()
 const cancel=id=>api('build/'+id+'/cancel',{})
 await until(first.id,j=>j.stage==='sampling')
 assert.equal((await api('build/'+second.id)).status,'queued')
 await api('build/'+first.id+'/cancel',{},403,{'X-Forma-Scope':''})
 await cancel(first.id)
 await until(first.id,j=>j.status==='cancelled')
 const done=await until(second.id,j=>j.status==='done')
 assert.ok((await readFile(done.path)).length)
 assert.equal((await cancel(second.id)).status,'done')
 const third=await enqueue(),fourth=await enqueue()
 assert.equal((await cancel(fourth.id)).status,'cancelled')
 await until(third.id,j=>j.status==='done')
 assert.equal((await cancel(fourth.id)).status,'cancelled')
 assert.ok(!(await readdir(join(base,'jobs'))).includes(fourth.id))
 assert.deepEqual(await readdir(join(base,'jobs',first.id)),['job.json'])
 const files=await readdir(exports)
 assert.equal(files.length,2)
 assert.ok(files.every(name=>name.endsWith('.png')))
 if(native)for(const file of files)assert.equal((await readFile(join(exports,file))).toString('ascii',1,4),'PNG')
 else assert.equal(runs,3)
}

test('cancel during sampling or while queued, preserving finished and subsequent images',t=>exerciseCancellation(t,false))
if(process.env.FORMA_TEST_BLENDER==='1')test('real Blender releases staging and the queue after cancellation',t=>exerciseCancellation(t,true))
