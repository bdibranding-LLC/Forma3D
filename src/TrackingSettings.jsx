import React,{useState} from 'react'
import {CircleCheck,ShieldCheck} from 'lucide-react'
import {api} from './storage.js'
import {trackerFiles} from './trackingChannels.js'
import bundledModels,{bundledReport} from './trackingAssets.js'

export function TrackerStatus({report,s}){
 const names={pose:s('Body','Cuerpo'),face:s('Face','Cara'),hand:s('Fingers','Dedos')}
 return <div className="trackerStatus" role="status">
  {Object.entries(trackerFiles).map(([key,name])=>{
   const missing=report?.missing.includes(name),invalid=report?.invalid.includes(name)
   const label=!report?s('Unchecked','Sin revisar'):missing?s('Missing','Falta'):invalid?s('Unverified','Sin verificar'):s('Ready','Listo')
   return <div key={key} className={missing||invalid?'warning':report?'positive':''}>
    <b>{names[key]}</b><small>{name}</small><span>{label}</span>
   </div>
  })}
 </div>
}

export default function TrackingSettings({p,path,s,run,spin}){
 const folder=p.trackingPath.trim()
 const [checked,show]=useState(null)
 const report=!folder?bundledReport:checked?.folder===folder?checked.result:null
 function check(){
  run('tracking',async()=>{
   show(null)
   show({folder,result:await api('settings/tracking','POST',{path:folder})})
  })
 }
 return <>
  <h3>{s('Video tracking','Seguimiento de vídeo')}</h3>
  <p>{s('Choose a local folder with one or more MediaPipe models. Save changes to use the verified trackers. Face tracking also enables lip sync.',
   'Elige una carpeta local con uno o más modelos de MediaPipe. Guarda los cambios para usar los modelos verificados. El seguimiento facial también activa la sincronización labial.')}</p>
  {path('trackingPath',s('Tracking model folder','Carpeta de modelos de seguimiento'),
   bundledModels?s('Bundled models','Modelos incluidos'):s('No folder selected','Sin carpeta seleccionada'))}
  <div className="probeRow">
   <button type="button" className="outline" disabled={!folder} onClick={check}>
    {spin('tracking')||<ShieldCheck/>}{s('Check tracking models','Verificar modelos')}
   </button>
   {report?.enabled?<span className="positive" role="status"><CircleCheck/>
    {report.missing.length||report.invalid.length?s('Partial tracking available','Seguimiento parcial disponible'):s('All three verified','Los tres verificados')} · SHA-256</span>:
    report?<small role="alert" className="warning">{s('No verified trackers.','No hay modelos verificados.')}</small>:null}
  </div>
  <TrackerStatus {...{report,s}}/>
  <small>{s('See About for model sources and checksums. Saved animations play without the models.',
   'Consulta las fuentes y sumas de verificación en Acerca de. Las animaciones guardadas se reproducen sin los modelos.')}</small>
 </>
}
