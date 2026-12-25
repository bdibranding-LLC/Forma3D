import {spawn} from 'node:child_process'
import {createHash,randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,rmdirSync,watch} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {setTimeout as delay} from 'node:timers/promises'

// The Windows launcher and the running server share only an empty request
// directory under the user's temp folder. Only the server opens the browser.
export function reopenFolder(port,root=import.meta.dirname){
 const install=createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0,24)
 return join(tmpdir(),'forma3d-reopen-'+install+'-'+port)
}

export function listenForReopen(app,open,folder=reopenFolder(app.address().port)){
 let watcher
 const unavailable=()=>console.warn('Use Enter in this terminal to reopen Forma3D.')
 try{
  mkdirSync(folder,{recursive:true,mode:0o700})
  watcher=watch(folder,{persistent:false},(event,name)=>{
   if(event!=='rename'||!/^open-[0-9a-f-]{36}$/.test(name))return
   // Claim once, even if Windows delivers multiple notifications.
   try{rmdirSync(join(folder,name))}catch{return}
   open(app)
  })
 }catch{return unavailable()}
 watcher.on('error',()=>{watcher.close();unavailable()})
 app.once('close',()=>watcher.close())
}

export async function requestReopen(port,folder=reopenFolder(port),timeout=2000){
 const request=join(folder,'open-'+randomUUID())
 try{mkdirSync(request)}catch{return false}
 const until=Date.now()+timeout
 while(Date.now()<until){
  await delay(50)
  if(!existsSync(request))return true
 }
 try{rmdirSync(request)}catch(err){return err.code==='ENOENT'}
 return false
}

export function openEditor(app){
 const link=app.access.launchUrl()
 console.log('Opening Forma3D.')
 if(process.stdout.isTTY)console.log('If needed, use this private one-time link within two minutes.\n'+link)
 // Let Windows dispatch HTTP to the default browser. Pass the URL as data,
 // separate from the command and the launcher's process arguments.
 const shell=join(process.env.SystemRoot,'System32','WindowsPowerShell','v1.0','powershell.exe')
 const child=spawn(shell,['-NoProfile','-NonInteractive','-Command',
  "$ErrorActionPreference='Stop'; Start-Process -FilePath ([Console]::ReadLine())"
 ],{stdio:['pipe','ignore','ignore'],windowsHide:true})
 const failed=()=>console.error('Browser launch failed. Press Enter or use the private link in this window.')
 child.once('error',failed)
 child.once('exit',code=>{if(code!==0)failed()})
 child.stdin.on('error',()=>{})
 child.stdin.end(link+'\n')
}
