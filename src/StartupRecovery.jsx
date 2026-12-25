import React,{useEffect,useState} from 'react'
import {FolderOpen,LoaderCircle} from 'lucide-react'
import {Modal} from './Panels'
import {usePreferences} from './preferences.jsx'
import {api} from './storage.js'
import './startupRecovery.css'

export default function StartupRecovery({close}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [items,list]=useState(null),[selected,select]=useState('')
 const [busy,wait]=useState(false),[error,warn]=useState('')
 const date=new Intl.DateTimeFormat(language,{dateStyle:'medium',timeStyle:'medium'})
 useEffect(()=>{
  let live=true
  api('recovery?startup=1').then(({items})=>{
   if(live){list(items);select(items[0]?.id??'')}
  }).catch(()=>{if(live)warn(s('Could not read the backups. Check your project folder in Settings.',
   'No se pudieron leer las copias. Revisa la carpeta de proyectos en Configuración.'))})
  return ()=>{live=false}
 },[language])
 async function recover(){
  if(!selected||busy)return
  wait(true);warn('')
  try{
   await api('recovery/open-copy','POST',{id:selected})
   location.reload()
  }catch(e){
   warn(e.status===409?s('The workspace changed. Retry opening Forma3D.','El espacio de trabajo cambió. Vuelve a abrir Forma3D.'):
    s('Could not open this copy. Try another backup or check free space and folder access.',
     'No se pudo abrir la copia. Prueba otra o revisa el espacio libre y el acceso a la carpeta.'))
   wait(false)
  }
 }
 return <Modal title={s('Open a backup','Abrir una copia de seguridad')} open={()=>{if(!busy)close()}}>
  <section className="startupRecovery">
   <p>{s('Choose an autosave to open all its projects in a new folder. Forma3D will use that folder for future saves. The original workspace stays untouched.',
    'Elige un guardado automático para abrir todos sus proyectos en una carpeta nueva. Forma3D guardará ahí los cambios futuros y conservará el espacio de trabajo original.')}</p>
   {!items&&!error&&<small role="status">{s('Checking backups…','Comprobando copias…')}</small>}
   {items?.length===0&&<p role="status">{s('No readable backups were found in this workspace.','No se encontraron copias legibles en este espacio de trabajo.')}</p>}
   {!!items?.length&&<div className="startupCopies" role="radiogroup" aria-label={s('Available backups','Copias disponibles')}>
    {items.map(item=><label key={item.id}>
     <input type="radio" name="backup" value={item.id} checked={item.id===selected} onChange={()=>select(item.id)} disabled={busy}/>
     <span><strong>{item.name}</strong>
      <small>{date.format(new Date(item.savedAt))} · {item.projectIds.length} {item.projectIds.length===1?s('project','proyecto'):s('projects','proyectos')}</small>
     </span>
    </label>)}
   </div>}
   {error&&<p role="alert" className="warning">{error}</p>}
   {busy&&<small role="status">{s('Copying projects and available files…','Copiando proyectos y archivos disponibles…')}</small>}
   <div className="actions">
    <button className="outline" disabled={busy} onClick={close}>{s('Cancel','Cancelar')}</button>
    <button className="primary" disabled={busy||!selected} onClick={recover}>
     {busy?<LoaderCircle className="spin"/>:<FolderOpen/>}{s('Open as a copy','Abrir como copia')}
    </button>
   </div>
  </section>
 </Modal>
}
