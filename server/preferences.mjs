import {readFileSync,existsSync,statSync,realpathSync,lstatSync} from 'node:fs'
import {mkdir,rename,writeFile,unlink,readdir,readFile,access,constants,lstat} from 'node:fs/promises'
import {join,resolve,isAbsolute,dirname,relative,sep} from 'node:path'
import {randomUUID,createHash} from 'node:crypto'
import {preferenceDefaults as defaults} from '../src/preferenceDefaults.js'
import {createWorkspaceStore} from './workspace.mjs'
import {studioLibrary,defaultBlenderPath,blenderExecutable,blenderInstallations,testBlender,isLocalPath,localVolume,longPath} from './studio.mjs'
import {profileNames,validProfiles} from '../src/gameProfiles.js'
import {validCleanupProfiles} from '../src/cleanupProfiles.js'
import {languages} from '../src/languages.js'
import {requireTrackingFolder} from './tracking.mjs'

const root=longPath(resolve(import.meta.dirname,'..'))
const options={
 theme:['dark','light','system'], language:Object.keys(languages), saveDelay:[160,1000,5000,15000,30000],
 retention:[5,10,30,60,100], quality:['auto','low','high'], fps:[0,30,60],
 exportFormat:['blend','png','zip','game'], renderQuality:['preview','final'],gameProfile:Object.keys(profileNames),
 naming:['character','date','custom'], integrations:['enabled','read','off']
}
const paths=['blenderPath','projectPath','exportPath','libraryPath','handoffPath','trackingPath']
function requireSetting(ok,message,status=400){
 if(!ok)throw Object.assign(new Error(message),{status})
}
const text=v=>typeof v==='string'&&!/[\u0000-\u001f]/.test(v)
function localPath(v){
 return text(v)&&v.length<1024&&(!v||isLocalPath(v))
}
function validate(input){
 requireSetting(input&&typeof input==='object'&&!Array.isArray(input)&&Object.keys(input).every(k=>Object.hasOwn(defaults,k)),'Unknown settings.')
 const p={...defaults,...input}
 requireSetting(validProfiles(p.gameProfiles),'Check the game export profiles.')
 requireSetting(validCleanupProfiles(p.cleanupProfiles),'Check model cleanup heights, triangle budgets and texture limits.')
 // Upgrades inherit the prior cleanup choice once. Each switch then stands alone.
 p.cleanupProfiles=Object.fromEntries(Object.entries(p.cleanupProfiles).map(([id,profile])=>
  [id,{imports:profile.enabled,...profile}]))
 for(const [key,allowed] of Object.entries(options))requireSetting(allowed.includes(p[key]),'Unsupported '+key+' option.')
 for(const field of paths)requireSetting(localPath(p[field]),'Choose an absolute local path for '+field+'.')
 requireSetting(!/[{}#]/.test(p.exportPath),'Choose a folder without Blender frame or template characters (#, {, }).')
 for(const key of ['localOnly','shadows','antialias','frameStats','updateCheck','webgpu'])requireSetting(typeof p[key]==='boolean','Check '+key+'.')
 requireSetting(text(p.device)&&/^(auto|cpu|(OPTIX|CUDA|HIP|METAL|ONEAPI):[a-f0-9]{16})$/.test(p.device),'Unknown render device.')
 requireSetting(text(p.startup)&&p.startup.trim().length>0&&p.startup.length<=128,'Select a startup project.')
 requireSetting(text(p.prefix)&&p.prefix.length<=40&&!/[<>:"/\\|?*{}#]/.test(p.prefix)&&(p.naming!=='custom'||p.prefix.trim()),'Enter a filename prefix of up to 40 characters without path symbols.')
 return p
}
function inside(folder,file){
 const p=relative(folder,file)
 return !p||p!=='..'&&!p.startsWith('..'+sep)&&!isAbsolute(p)
}
function folder(value){
 requireSetting(localVolume(value)&&existsSync(value)&&statSync(value).isDirectory(),'Choose an existing local folder.')
 value=longPath(value)
 const dir=realpathSync.native(value)
 requireSetting(localPath(dir)&&dirname(dir)!==dir&&!relative(dir,value),'Choose a local subfolder without links or junctions.')
 requireSetting(!dir.split(sep).some(part=>part.toLowerCase()==='.git'),'Choose a folder outside Git metadata.')
 requireSetting(!['.git','.github','public','dist','src','studio','node_modules','server','tools','worker','backups','examples','tests','docs','blender'].some(f=>inside(join(root,f),dir))&&relative(dir,root),'Choose a folder outside application and library files.')
 return dir
}
function checkWorkspaceFiles(dir){
 for(const name of ['workspace.json','workspace.json.bak','assets','revisions','jobs','generation']){
  const entry=lstatSync(join(dir,name),{throwIfNoEntry:false})
  if(entry)requireSetting(name.startsWith('workspace.')?entry.isFile():entry.isDirectory(),'Use a workspace with ordinary files and folders, without links or junctions.')
 }
}
async function writable(path){
 try{await access(path,constants.W_OK)}catch{requireSetting(false,'The selected folder is not writable.')}
}
async function checkProject(dir){
 await writable(dir)
 const items=await readdir(dir)
 if(items.length){
  requireSetting(items.includes('workspace.json'),'Use an empty folder or an existing Forma workspace.')
  try{await createWorkspaceStore(dir).read()}catch{requireSetting(false,'This folder does not contain a readable Forma workspace.')}
 }
}

const jobId=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
async function records(dir,jobs,clear=false){
 let count=0,bytes=0
 const folder=join(dir,'jobs')
 if(!existsSync(folder)||(await lstat(folder)).isSymbolicLink())return {count,bytes}
 for(const entry of await readdir(folder,{withFileTypes:true})){
  const id=entry.name
  if(!entry.isDirectory()||!jobId.test(id)||['queued','running'].includes(jobs.get(id)?.status))continue
  // Retain outputs, user media, workspace history and unknown scratch files.
  const file=join(folder,id,'job.json')
  let size
  try{
   const info=await lstat(file)
   if(!info.isFile()||info.size>4*1024*1024)continue
   const job=JSON.parse(await readFile(file,'utf8'))
   if(!['import','brandon'].includes(job?.source)||!Array.isArray(job.parts)||typeof job.output!=='string'||
      !['.blend','.png'].some(ext=>job.output.endsWith('-'+id.slice(0,8)+ext)))continue
   size=info.size
  }catch{continue}
  if(clear)await unlink(file)
  count++;bytes+=size
 }
 return {count,bytes}
}

export function createPreferences(base,jobs,{exports:defaultExports=join(root,'exports'),legacy=false}={}){
 const file=join(base,'settings.json')
 let issue='',saved={preferences:defaults,revision:null}
 if(existsSync(file)){
  try{
   const parsed=JSON.parse(readFileSync(file,'utf8'))
   requireSetting(typeof parsed.revision==='string','Missing settings revision.')
   saved={revision:parsed.revision,preferences:validate(parsed.preferences),
    gpuName:text(parsed.gpuName)?parsed.gpuName.slice(0,160):''}
  }catch{issue='The settings file is invalid. Review the defaults and save to repair it.'}
 }
 function runtime(p,revision,library=studioLibrary(p.libraryPath)){
  const data=p.projectPath?folder(p.projectPath):base
  if(p.projectPath)checkWorkspaceFiles(data)
  const exports=p.exportPath?folder(p.exportPath):defaultExports
  if(p.libraryPath){
   for(const area of ['public','dist','studio']){
    const assets=join(library.summary.path,area)
    requireSetting(!inside(assets,data)&&!inside(assets,exports),'Keep project and export folders outside the asset library files.')
   }
  }
  const handoff=p.handoffPath||join(exports,'Handoff')
  return {preferences:p,revision,data,exports,handoff,library,jobSession:randomUUID(),workspace:createWorkspaceStore(data,p.retention),
   scope:createHash('sha256').update(JSON.stringify([data,p.libraryPath])).digest('hex')}
 }
 let current
 try{
  current=runtime(saved.preferences,saved.revision)
  current.gpuName=saved.gpuName
  if(issue)current.blocked=issue
 }
 catch(error){
  // A disconnected drive must never silently switch the user to another project.
  current={...runtime(defaults,saved.revision),preferences:saved.preferences,blocked:error.message}
 }
 const stale='Another window changed the settings. Reopen Settings before saving.'
 let updating=false,lastProbe=null
 function checkRevision(input){
  requireSetting(input?.revision===current.revision&&!updating,stale,409)
 }
 async function describe(){
  const {data,exports,preferences,revision,library,blocked}=current
  return {preferences,revision,issue:blocked||issue,defaults,picker:process.platform==='win32',legacy,blenderInstallations:blenderInstallations(),
   paths:{data,exports,handoff:current.handoff,defaultHandoff:join(exports,'Handoff'),defaultData:base,defaultExports,defaultLibrary:root,defaultBlender:defaultBlenderPath},
   blender:!!blenderExecutable(preferences.blenderPath),gpuName:current.gpuName,library:library.summary,
   cache:blocked?{count:0,bytes:0}:await records(data,jobs)}
 }
 // An unplugged handoff drive must never prevent opening the workspace.
 async function handoffDirectory(state,create=false){
  const {handoff,data,exports,preferences:p}=state
  const validateDir=dir=>{
   requireSetting(!inside(data,dir)&&!inside(base,dir),'Choose a handoff folder outside your project data.')
   if(p.libraryPath)for(const name of ['public','dist','studio']){
    requireSetting(!inside(join(state.library.summary.path,name),dir),'Choose a handoff folder outside asset packages.')
   }
  }
  if(!p.handoffPath){
   validateDir(handoff)
   if(!create)return
   if(!p.exportPath)await mkdir(exports,{recursive:true})
   folder(exports)
   try{await mkdir(handoff)}catch(e){if(e.code!=='EEXIST')throw e}
  }
  const dir=folder(handoff)
  validateDir(dir)
  await writable(dir)
  return dir
 }
 async function probe(path){
  requireSetting(localPath(path),'Choose the local Blender executable.')
  const result=await testBlender(path)
  lastProbe={path,result}
  return result
 }
 async function update(input){
  checkRevision(input)
  updating=true
  try{
   const p=validate(input.preferences),old=current.preferences
   if(p.trackingPath&&p.trackingPath!==old.trackingPath)requireTrackingFolder(p.trackingPath)
   let gpuName=current.gpuName
   if(p.blenderPath!==old.blenderPath||p.device!==old.device){
    gpuName=''
    if(p.blenderPath)requireSetting(blenderExecutable(p.blenderPath),'Choose a trusted Blender 5.2 installation.')
    if(!['auto','cpu'].includes(p.device)){
     const result=lastProbe?.path===p.blenderPath?lastProbe.result:await probe(p.blenderPath)
     const device=result.devices.find(d=>d.id===p.device)
     requireSetting(device,'Test Blender and choose an available device.')
     gpuName=device.name+' · '+device.backend
    }
   }
   const rescan=current.blocked||input.refreshLibrary===true||p.libraryPath!==old.libraryPath
   const next=runtime(p,randomUUID(),rescan?undefined:current.library)
   next.gpuName=gpuName
   const reload=!!rescan||next.scope!==current.scope
   if(reload)requireSetting(![...jobs.values()].some(j=>['queued','running'].includes(j.status)),'Wait for active Blender jobs before switching folders.',409)
   if(p.projectPath!==old.projectPath||current.blocked){
    if(p.projectPath)await checkProject(next.data)
    // A pinned ID belongs to the old workspace. Keep global startup modes.
    if(!['choose','last'].includes(p.startup))p.startup=defaults.startup
   }
   if(p.exportPath)await writable(next.exports)
   if(p.handoffPath!==old.handoffPath||p.projectPath!==old.projectPath||p.libraryPath!==old.libraryPath||p.exportPath!==old.exportPath)
    await handoffDirectory(next)
   if(p.libraryPath&&p.libraryPath!==old.libraryPath)requireSetting(Object.values(next.library.assets).some(Boolean),'No supported asset packages found in this folder.')
   await mkdir(base,{recursive:true})
   const temp=file+'.'+next.revision+'.tmp'
   if(issue)await writeFile(file+'.'+next.revision+'.bak',await readFile(file),{flag:'wx'})
   try{
    await writeFile(temp,JSON.stringify({revision:next.revision,preferences:p,gpuName},null,2)+'\n',{flag:'wx',flush:true})
    await rename(temp,file)
   }catch(error){await unlink(temp).catch(()=>{});throw error}
   if(!reload)next.jobSession=current.jobSession
   current=next
   if(reload)jobs.clear()
   issue=''
   return {revision:next.revision,preferences:p,reload}
  }finally{updating=false}
 }
 async function clean(input){
  checkRevision(input)
  requireSetting(!current.blocked,'Restore the workspace before clearing its cache.')
  return records(current.data,jobs,true)
 }
 return {get active(){return current},get updating(){return updating},describe,update,probe,clean,handoffDirectory}
}
