import {say,translator} from './locale.js'
import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {api} from './storage'
import {usePreferences} from './preferences.jsx'
import {version} from '../package.json'
import './updateNotice.css'

const releases='https://github.com/bdibranding-LLC/Forma3D/releases/latest'
const key='forma3d-update-dismissed'
const stored=name=>{try{return localStorage.getItem(name)}catch{return null}}
const store=(name,value)=>{try{value==null?localStorage.removeItem(name):localStorage.setItem(name,value)}catch{}}
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const megabytes=bytes=>Math.round(bytes/1048576)
const restartLock='forma3d-restart'
// The banner and Settings share one channel so a window never hears itself.
let peers=null

// Windows sharing this editor's origin and browser profile also share its
// server. Hold a shared lock for unsaved work, including failed saves. An
// install must get exclusive access immediately, never queue a later restart.
export function useRestartBlock(blocked){
 useLayoutEffect(()=>{
  if(!blocked||!navigator.locks)return
  let release
  const hold=new Promise(done=>{release=done})
  // A browser can expose Web Locks but deny storage access. A refused
  // exclusive request will still prevent setup in that browser.
  navigator.locks.request(restartLock,{mode:'shared'},()=>hold).catch(()=>{})
  return release
 },[blocked])
}

// Keep other clean windows from accepting edits during the final server
// check. Waiting for the exclusive lock to end also recovers if the window
// that started the update disappears without sending a reply.
function RestartDialog({handoff,tr,installing,listen}){
 const [peerInstalling,setPeerInstalling]=useState(false)
 useEffect(()=>{
  if(!listen||!navigator.locks||!window.BroadcastChannel)return
  const dialog=handoff.current
  const channel=new BroadcastChannel(restartLock)
  peers=channel
  let installed=false
  channel.onmessage=({data})=>{
   if(data==='installing'){
    installed=true
    setPeerInstalling(true)
    if(!dialog.open)dialog.showModal()
   }else if(data==='checking'&&!dialog.open){
    dialog.showModal()
    const resume=()=>{if(!installed)dialog.close()}
    navigator.locks.request(restartLock,{mode:'shared'},resume).catch(resume)
   }
  }
  return()=>{channel.close();peers=null}
 },[listen,handoff])
 return <dialog ref={handoff} onCancel={event=>{event.preventDefault();event.stopPropagation()}}>
  <div className="modalInner" role="status">{installing||peerInstalling?closing(tr):tr('Preparing the update…')}</div>
 </dialog>
}

function withRestartLock(start){
 if(!navigator.locks)return start()
 return navigator.locks.request(restartLock,{ifAvailable:true},lock=>{
  if(!lock)throw Error('Finish saving in another Forma3D window, then try again.')
  return start()
 })
}

// An installed Windows copy can download a signed release and hand it to
// setup, but only when the user presses Update and restart. Everywhere else
// the download stays the user's own step in their browser.
function useUpdater(tr,save,loading,dirty=false){
 const [local,setLocal]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(null)
 const reason=dirty?tr('Save or discard your settings before updating.'):
  loading?tr('Wait for the current task to finish before updating.'):
  save==='Saving…'?tr('Wait for your project to finish saving.'):
  save!=='Saved locally'?tr('Save your project before restarting.'):null
 const live=useRef(false),canRestart=useRef(false),handoff=useRef(null)
 // The click can be minutes old when a download finishes. Read the most
 // recent committed state, and drop the request if its view has closed.
 useLayoutEffect(()=>{
  live.current=true
  canRestart.current=!reason
  return()=>{live.current=false}
 },[reason])
 useEffect(()=>{
  api('updates/state','POST',{}).then(state=>{if(live.current)setLocal(state)}).catch(()=>{})
 },[])
 async function install(event){
  const owner=event.currentTarget.closest('dialog')
  setBusy(true);setError(null)
  try{
   let state=await api('updates/state','POST',{})
   if(!live.current)return
   if(state.phase!=='ready')state=await api('updates/download','POST',{})
   while(state.phase==='downloading'){
    if(!live.current)return
    setLocal(state)
    await wait(700)
    if(!live.current)return
    state=await api('updates/state','POST',{})
   }
   if(!live.current)return
   setLocal(state)
   if(state.phase!=='ready')throw Error(state.error||'Could not download the update from GitHub.')
   if(!canRestart.current)return
   await withRestartLock(async()=>{
    if(!live.current||!canRestart.current)return
    if([...document.querySelectorAll('dialog[open]')].some(dialog=>dialog!==owner))return
    // Keep the editor usable during the download, then prevent edits while
    // setup verifies the file again and shuts down the local server.
    handoff.current.showModal()
    peers?.postMessage('checking')
    const result=await api('updates/install','POST',{})
    peers?.postMessage('installing')
    if(live.current)setLocal(result)
    await wait(1500)
    window.close()
   })
  }catch(problem){
   handoff.current?.close()
   if(live.current)setError(say(problem.message))
  }
  finally{if(live.current)setBusy(false)}
 }
 return {local,busy,error,install,reason,handoff}
}
function closing(tr){
 return tr('Forma3D is closing to install the update. It reopens when setup finishes. You can close this window.')
}
function progress(tr,local){
 return local?.phase==='installing'?closing(tr):
  local?.phase==='downloading'&&local.size?tr('Downloading {received} of {size} MB…',{received:megabytes(local.received),size:megabytes(local.size)}):
  tr('Preparing the update…')
}

