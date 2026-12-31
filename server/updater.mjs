// Downloads a newer release and hands it to its own setup program, only when
// the user asks. Every address and file name comes from this file and from a
// manifest signed with the release key. Nothing is taken from the editor, a
// connected app or GitHub's own description of the release.
import {spawn as start} from 'node:child_process'
import {once} from 'node:events'
import {createHash,createPublicKey,verify} from 'node:crypto'
import {createReadStream,createWriteStream,lstatSync,mkdirSync,readdirSync,readFileSync,renameSync,unlinkSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {installed,newerVersion} from './updates.mjs'
import {managed} from './runtime.mjs'

// The matching private key is kept by bdibranding LLC, outside the repository.
export const releaseKey='MCowBQYDK2VwAyEA+jVTDplFjFGvbojWUJky0DfObsSaONdSD0X8MTujR4s='
const DOWNLOAD='https://github.com/bdibranding-LLC/Forma3D/releases/download/'
// GitHub redirects a release file to its storage. Follow it nowhere else.
const storage=new Set(['objects.githubusercontent.com','release-assets.githubusercontent.com'])
const LARGEST=512*1024*1024
const staged=/^(?:update\.json(?:\.sig)?|Forma3D-Setup-\d+\.\d+\.\d+-[a-f0-9]{7}-x64\.exe(?:\.part)?)$/
const refuse=(message,status=409)=>Object.assign(Error(message),{status})

export function readManifest(text,signature,{key=releaseKey,current=installed}={}){
 const mark=Buffer.from(String(signature).trim(),'base64')
 let signed=false
 try{signed=mark.length===64&&verify(null,text,createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'spki'}),mark)}catch{}
 if(!signed)throw refuse('This update is not signed by bdibranding LLC. Nothing was installed.',502)
 const {product,platform,version,build,file,size,sha256}=JSON.parse(text)
 if(product!=='Forma3D'||platform!=='win32-x64'||!/^\d+\.\d+\.\d+$/.test(version)||!/^[a-f0-9]{7}$/.test(build)||
    file!=='Forma3D-Setup-'+version+'-'+build+'-x64.exe'||!Number.isSafeInteger(size)||size<1024*1024||size>LARGEST||
    !/^[a-f0-9]{64}$/.test(sha256))throw refuse('The update description is not valid.',502)
 if(!newerVersion(version,current))throw refuse('This update is not newer than the installed version.')
 return {version,build,file,size,sha256}
}

async function get(fetcher,url,wait){
 let target=url
 for(let hop=0;hop<4;hop++){
  const response=await fetcher(target,{redirect:'manual',signal:AbortSignal.timeout(wait),headers:{'User-Agent':'Forma3D'}})
  if(response.status>=300&&response.status<400){
   const next=new URL(response.headers.get('location')??'',target)
   if(next.protocol!=='https:'||!storage.has(next.hostname))break
   target=next.href
   continue
  }
  if(response.ok&&response.body)return response
  break
 }
 throw refuse('Could not download the update from GitHub.',502)
}
async function small(fetcher,url){
 const parts=[]
 let length=0
 for await(const part of (await get(fetcher,url,15000)).body){
  if((length+=part.length)>4096)throw refuse('The update description is not valid.',502)
  parts.push(part)
 }
 return Buffer.concat(parts)
}
function hashFile(path){
 return new Promise((done,fail)=>{
  const hash=createHash('sha256')
  createReadStream(path).on('data',part=>hash.update(part)).on('error',fail).on('end',()=>done(hash.digest('hex')))
 })
}

// Only the copy that setup placed in its usual folder updates itself. A source
// checkout and a copy in another folder keep the download link.
export function selfUpdating(root,env=process.env,platform=process.platform,arch=process.arch){
 return platform==='win32'&&arch==='x64'&&!!env.LOCALAPPDATA&&
  resolve(root).toLowerCase()===join(env.LOCALAPPDATA,'Forma3D').toLowerCase()&&!!managed(resolve(root))
}

