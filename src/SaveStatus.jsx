import React,{useState} from 'react'
import {AlertCircle,CloudCheck,LoaderCircle,X} from 'lucide-react'
import {translator} from './locale.js'
import {usePreferences} from './preferences.jsx'
import './saveStatus.css'

function guidance(issue,s){
 switch(issue?.status){
  case 413:return s('This workspace exceeds the 12 MB save limit. Undo the last large change or remove unneeded versions, then retry.',
   'El espacio de trabajo supera el límite de 12 MB. Deshaz el último cambio grande o elimina versiones innecesarias y vuelve a intentarlo.')
  case 400:return s('Forma3D rejected the workspace data. Check or undo your last change, then retry.',
   'Forma3D rechazó los datos del espacio de trabajo. Revisa o deshaz el último cambio y vuelve a intentarlo.')
  case 401:case 403:return s('Reconnect with a fresh Forma3D link in this tab, then retry.',
   'Abre un enlace nuevo de Forma3D en esta pestaña y vuelve a intentarlo.')
  case 500:return s('Forma3D could not save local data. Check free space and access to your workspace, then retry.',
   'Forma3D no pudo guardar los datos locales. Comprueba el espacio libre y el acceso a la carpeta y vuelve a intentarlo.')
  default:return s('Save unconfirmed. Keep this tab open, check that the local Forma3D server is running, then retry.',
   'Guardado sin confirmar. Mantén esta pestaña abierta, comprueba que el servidor local de Forma3D esté activo y vuelve a intentarlo.')
 }
}

export default function SaveStatus({save,issue,retry}){
 const {language}=usePreferences(),t=translator(language),s=(en,es)=>language==='es'?es:en
 const [dismissed,dismiss]=useState(null)
 const failed=save==='Retry save',saved=save==='Saved locally',conflict=save==='Save conflict'
 const message=failed?guidance(issue,s):t(save)
 const Icon=failed||conflict?AlertCircle:saved?CloudCheck:LoaderCircle
 const compact=failed?s('Retry','Reintentar'):saved?s('Saved','Guardado'):t(save)
 const label=<><Icon className={save==='Saving…'?'spin':undefined}/><span>{t(save)}</span><span className="saveCompact">{compact}</span></>
 return <div className="saveState">
  <span className="saveAnnouncement" role="status" aria-atomic="true">{message}</span>
  {failed?<button className="saveLabel warning" onClick={retry} aria-label={t(save)} title={message}>{label}</button>:
   <span className="saveLabel" aria-hidden="true" title={t(save)}>{label}</span>}
  {failed&&dismissed!==issue&&<div className="saveGuidance">
   <p>{message}</p>
   <button className="icon" aria-label={t('Dismiss message')} onClick={()=>dismiss(issue)}><X/></button>
  </div>}
 </div>
}
