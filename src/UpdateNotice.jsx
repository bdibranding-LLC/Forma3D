import {say} from './locale.js'
import {translator} from './locale.js'
import {useEffect,useState} from 'react'
import {api} from './storage'
import {usePreferences} from './preferences.jsx'
import './updateNotice.css'

const releases='https://github.com/bdibranding-LLC/Forma3D/releases/latest'
const key='forma3d-update-dismissed'
function dismissed(){try{return localStorage.getItem(key)}catch{return null}}

// The download is always the user's own step, in their browser.
// Forma3D never fetches or installs an update.
export default function UpdateNotice(){
 const {updateCheck,language}=usePreferences(),tr=translator(language)
 const [release,setRelease]=useState(null)
 useEffect(()=>{
  if(!updateCheck){setRelease(null);return}
  let live=true
  api('updates','POST',{}).then(result=>{
   if(live&&result.newer&&dismissed()!==result.latest)setRelease(result)
  }).catch(()=>{})
  return()=>{live=false}
 },[updateCheck])
 if(!release)return null
 function dismiss(){
  try{localStorage.setItem(key,release.latest)}catch{}
  setRelease(null)
 }
 return <aside className="updateNotice" role="status">
  <span>{tr('Forma3D {latest} is available. You have {current}.',release)}</span>
  <a href={release.url} target="_blank" rel="noreferrer">{tr('Release notes and download')}</a>
  <button className="subtle" onClick={dismiss}>{tr('Dismiss')}</button>
 </aside>
}

export function UpdateCheck({s}){
 const {updateCheck}=usePreferences()
 const [state,set]=useState(null),[busy,setBusy]=useState(false)
 async function check(){
  setBusy(true)
  try{set(await api('updates','POST',{manual:true}))}
  catch(error){set({error:say(error.message)})}
  finally{setBusy(false)}
 }
 return <div className="prefLine updateCheck"><span><b>{s('Updates')}</b>
   <small role="status">{!updateCheck?s('Off. Turn on Check for updates under Privacy for a notice when a new release is out.'):
    !state?s('Asks GitHub for the latest release. Nothing about your projects is sent.'):
    state.error?state.error:state.newer?s('Forma3D {latest} is available.',{latest:state.latest}):
    s('You have the latest version.')}</small></span>
  {!updateCheck||state?.newer?<a className="outline" href={state?.newer?state.url:releases} target="_blank" rel="noreferrer">
    {state?.newer?s('Release notes and download'):s('Open the releases page')}</a>:
   <button className="outline" disabled={busy} onClick={check}>{busy?s('Checking…'):s('Check for updates')}</button>}
 </div>
}