export function createUpdater({check,root,fetcher=fetch,current=installed,key=releaseKey,spawn=start,
 capable=selfUpdating(root),folder=resolve(root)+' Update'}){
 let phase='idle',release=null,received=0,error=null,job=null,restored=null,starting=false
 const state=()=>({capable,phase,...(release?{version:release.version,size:release.size,received}:{}),...(error?{error}:{})})
 const entry=path=>lstatSync(path,{throwIfNoEntry:false})
 function files(){
  const info=entry(folder)
  if(!info)return []
  if(!info.isDirectory())throw refuse('Expected an ordinary folder at '+folder)
  return readdirSync(folder).filter(name=>staged.test(name)&&entry(join(folder,name))?.isFile())
 }
 function clear(){
  for(const name of files())try{unlinkSync(join(folder,name))}catch{}
 }
 async function verified(){
  const found=readManifest(readFileSync(join(folder,'update.json')),readFileSync(join(folder,'update.json.sig'),'utf8'),{key,current})
  const path=join(folder,found.file),info=entry(path)
  if(!info?.isFile()||info.size!==found.size||await hashFile(path)!==found.sha256)throw refuse('The downloaded update is damaged.',502)
  return {...found,path}
 }
 // A download finished in an earlier session is still ready. Anything else
 // left behind, including the installer of the version now running, goes.
 async function restore(){
  if(!capable)return
  try{
   if(!files().includes('update.json'))return clear()
   release=await verified()
   received=release.size
   phase='ready'
  }catch{try{clear()}catch{}}
 }
 const ready=()=>restored??=restore()
 async function fetchRelease(preferences){
  const {latest,newer,install}=await check(preferences)
  if(!newer||!install)throw refuse('No update is available to install here.')
  const base=DOWNLOAD+'v'+latest+'/'
  const text=await small(fetcher,base+'update.json'),signature=(await small(fetcher,base+'update.json.sig')).toString()
  const found=readManifest(text,signature,{key,current})
  if(found.version!==latest)throw refuse('The update description is not valid.',502)
  release={...found,path:join(folder,found.file)}
  received=0
  mkdirSync(folder,{recursive:true})
  clear()
  const part=release.path+'.part',hash=createHash('sha256'),out=createWriteStream(part,{flags:'wx'})
  try{
   const response=await get(fetcher,base+found.file,30*60*1000)
   for await(const chunk of response.body){
    if((received+=chunk.length)>found.size)throw refuse('The downloaded update is damaged.',502)
    hash.update(chunk)
    // once() removes its error listener again, so a long download adds none.
    if(!out.write(chunk))await once(out,'drain')
   }
   await new Promise((done,fail)=>{out.once('error',fail);out.end(done)})
   if(received!==found.size||hash.digest('hex')!==found.sha256)throw refuse('The downloaded update is damaged.',502)
   renameSync(part,release.path)
   // Keep the signed description so a restart can check the file again.
   writeFileSync(join(folder,'update.json'),text)
   writeFileSync(join(folder,'update.json.sig'),signature)
  }catch(problem){
   out.destroy()
   await new Promise(done=>out.closed?done():out.once('close',done))
   clear()
   throw problem
  }
 }
 return {
  async state(){await ready();return state()},
  // Resolves when no download is running. Used by tests and before closing.
  async idle(){await ready();await job},
  async download(preferences){
   if(preferences.updateCheck!==true)throw refuse('Turn on Check for updates in Settings first.',403)
   if(!capable)throw refuse('Download this update from the releases page.')
   await ready()
   if(phase==='idle'||phase==='error'){
    phase='downloading';error=null;release=null;received=0
    job=fetchRelease(preferences).then(()=>{phase='ready'},problem=>{
     phase='error';release=null
     error=problem.status?problem.message:problem.name==='TimeoutError'?'The download took too long. Try again.':
      problem.code==='ENOSPC'?'There is not enough free disk space for the update.':'Could not download the update from GitHub.'
    })
   }
   return state()
  },
  // Starts setup in its update mode. The caller then closes Forma3D; setup
  // waits for that, replaces the files, verifies them and reopens the editor.
  async install({busy,tab=false}={}){
   await ready()
   if(starting)throw refuse('An update is already starting in another Forma3D window.')
   if(!capable||phase!=='ready')throw refuse('Download the update first.')
   if(busy)throw refuse('Wait for running exports and other tasks to finish, then update.')
   // Reserve the handoff before the asynchronous file check. A second
   // window can still see a ready download while verification is running.
   starting=true
   try{
    try{release=await verified()}catch(problem){
     phase='idle';release=null
     try{clear()}catch{}
     throw problem
    }
    await new Promise((done,fail)=>{
     const child=spawn(release.path,['/UPDATE',...(tab?['/TAB']:[])],{detached:true,stdio:'ignore',cwd:folder})
     child.once('error',()=>fail(refuse('Windows could not start the update. Run the installer from the releases page.',500)))
     child.once('spawn',()=>{child.unref();done()})
    })
    phase='installing'
    return state()
   }finally{starting=false}
  }
 }
}
