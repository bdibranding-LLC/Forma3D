import {spawn} from 'node:child_process'
import {createHash} from 'node:crypto'
import {Worker} from 'node:worker_threads'
import {join,resolve} from 'node:path'
import {lstat,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {blenderEnvironment,blenderExecutable} from './studio.mjs'
import {portraitSource} from '../src/unrealPortrait.js'

const script=resolve(import.meta.dirname,'../worker/portrait_unreal.py')
const invalid='Select a saved offline Portrait body in its original A-pose.'
let working=false
function ensure(condition,message=invalid,status=400){
 if(!condition)throw Object.assign(Error(message),{status})
}

function rig(folder,settings){
 return new Promise((resolve,reject)=>{
  const worker=new Worker(new URL('./portraitRigWorker.mjs',import.meta.url),{
   workerData:{folder,settings},execArgv:[],resourceLimits:{maxOldGenerationSizeMb:512}})
  const timer=setTimeout(()=>worker.terminate(),90000)
  worker.once('message',resolve)
  worker.once('error',reject)
  worker.once('exit',()=>{clearTimeout(timer);reject(Error(invalid))})
 })
}
function pack(exe,dir,hair){
 return new Promise(resolve=>{
  const child=spawn(exe,['--background','--factory-startup','--disable-autoexec','--offline-mode',
   '--threads','4','--python-exit-code','1','--python',script,'--',dir,hair?'hair':'bald'],
   {cwd:dir,env:{...blenderEnvironment(),TEMP:dir,TMP:dir},timeout:300000,windowsHide:true,stdio:'ignore'})
  child.once('error',()=>resolve(false))
  child.once('close',code=>resolve(code===0))
 })
}

export async function unrealPortrait({query,settings,state,checkAsset}){
 const revision=query.get('revision')
 const current=async()=>{
  const db=await state.workspace.read()
  ensure(settings.active===state&&!settings.updating&&revision&&db?.revision===revision,
   'The workspace changed. Save the character and reopen Export.',409)
  return db
 }
 const db=await current()
 const file=portraitSource(db.projects.find(p=>p.id===query.get('project')))
 ensure(file&&file.key===query.get('key')&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}\.glb$/.test(file.key))
 const {height,shoulders,build,hair}=file.bodySettings
 for(const [v,lo,hi] of [[height,1.5,2.1],[build,.8,1.2],[shoulders,.8,1.2]])ensure(Number.isFinite(v)&&v>=lo&&v<=hi)
 const exe=blenderExecutable(state.preferences.blenderPath)
 ensure(exe,'Choose Blender 5.2 in Settings before exporting a Portrait.',503)
 ensure(!working,'Another Unreal character is being exported. Try again when it finishes.',409)
 working=true
 let folder
 try{
  const assets=join(state.data,'assets'),path=join(assets,file.key)
  const stat=await lstat(path)
  ensure((await lstat(assets)).isDirectory()&&stat.isFile()&&stat.nlink===1&&stat.size<=64*1024*1024)
  const bytes=await readFile(path),doc=checkAsset('glb',bytes)
  ensure(bytes.length===stat.size&&doc.scenes?.length===1&&!doc.skins?.length&&!doc.animations?.length&&
   doc.buffers?.length===1&&!doc.buffers[0].uri&&doc.nodes?.length<500&&
   doc.nodes.some(n=>n.name==='Head sculpt')&&doc.materials?.some(m=>m.extras?.formaPortrait==='skin-v1')&&
   (!doc.images?.length||doc.images.length===3&&doc.images.every(i=>Number.isInteger(i.bufferView)&&i.mimeType==='image/png'&&!i.uri)))
  folder=await mkdtemp(join(tmpdir(),'forma-portrait-'))
  await writeFile(join(folder,'source.glb'),bytes,{flag:'wx'})
  const importKey=createHash('sha256').update(query.get('project')).digest('hex').slice(0,24)
  await writeFile(join(folder,'import-key.txt'),importKey,{flag:'wx'})
  const result=await rig(folder,{height,shoulders,build,hair})
  ensure(await pack(exe,folder,result.hair),'Blender could not build the character. Check Blender 5.2 and the saved Portrait.')
  const zip=await readFile(join(folder,'Portrait.zip'))
  await current()
  return zip
 }catch(error){
  if(error.status)throw error
  ensure(false,'Could not prepare the Unreal character. Check the saved Portrait and available disk space.')
 }finally{
  working=false
  if(folder)await rm(folder,{recursive:true,force:true,maxRetries:3}).catch(()=>{})
 }
}
