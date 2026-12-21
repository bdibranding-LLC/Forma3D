import React,{useEffect,useRef,useState} from 'react'
import {Check,LoaderCircle,RefreshCw,Shapes} from 'lucide-react'
import {api} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {importKind} from './importCleanup.js'
import CleanupReport from './CleanupReport.jsx'
import {profileNames} from './gameProfiles.js'

// Open each review from an import event, including multi-file selection.
// Start the expensive job once even in React development mode.
export function useImportCleanup(preferences){
 const [review,show]=useState(null)
 const sequence=useRef(0),queue=useRef(Promise.resolve())
 function inspect(file,manual=false){
  const kind=importKind(file)
  const profile=preferences.cleanupProfiles?.[preferences.gameProfile]
  if(!kind||(!manual&&!(profile?.imports??profile?.enabled)))return null
  return new Promise(resolve=>{
   const run=()=>{
    const input={key:file.key,kind}
    // A skipped file can still occupy Blender until its process exits.
    // Wait before starting the next review, skipping queued work on cancel.
    let skipped=false
    const result=queue.current.then(()=>skipped?null:api('cleanup','POST',input)).catch(error=>({error:error.message}))
    queue.current=result.then(()=>{})
    show({id:++sequence.current,file,input,manual,result,run,finish:copy=>{skipped=true;show(null);resolve(copy)}})
   }
   run()
  })
 }
 return {inspect,review}
}

export default function ImportCleanup({review}){
 const {language,gameProfile}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const dialog=useRef(),waiting=useRef(false)
 const [result,setResult]=useState(null),[saving,save]=useState(false)
 const {file,result:promise,finish,input,manual,run}=review
 useEffect(()=>{
  const element=dialog.current
  let live=true
  element.showModal()
  promise.then(data=>{if(live)setResult(data)})
  return ()=>{live=false;element.close()}
 },[promise])
 async function accept(){
  if(waiting.current||!result?.preview)return
  waiting.current=true;save(true)
  try{
   const copy=await api('cleanup','POST',{...input,preview:result.preview})
   if(!copy.asset)throw Error(s('Run cleanup again.','Repite la limpieza.'))
   finish(copy)
  }catch(error){setResult({error:error.message});save(false);waiting.current=false}
 }
 function keep(){if(!waiting.current)finish(null)}
 return <dialog className="genDialog importCleanup" ref={dialog} onCancel={e=>{e.preventDefault();keep()}}
  aria-label={s('Review model cleanup','Revisar limpieza de modelo')}>
  <div className="modalInner">
   <div className="importSource"><Shapes/><div>
    <small>{profileNames[gameProfile]} · {s('Local GLB','GLB local')}</small>
    <h1>{file.name}</h1>
   </div></div>
   {!result&&<p role="status"><LoaderCircle className="spin"/> {s('Preparing a copy in Blender…','Preparando una copia en Blender…')}</p>}
   {result?.error&&<small role="alert" className="warning">{result.error}</small>}
   {result?.protected&&<p>{s('This model contains a rig, animation or shape keys. Use the original to preserve them.',
    'Este modelo contiene huesos, animación o formas faciales. Usa el original para conservarlos.')}</p>}
   {result?.cleanup&&<CleanupReport expanded value={result.cleanup}/>}
   {result?.preview&&Object.keys(file.objectEdits?.materials??{}).some(i=>result.materialMap?.[i]==null)&&
    <p className="warning" role="alert">{s('Some material names changed or are duplicated. Unmatched material edits stay on the original only.',
     'Algunos nombres de materiales cambiaron o se repiten. Los ajustes sin coincidencia se conservan solo en el original.')}</p>}
   {result?.preview&&<p>{s('The original stays in the file list. Select either version to switch between them.',
    'El original se conserva en la lista de archivos. Elige una versión para cambiar entre ellas.')}</p>}
   {input.kind==='part'&&result?.preview&&<small>{s('This part keeps its original size, pivot and orientation.','La pieza conserva su tamaño, pivote y orientación.')}</small>}
   {result?.preview&&<button className="primary full" disabled={saving} onClick={accept}>
    {saving?<LoaderCircle className="spin"/>:<Check/>}{s('Add cleaned copy','Añadir copia limpia')}</button>}
   {result?.error&&<button className="outline full" onClick={run}><RefreshCw/>{s('Retry cleanup','Reintentar limpieza')}</button>}
   <button className="outline full" disabled={saving} onClick={keep}>
    {manual?s('Cancel','Cancelar'):s('Use original','Usar original')}</button>
   <small>{s('Change automatic cleanup in Settings → Game Development.','Ajusta la limpieza automática en Ajustes → Desarrollo de juegos.')}</small>
  </div>
 </dialog>
}
