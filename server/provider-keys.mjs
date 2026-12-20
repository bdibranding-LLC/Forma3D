import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {lstat,mkdir,readFile,rename,unlink,writeFile} from 'node:fs/promises'
import {join} from 'node:path'

const variables={meshy:'MESHY_API_KEY',tripo:'TRIPO_API_KEY'}
function fail(message){throw Object.assign(Error(message),{status:400})}
function validKey(value){
 if(typeof value!=='string'||!/^[!-~]{8,512}$/.test(value.trim()))
  fail('Enter an API key of 8–512 characters without spaces.')
 return value.trim()
}

// Keep keys out of command lines, shell history and PowerShell source. Binding
// each blob to its provider also prevents swapped files from routing a key to
// the wrong service. Only the user's Windows account can unprotect the bytes.
const script=`
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.Security
$mode=[Console]::ReadLine()
$entropy=[Text.Encoding]::UTF8.GetBytes([Console]::ReadLine())
$bytes=[Convert]::FromBase64String([Console]::ReadLine())
$scope=[Security.Cryptography.DataProtectionScope]::CurrentUser
if ($mode -eq 'save') {
  $result=[Security.Cryptography.ProtectedData]::Protect($bytes,$entropy,$scope)
} else {
  $result=[Security.Cryptography.ProtectedData]::Unprotect($bytes,$entropy,$scope)
}
[Console]::Write([Convert]::ToBase64String($result))
`
async function dpapi(mode,provider,bytes){
 if(process.platform!=='win32')fail('Remembering an API key requires Windows. Use a session key instead.')
 const system=process.env.SystemRoot||'C:\\Windows'
 const exe=join(system,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const output=await new Promise(resolve=>{
  const child=execFile(exe,['-NoLogo','-NoProfile','-NonInteractive','-Command',script],{
   windowsHide:true,timeout:15000,maxBuffer:32768,env:{SystemRoot:system,windir:system}
  },(error,stdout)=>resolve(error?null:stdout))
  child.stdin.on('error',()=>resolve(null))
  child.stdin.end(mode+'\nForma.v1.'+provider+'\n'+bytes.toString('base64')+'\n')
 })
 if(!output)fail(mode==='save'?'Windows could not protect the key. Try a session key instead.':
  'Windows could not open this saved key. Re-enter it under your Windows account.')
 return Buffer.from(output,'base64')
}

async function savedFile(file){
 try{
  const info=await lstat(file)
  if(!info.isFile())fail('The API key location is unavailable.')
  return info
 }catch(error){
  if(error.code==='ENOENT')return null
  throw error
 }
}

export function createKeyStore(base,env=process.env){
 const session=new Map()
 const file=provider=>join(base,provider+'.dpapi')
 const override=provider=>env[variables[provider]]
 let queue=Promise.resolve()
 function serialized(operation){
  const result=queue.then(operation).catch(error=>{
   if(error.status===400)throw error
   fail('Could not access local API key storage. Check folder permissions.')
  })
  // Neither a failed write nor the result of a read should stay on the queue.
  queue=result.then(()=>{},()=>{})
  return result
 }
 function check(provider,write=false){
  if(typeof provider!=='string'||!Object.hasOwn(variables,provider))fail('Choose Meshy or Tripo3D.')
  if(write&&override(provider))fail('This key is managed by '+variables[provider]+'. Change the environment and restart Forma.')
 }
 async function clear(provider){
  if(await savedFile(file(provider)))await unlink(file(provider))
  session.delete(provider)
 }
 return {
  status:()=>serialized(async()=>{
   const result={}
   for(const p of Object.keys(variables)){
    result[p]=override(p)?'environment':session.has(p)?'session':await savedFile(file(p))?'saved':null
   }
   return result
  }),
  get:provider=>serialized(async()=>{
   check(provider)
   if(override(provider))return validKey(override(provider))
   if(session.has(provider))return session.get(provider)
   const info=await savedFile(file(provider))
   if(!info)return null
   if(!info.size||info.size>16384)fail('The saved key is damaged. Remove or replace it.')
   const bytes=await dpapi('open',provider,await readFile(file(provider)))
   return validKey(bytes.toString('utf8'))
  }),
  set:(provider,key,remember=false)=>serialized(async()=>{
   check(provider,true)
   const value=validKey(key)
   if(typeof remember!=='boolean')fail('Choose whether to remember the API key.')
   if(!remember){
    // A session-only replacement must not bring back an older key on restart.
    await clear(provider)
    session.set(provider,value)
    return
   }
   const encrypted=await dpapi('save',provider,Buffer.from(value))
   await mkdir(base,{recursive:true})
   const target=file(provider),tmp=target+'.'+randomUUID()+'.tmp'
   try{
    await writeFile(tmp,encrypted,{flag:'wx',mode:0o600,flush:true})
    await rename(tmp,target)
   }catch(error){
    await unlink(tmp).catch(()=>{})
    throw error
   }
   session.delete(provider)
  }),
  remove:provider=>serialized(async()=>{
   check(provider,true)
   await clear(provider)
  })
 }
}
