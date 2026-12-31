import {spawn} from 'node:child_process'
import {dirname,delimiter,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'

// The installer places this file next to server/. Source checkouts call it
// from tools/. Resolve imports here so shortcuts work from any directory.
const installed=!import.meta.url.endsWith('/tools/launch.mjs')
// Windows passes the project file the user double-clicked.
const named=process.argv.slice(2).find(arg=>!arg.startsWith('--'))
const file=named?resolve(named):undefined
// Setup reopens the editor with this after an update the user asked for.
const updated=process.argv.includes('--updated')
const root=new URL(installed?'./':'../',import.meta.url)
process.chdir(fileURLToPath(root))
process.env.PATH=dirname(process.execPath)+delimiter+(process.env.PATH||'')
const {formaPort}=await import(new URL('server/runtime.mjs',root))
const {createApp}=await import(new URL('server/app.mjs',root))
const check=process.argv.includes('--verify')
const reopen=check?null:await import(new URL('server/reopen.mjs',root))
// On Windows the editor opens in its own window when Edge or Chrome is
// installed. The visible launcher starts a hidden copy of itself with
// --window, relays what it reports and exits. The hidden copy serves the
// editor until the last window closes. --tab keeps the console and a tab.
const tab=check||process.argv.includes('--tab')||process.env.FORMA_WINDOW==='0'
const shell=tab?null:await import(new URL('server/shell.mjs',root))
const browser=shell?.findBrowser()
const profile=browser&&shell.windowProfile(fileURLToPath(root))
const windowed=!!profile
const hidden=windowed&&process.argv.includes('--window')
const tell=(message,then)=>{
 if(hidden&&process.connected)process.send(message,then)
 else then?.()
}
const say=text=>{
 console.log(text)
 tell({out:text})
}
const host='127.0.0.1'
const url=port=>'http://'+host+':'+port+'/'

async function healthy(base,headers){
 const result=await fetch(base+'api/health',{headers,redirect:'error',signal:AbortSignal.timeout(4000)})
 if(!result.ok)throw Error('Could not start Forma3D.')
 const info=await result.json()
 if(!info.ok||info.app!=='Forma'||!info.sceneMode)throw Error('The local port belongs to another application.')
 return info
}
function fail(err){
 const text='Forma3D could not open. '+err.message
 console.error(text)
 process.exitCode=1
 if(hidden)return tell({err:text,done:1},()=>process.exit(1))
 if(installed&&!check)setTimeout(()=>{},12000)
}
// A shortcut starts the launcher minimised, so show failures in a dialog.
function alert(text){
 const powershell=process.env.SystemRoot+'\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
 const child=spawn(powershell,['-NoProfile','-NonInteractive','-Command',
  "Add-Type -AssemblyName PresentationFramework; [void][System.Windows.MessageBox]::Show([Console]::In.ReadToEnd(),'Forma3D')"
 ],{stdio:['pipe','ignore','ignore'],windowsHide:true})
 child.once('error',()=>setTimeout(()=>{},12000))
 child.stdin.on('error',()=>{})
 child.stdin.end(text)
}
function handOff(){
 const child=spawn(process.execPath,[fileURLToPath(import.meta.url),'--window',...(updated?['--updated']:[]),...(file?[file]:[])],
  {detached:true,windowsHide:true,stdio:['ignore','ignore','ignore','ipc']})
 let settled=false,problem=''
 function settle(code){
  if(settled)return
  settled=true
  process.exitCode=code
  if(child.connected)child.disconnect()
  child.unref()
  if(code&&installed)alert(problem||'Forma3D could not open.')
 }
 child.on('message',message=>{
  if(message.out)console.log(message.out)
  if(message.err){
   problem=message.err
   console.error(message.err)
  }
  if('done' in message)settle(message.done)
 })
 child.once('error',()=>settle(1))
 child.once('exit',()=>settle(1))
}
function launch(){
 const port=check&&process.env.FORMA_PORT===undefined?0:formaPort()
 const app=createApp()
 app.warm?.()
 app.once('error',async err=>{
  if(check||err.code!=='EADDRINUSE')return fail(err)
  if(await reopen.requestReopen(port,undefined,undefined,file)){
   say('Opening the running copy of Forma3D again.')
   return tell({done:0},()=>{if(hidden)process.exit(0)})
  }
  fail(new Error('Port '+port+' is in use. If Forma3D is running, close it and try again.'))
 })
 app.listen(port,host,async()=>{
  try{
   const base=url(app.address().port)
   const info=await healthy(base,app.access.editorHeaders())
   if(check){
    const response=await fetch(base)
    if(!response.ok||!(await response.text()).includes('id="root"'))throw Error('Missing editor page.')
    console.log('Forma3D verified',base,info.app,info.preferences.localOnly,info.assets)
    app.close()
    return
   }
   process.title='Forma3D'
   // Setup waits for this process to end before it replaces the files.
   app.updated=updated
   if(installed)app.update={tab:!hidden,quit(){
    setTimeout(()=>process.exit(0),3000).unref()
    app.close(()=>process.exit(0))
    app.closeAllConnections?.()
   }}
   if(file)app.offer?.(file)
   if(hidden){
    const open=closed=>shell.openWindow(app.access.launchUrl(),{browser,profile,closed})
    open(()=>{
     // Let requests in flight finish, but never linger without a window.
     setTimeout(()=>process.exit(0),3000).unref()
     app.close(()=>process.exit(0))
     app.closeIdleConnections?.()
    })
    reopen.listenForReopen(app,(_,again)=>{if(again)app.offer?.(again);open()})
    say('Forma3D is open in its own window. Close that window to stop Forma3D.')
    return tell({done:0})
   }
   console.log('Keep this window open while editing. Press Enter to reopen the editor. Close it to stop Forma3D.')
   reopen.listenForReopen(app,(_,again)=>{if(again)app.offer?.(again);reopen.openEditor(app)})
   reopen.openEditor(app)
   if(process.stdin.isTTY)process.stdin.on('data',()=>reopen.openEditor(app))
  }catch(e){app.close();fail(e)}
 })
}
try{windowed&&!hidden?handOff():launch()}catch(e){fail(e)}