export default function UpdateNotice({save,loading}){
 const {updateCheck,language}=usePreferences(),tr=translator(language)
 const [release,setRelease]=useState(null)
 const {local,busy,error,install,reason,handoff}=useUpdater(tr,save,loading)
 const dialog=local?.capable&&<RestartDialog handoff={handoff} tr={tr} installing={local.phase==='installing'} listen/>
 useRestartBlock(!!reason&&local?.capable!==false)
 // The server says once that setup has just replaced this copy.
 const [updated,setUpdated]=useState(null)
 useEffect(()=>{if(local?.updated)setUpdated(local.updated)},[local?.updated])
 useEffect(()=>{
  if(!updateCheck){setRelease(null);return}
  let live=true
  api('updates','POST',{}).then(result=>{
   if(live&&result.newer&&stored(key)!==result.latest)setRelease(result)
  }).catch(()=>{})
  return()=>{live=false}
 },[updateCheck])
 if(updated)return <>{dialog}<aside className="updateNotice" role="status">
  <span>{tr('Forma3D was updated to {version}.',{version:updated})}</span>
  <a href={releases} target="_blank" rel="noreferrer">{tr('Release notes')}</a>
  <button className="subtle" onClick={()=>setUpdated(null)}>{tr('Dismiss')}</button>
 </aside></>
 // A download verified earlier is offered again without asking GitHub.
 const waiting=local?.capable&&['ready','downloading','installing'].includes(local.phase)&&stored(key)!==local.version?local:null
 if(!release&&!waiting&&!busy)return dialog||null
 const latest=release?.latest??waiting?.version
 const can=local?.capable&&(release?.install||waiting)
 function dismiss(){
  store(key,latest)
  setRelease(null)
 }
 const working=busy||local?.phase==='installing'
 return <>{dialog}<aside className="updateNotice" role="status">
  <span>{working?progress(tr,local):error?error:waiting?.phase==='ready'?reason||tr('Forma3D {latest} is downloaded and ready to install.',{latest}):
   tr('Forma3D {latest} is available. You have {current}.',{latest,current:release?.current??version})}</span>
  {!working&&<>
   {can&&<button className="primary" disabled={!!reason} title={reason} onClick={install}>{tr('Update and restart')}</button>}
   <a href={release?.url??releases} target="_blank" rel="noreferrer">{can?tr('Release notes'):tr('Release notes and download')}</a>
   <button className="subtle" onClick={dismiss}>{tr('Dismiss')}</button>
  </>}
 </aside></>
}

export function UpdateCheck({s,save,loading,dirty}){
 const {updateCheck}=usePreferences()
 const [state,set]=useState(null),[checking,setChecking]=useState(false)
 const {local,busy,error,install,reason,handoff}=useUpdater(s,save,loading,dirty)
 const dialog=local?.capable&&<RestartDialog handoff={handoff} tr={s} installing={local.phase==='installing'}/>
 async function check(){
  setChecking(true)
  try{set(await api('updates','POST',{manual:true}))}
  catch(problem){set({error:say(problem.message)})}
  finally{setChecking(false)}
 }
 const working=busy||local?.phase==='installing'
 const ready=local?.capable&&local.phase==='ready'
 const can=local?.capable&&(ready||state?.newer&&state.install)
 return <>{dialog}<div className="prefLine updateCheck"><span><b>{s('Updates')}</b>
   <small role="status">{working?progress(s,local):error?error:can&&reason?reason:
    ready?s('Forma3D {latest} is downloaded and ready to install.',{latest:local.version}):
    !updateCheck?s('Off. Turn on Check for updates under Privacy for a notice when a new release is out.'):
    !state?s('Asks GitHub for the latest release. Nothing about your projects is sent.'):
    state.error?state.error:state.newer?s('Forma3D {latest} is available.',{latest:state.latest}):
    s('You have the latest version.')}</small></span>
  {working?null:can?<button className="outline" disabled={!!reason} onClick={install}>{s('Update and restart')}</button>:
   !updateCheck||state?.newer?<a className="outline" href={state?.newer?state.url:releases} target="_blank" rel="noreferrer">
    {state?.newer?s('Release notes and download'):s('Open the releases page')}</a>:
   <button className="outline" disabled={checking} onClick={check}>{checking?s('Checking…'):s('Check for updates')}</button>}
 </div></>
}
