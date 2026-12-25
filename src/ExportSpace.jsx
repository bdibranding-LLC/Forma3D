import React from 'react'
import {usePreferences} from './preferences.jsx'
import {Folder} from 'lucide-react'
import {api} from './storage.js'

// Run the same validation and estimate for the exact build request, without
// creating a job or requiring a successful Blender connection.
export function preflight(path,...args){
 return api(path==='build'?'build/space':path,...args)
}

export function SpaceReport({report,open,recheck}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 function size(n,round=Math.ceil){
  if(n>0&&n<1e6)return '<1 MB'
  const gb=n>=1e9
  const amount=gb?round(n/1e8)/10:round(n/1e6)
  return amount.toLocaleString(language)+(gb?' GB':' MB')
 }
 const names={work:s('Work','Trabajo'),exports:s('Exports','Exportaciones'),temporary:s('Temporary','Temporal')}
 if(!report)return <small role="status">{s('Checking disk space…','Comprobando espacio…')}</small>
 return <section className="exportSpace">
  {report.error?<small className="warning" role="alert">{report.error}</small>:<>
   <strong>{s('Estimated file size','Tamaño estimado')} · {size(report.estimate)}</strong>
   {report.volumes.map(v=><div key={v.role} className={v.low?'warning':''}>
    <span>{names[v.role]} ({v.drive})</span>
    <span>{v.free===null?s('Space unknown','Espacio desconocido'):size(v.free,Math.floor)+s(' free',' libres')}</span>
   </div>)}
   {report.low&&<small role="alert" className="warning">
    {s('Allow about ','Se necesitan unos ')}
    {[...new Set(report.volumes.filter(v=>v.low).map(v=>size(v.required)+' '+s('on','en')+' '+v.drive.replace(/\\$/,'')))].join(', ')}.
    {s(' Free up space or change folders before exporting.',' Libera espacio o cambia de carpeta antes de exportar.')}
   </small>}
  </>}
  <div><button className="textButton" onClick={recheck}>{s('Check again','Volver a comprobar')}</button>
   <button className="textButton" onClick={()=>open('storageSettings')}><Folder/>{s('Change folders','Cambiar carpetas')}</button></div>
 </section>
}