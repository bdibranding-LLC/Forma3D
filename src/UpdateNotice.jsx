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
 const {updateCheck,language}=usePreferences(),es=language==='es'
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
  <span>{es?'Forma3D '+release.latest+' está disponible. Tienes la '+release.current+'.':'Forma3D '+release.latest+' is available. You have '+release.current+'.'}</span>
  <a href={release.url} target="_blank" rel="noreferrer">{es?'Notas y descarga':'Release notes and download'}</a>
  <button className="subtle" onClick={dismiss}>{es?'Ocultar':'Dismiss'}</button>
 </aside>
}

export function UpdateCheck({s}){
 const {updateCheck}=usePreferences()
 const [state,set]=useState(null),[busy,setBusy]=useState(false)
 async function check(){
  setBusy(true)
  try{set(await api('updates','POST',{manual:true}))}
  catch(error){set({error:error.message})}
  finally{setBusy(false)}
 }
 return <div className="prefLine updateCheck"><span><b>{s('Updates','Actualizaciones')}</b>
   <small role="status">{!updateCheck?s('Off. Turn on Check for updates under Privacy for a notice when a new release is out.','Desactivado. Activa Buscar actualizaciones en Privacidad para recibir un aviso cuando haya una versión nueva.'):
    !state?s('Asks GitHub for the latest release. Nothing about your projects is sent.','Consulta en GitHub la última versión. No se envía nada sobre tus proyectos.'):
    state.error?state.error:state.newer?s('Forma3D '+state.latest+' is available.','Forma3D '+state.latest+' está disponible.'):
    s('You have the latest version.','Tienes la última versión.')}</small></span>
  {!updateCheck||state?.newer?<a className="outline" href={state?.newer?state.url:releases} target="_blank" rel="noreferrer">
    {state?.newer?s('Release notes and download','Notas y descarga'):s('Open the releases page','Abrir la página de versiones')}</a>:
   <button className="outline" disabled={busy} onClick={check}>{busy?s('Checking…','Buscando…'):s('Check for updates','Buscar actualizaciones')}</button>}
 </div>
}
