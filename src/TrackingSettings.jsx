import React,{useState} from 'react'
import {CircleCheck,ShieldCheck} from 'lucide-react'
import {api} from './storage.js'
import {folderModels} from './trackingWorker.js'
import bundledModels from './trackingAssets.js'

const files=Object.values(folderModels).map(url=>url.split('/').at(-1))

export default function TrackingSettings({p,path,s,run,spin}){
 const folder=p.trackingPath.trim()
 const [checked,show]=useState(null)
 const report=checked?.folder===folder?checked.result:null
 function check(){
  run('tracking',async()=>{
   show(null)
   show({folder,result:await api('settings/tracking','POST',{path:folder})})
  })
 }
 return <>
  <h3>{s('Video tracking','Seguimiento de vídeo')}</h3>
  <p>{s('Choose one local folder with all three MediaPipe models. Save changes to use them for video animation. Files stay in place.',
   'Elige una carpeta local con los tres modelos de MediaPipe. Guarda los cambios para animar con vídeo. Los archivos se conservan en su ubicación.')}</p>
  {path('trackingPath',s('Tracking model folder','Carpeta de modelos de seguimiento'),
   bundledModels?s('Bundled models','Modelos incluidos'):s('No folder selected','Sin carpeta seleccionada'))}
  <div className="probeRow">
   <button type="button" className="outline" disabled={!folder} onClick={check}>
    {spin('tracking')||<ShieldCheck/>}{s('Check tracking models','Verificar modelos')}
   </button>
   {report?.enabled?<span className="positive" role="status"><CircleCheck/>{s('All three verified','Los tres verificados')} · SHA-256</span>:
    report?<small role="alert" className="warning">{s('Check the files below.','Revisa los archivos indicados.')}</small>:
    !folder&&bundledModels?<small>{s('Using bundled models','Se usan los modelos incluidos')}</small>:null}
  </div>
  {files.map(name=><small key={name} className={report?.missing.includes(name)||report?.invalid.includes(name)?'warning':''}>
   {name}{report?.missing.includes(name)?s(' · Missing',' · Falta'):report?.invalid.includes(name)?s(' · Unverified',' · Sin verificar'):''}
  </small>)}
  <small>{s('See About for model sources and checksums. Saved animations play without the models.',
   'Consulta las fuentes y sumas de verificación en Acerca de. Las animaciones guardadas se reproducen sin los modelos.')}</small>
 </>
}
