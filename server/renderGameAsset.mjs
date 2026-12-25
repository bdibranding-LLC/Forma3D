import {Worker} from 'node:worker_threads'
import {join} from 'node:path'
import {lstat,readFile} from 'node:fs/promises'
import {included} from '../src/model.js'
import {validPlacement} from '../src/sceneModel.js'
import {validEnvironment} from '../src/environmentModel.js'
import {objectExportInfo} from '../src/objectExportInfo.js'

function requireModel(ok,message,status=400){
 if(!ok)throw Object.assign(Error(message),{status})
}

// The worker gets only the requested visible geometry and export parameters.
// It has no workspace paths, editor credentials or Blender configuration.
async function prepare({project,state,checkAsset,includeClips=true},validateEdits){
 const {preferences}=state
 if(project.mode==='environment'){
  requireModel(validEnvironment(project.environment),'Check the saved environment.')
  return {environment:project.environment}
 }
 const profile=preferences.gameProfile,options={profile,...preferences.gameProfiles[profile],includeClips}
 try{objectExportInfo(project,options)}catch{requireModel(false,'Choose a valid saved object.')}
 const files=included(project),assets=join(state.data,'assets')
 requireModel((await lstat(assets)).isDirectory(),'Invalid model folder.')
 const models=new Map()
 let total=0
 for(const file of files){
  const {key}=file
  requireModel(typeof key==='string'&&/^[a-f0-9-]{36}\.(obj|glb)$/.test(key)&&key.endsWith('.'+file.type)&&validPlacement(file),'Check the model and its transforms.')
  validateEdits(file.objectEdits,project.source,file.kind,file.type)
  if(models.has(key))continue
  const path=join(assets,key)
  const stat=await lstat(path)
  total+=stat.size
  requireModel(stat.isFile()&&stat.nlink===1&&total<=200*1024*1024,'Use ordinary model files up to 200 MB combined.')
  const bytes=await readFile(path)
  requireModel(stat.size===bytes.length,'The model changed during export.',409)
  checkAsset(file.type,bytes)
  models.set(key,bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))
 }
 return {project:{mode:'object',source:'import',files},models,options}
}

let working=false
export async function renderGameAsset(request,validateEdits){
 requireModel(!working,'Another game asset is being exported. Try again shortly.',409)
 working=true
 try{
  const data=await prepare(request,validateEdits)
  return await new Promise((resolve,reject)=>{
   const worker=new Worker(new URL('./gameAssetWorker.mjs',import.meta.url),{
    workerData:data,transferList:[...(data.models?.values()??[])],env:{},execArgv:[],
    resourceLimits:{maxOldGenerationSizeMb:640}
   })
   function fail(error){
    const message=error?.code==='PACKED_MATERIAL'?
     'Use Export → Game asset in the editor to override only roughness or metalness on a shared texture.':
     'Could not export this model offline. Check the model or try Game asset in the editor.'
    reject(Object.assign(Error(message),{status:400}))
   }
   const timer=setTimeout(()=>{worker.terminate();fail()},120000)
   let received=false
   worker.once('message',bytes=>{
    if(!(bytes instanceof Uint8Array))return fail()
    received=true
    resolve(bytes)
   })
   worker.once('error',fail)
   worker.once('exit',()=>{clearTimeout(timer);if(!received)fail()})
  })
 }catch(error){
  if(error.status)throw error
  requireModel(false,'Could not open the saved model. Check the project files.')
 }finally{working=false}
}
