import {dirname,delimiter} from 'node:path'
import {fileURLToPath} from 'node:url'

// The installer places this file next to server/. Source checkouts call it
// from tools/. Resolve imports here so shortcuts work from any directory.
const installed=!import.meta.url.endsWith('/tools/launch.mjs')
const root=new URL(installed?'./':'../',import.meta.url)
process.chdir(fileURLToPath(root))
process.env.PATH=dirname(process.execPath)+delimiter+(process.env.PATH||'')
const {formaPort}=await import(new URL('server/runtime.mjs',root))
const {createApp}=await import(new URL('server/app.mjs',root))
const check=process.argv.includes('--verify')
const reopen=check?null:await import(new URL('server/reopen.mjs',root))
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
 console.error('Forma3D could not open. '+err.message)
 process.exitCode=1
 if(installed&&!check)setTimeout(()=>{},12000)
}
function launch(){
 const port=check&&process.env.FORMA_PORT===undefined?0:formaPort()
 const app=createApp()
 app.warm?.()
 app.once('error',async err=>{
  if(check||err.code!=='EADDRINUSE')return fail(err)
  if(await reopen.requestReopen(port)){
   console.log('Opening a new tab in the running copy of Forma3D.')
   return
  }
  fail(new Error('Port '+port+' is in use. If Forma3D is running, press Enter in its terminal to open a new tab.'))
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
   console.log('Keep this window open while editing. Press Enter to reopen the editor. Close it to stop Forma3D.')
   reopen.listenForReopen(app,reopen.openEditor)
   reopen.openEditor(app)
   if(process.stdin.isTTY)process.stdin.on('data',()=>reopen.openEditor(app))
  }catch(e){app.close();fail(e)}
 })
}
try{launch()}catch(e){fail(e)}
