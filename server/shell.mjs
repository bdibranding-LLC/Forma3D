import {spawn as start} from 'node:child_process'
import {createHash} from 'node:crypto'
import {existsSync,mkdirSync} from 'node:fs'
import {join} from 'node:path'

// Forma3D can show the editor in its own window: a Chromium app window with
// no tabs or address bar. Edge ships with Windows, so nothing is installed.
const browsers=[
 ['ProgramFiles(x86)','Microsoft','Edge','Application','msedge.exe'],
 ['ProgramFiles','Microsoft','Edge','Application','msedge.exe'],
 ['ProgramFiles','Google','Chrome','Application','chrome.exe'],
 ['ProgramFiles(x86)','Google','Chrome','Application','chrome.exe'],
 ['LOCALAPPDATA','Google','Chrome','Application','chrome.exe']
]

export function findBrowser(env=process.env,exists=existsSync,platform=process.platform){
 if(platform!=='win32')return null
 for(const [base,...rest] of browsers){
  if(!env[base])continue
  const path=join(env[base],...rest)
  if(exists(path))return path
 }
 return null
}

// The window keeps its own browser profile so that closing its last window
// ends the browser process, which tells the launcher to stop the server.
// One folder per install keeps a source checkout apart from an installed copy.
export function windowProfile(root,env=process.env){
 if(!env.LOCALAPPDATA)return null
 const id=createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0,16)
 return join(env.LOCALAPPDATA,'Forma3D Window',id)
}

export function windowArgs(link,profile){
 // An editor wants the room: start maximised rather than at the small default.
 return ['--app='+link,'--user-data-dir='+profile,'--no-first-run','--no-default-browser-check','--start-maximized']
}

// Calls closed() once after the last editor window has gone. A later window
// joins the running browser, so only the first process shows when they end.
export function openWindow(link,{browser,profile,closed,spawn=start,exists=existsSync,every=2000,quick=5000}){
 mkdirSync(profile,{recursive:true})
 const began=Date.now()
 const child=spawn(browser,windowArgs(link,profile),{stdio:'ignore',windowsHide:false})
 if(!closed)return child
 let done=false
 const finish=()=>{if(!done){done=true;closed()}}
 child.once('error',finish)
 child.once('exit',()=>{
  // A window left over from an earlier run takes the request and this
  // process ends at once. The browser holds this file open while it runs.
  const lock=join(profile,'lockfile')
  if(Date.now()-began>=quick||!exists(lock))return finish()
  const timer=setInterval(()=>{
   if(exists(lock))return
   clearInterval(timer)
   finish()
  },every)
 })
 return child
}
