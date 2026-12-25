import {Worker} from 'node:worker_threads'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {mkdtemp,rm} from 'node:fs/promises'

// Bake each distinct recipe once per queued Blender job. No user-supplied
// filenames or folder paths are used, and no generated GLBs accumulate.
export async function withEnvironmentFiles(project,run,signal){
 signal?.throwIfAborted()
 const items=project.instances?.filter(i=>i.project.environment)
 if(!items?.length)return run(project)
 const dir=await mkdtemp(join(tmpdir(),'forma-environment-'))
 try{
  const unique=new Map()
  const instances=project.instances.map(item=>{
   const settings=item.project.environment
   if(!settings)return item
   const key=JSON.stringify(settings)
   if(!unique.has(key))unique.set(key,{settings,file:join(dir,unique.size+'.glb')})
   const part={file:unique.get(key).file,kind:'Prop',name:settings.kind==='room'?'Room geometry':'Terrain geometry',position:[0,0,0],rotation:[0,0,0],scale:1}
   return {...item,project:{source:'import',hair:0,parts:[part]}}
  })
  await new Promise((resolve,reject)=>{
   signal?.throwIfAborted()
   const worker=new Worker(new URL('./environment-worker.mjs',import.meta.url),{workerData:[...unique.values()]})
   const stop=()=>worker.terminate()
   signal?.addEventListener('abort',stop,{once:true})
   worker.once('exit',()=>signal?.removeEventListener('abort',stop))
   worker.once('error',reject)
   worker.once('exit',code=>code?reject(Error('Could not generate the environment mesh.')):resolve())
  })
  return await run({...project,instances})
 }finally{
  await rm(dir,{recursive:true,force:true})
 }
}
