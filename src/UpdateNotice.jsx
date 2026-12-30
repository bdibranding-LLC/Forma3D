import {say} from './locale.js'
import {translator} from './locale.js'
import {useEffect,useRef,useState} from 'react'
import {api} from './storage'
import {usePreferences} from './preferences.jsx'
import {version} from '../package.json'
import './updateNotice.css'

const releases='https://github.com/bdibranding-LLC/Forma3D/releases/latest'
const key='forma3d-update-dismissed',pending='forma3d-updating'
const stored=name=>{try{return localStorage.getItem(name)}catch{return null}}
const store=(name,value)=>{try{value==null?localStorage.removeItem(name):localStorage.setItem(name,value)}catch{}}
const wait=ms=>new Promise(done=>setTimeout(done,ms))
const megabytes=bytes=>Math.round(bytes/1048576)

// An installed Windows copy can download a signed release and hand it to
// setup, but only when the user presses Update and restart. Everywhere else
// the download stays the user's own step in their browser.
function useUpdater(){
 const [local,setLocal]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(null)
 const live=useRef(true)
 useEffect(()=>{
  live.current=true
  api('updates/state','POST',{}).then(state=>{if(live.current)setLocal(state)}).catch(()=>{})
  return()=>{live.current=false}
 },[])
 async function install(){
  setBusy(true);setError(null)
  try{
   let state=await api('updates/state','POST',{})
   if(state.phase!=='ready')state=await api('updates/download','POST',{})
   while(state.phase==='downloading'){
    if(live.current)setLocal(state)
    await wait(700)
    state=await api('updates/state','POST',{})
   }
   if(live.current)setLocal(state)
   if(state.phase!=='ready')throw Error(state.error||'Could not download the update from GitHub.')
   state=await api('updates/install','POST',{})
   store(pending,state.version)
   if(live.current)setLocal(state)
   // Setup reopens the editor in a new window. Close this one if allowed.
   await wait(1500)
   window.close()
  }catch(problem){if(live.current)setError(say(problem.message))}
  finally{if(live.current)setBusy(false)}
 }
 return {local,busy,error,install}
}
function progress(tr,local){
 return local?.phase==='installing'?tr('Forma3D is closing to install the update. It reopens when setup finishes. You can close this window.'):
  local?.phase==='downloading'&&local.size?tr('Downloading {received} of {size} MB…',{received:megabytes(local.received),size:megabytes(local.size)}):
  tr('Preparing the update…')
}

export default function UpdateNotice({save}){
 const {updateCheck,language}=usePreferences(),tr=translator(language)
 const [release,setRelease]=useState(null)
 const [updated,setUpdated]=useState(()=>{
  // Set just before setup replaced this copy. Shown once in the new version.
  const target=stored(pending)
  if(target)store(pending,null)
  return target===version?target:null
 })
 const {local,busy,error,install}=useUpdater()
 useEffect(()=>{
  if(!updateCheck){setRelease(null);return}
  let live=true
  api('updates','POST',{}).then(result=>{
   if(live&&result.newer&&stored(key)!==result.latest)setRelease(result)
  }).catch(()=>{})
  return()=>{live=false}
 },[updateCheck])
 if(updated)return <aside className="updateNotice" role="status">
  <span>{tr('Forma3D was updated to {version}.',{version:updated})}</span>
  <a href={releases} target="_blank" rel="noreferrer">{tr('Release notes')}</a>
  <button className="subtle" onClick={()=>setUpdated(null)}>{tr('Dismiss')}</button>
 </aside>
 // A download verified earlier is offered again without asking GitHub.
 const waiting=local?.capable&&['ready','downloading','installing'].includes(local.phase)&&stored(key)!==local.version?local:null
 if(!release&&!waiting&&!busy)return null
 const latest=release?.latest??waiting?.version
 const can=local?.capable&&(release?.install||waiting)
 function dismiss(){
  store(key,latest)
  setRelease(null)
 }
 const working=busy||local?.phase==='installing'
 return <aside className="updateNotice" role="status">
  <span>{working?progress(tr,local):error?error:waiting?.phase==='ready'?tr('Forma3D {latest} is downloaded and ready to install.',{latest}):
   tr('Forma3D {latest} is available. You have {current}.',{latest,current:release?.current??version})}</span>
  {!working&&<>
   {can&&<button className="primary" disabled={save!=='Saved locally'} title={save!=='Saved locally'?tr('Wait for your project to finish saving.'):undefined} onClick={install}>{tr('Update and restart')}</button>}
   <a href={release?.url??releases} target="_blank" rel="noreferrer">{can?tr('Release notes'):tr('Release notes and download')}</a>
   <button className="subtle" onClick={dismiss}>{tr('Dismiss')}</button>
  </>}
 </aside>
}

export function UpdateCheck({s,save}){
 const {updateCheck}=usePreferences()
 const [state,set]=useState(null),[checking,setChecking]=useState(false)
 const {local,busy,error,install}=useUpdater()
 async function check(){
  setChecking(true)
  try{set(await api('updates','POST',{manual:true}))}
  catch(problem){set({error:say(problem.message)})}
  finally{setChecking(false)}
 }
 const working=busy||local?.phase==='installing'
 const ready=local?.capable&&local.phase==='ready'
 const can=local?.capable&&(ready||state?.newer&&state.install)
 return <div className="prefLine updateCheck"><span><b>{s('Updates')}</b>
   <small role="status">{working?progress(s,local):error?error:
    ready?s('Forma3D {latest} is downloaded and ready to install.',{latest:local.version}):
    !updateCheck?s('Off. Turn on Check for updates under Privacy for a notice when a new release is out.'):
    !state?s('Asks GitHub for the latest release. Nothing about your projects is sent.'):
    state.error?state.error:state.newer?s('Forma3D {latest} is available.',{latest:state.latest}):
    s('You have the latest version.')}</small></span>
  {working?null:can?<button className="outline" disabled={save!=='Saved locally'} onClick={install}>{s('Update and restart')}</button>:
   !updateCheck||state?.newer?<a className="outline" href={state?.newer?state.url:releases} target="_blank" rel="noreferrer">
    {state?.newer?s('Release notes and download'):s('Open the releases page')}</a>:
   <button className="outline" disabled={checking} onClick={check}>{checking?s('Checking…'):s('Check for updates')}</button>}
 </div>
}
