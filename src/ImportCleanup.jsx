import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {Check,Eye,LoaderCircle,RefreshCw,Shapes} from 'lucide-react'
import {api} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {importKind} from './importCleanup.js'
import CleanupReport from './CleanupReport.jsx'
import CleanupCompare from './CleanupCompare.jsx'
import {profileNames} from './gameProfiles.js'

// Eye fitting needs the full 3D scene and groom data, even on the import screen.
// Defer that dependency until someone chooses to replace the eyes.
const EyeFit=lazy(()=>import('./EyeFit.jsx'))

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
   const run=(eyes,yaw)=>{
    const input={key:file.key,kind,...(eyes?{eyes}:{})}
    // A skipped file can still occupy Blender until its process exits.
    // Wait before starting the next review, skipping queued work on cancel.
    let skipped=false
    const result=queue.current.then(()=>skipped?null:api('cleanup','POST',input)).catch(error=>({error:error.message}))
    queue.current=result.then(()=>{})
    show({id:++sequence.current,file,input,yaw,manual,result,run,finish:copy=>{skipped=true;show(null);resolve(copy)}})
   }
   run()
  })
 }
 return {inspect,review}
}

export default function ImportCleanup({review}){
 const {language,gameProfile,cleanupProfiles}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const dialog=useRef(),waiting=useRef(false)
 const [result,setResult]=useState(null),[saving,save]=useState(false)
 const [fitting,fit]=useState(false)
 const {file,result:promise,finish,input,manual,run}=review
 const yaw=result?.cleanup?.yaw??review.yaw??cleanupProfiles?.[gameProfile]?.yaw??0
 const head=input.kind==='head'&&!result?.protected
 // A new cleanup replaces the server's one active preview. Re-entering or
 // abandoning an edit alone leaves the last reviewed request untouched.
 const turned=input.eyes&&review.yaw!==yaw
 const mismatch=result?.preview&&head&&(!!input.eyes!==!!result.cleanup?.applied?.includes('eyes')||turned)
 const preview=!mismatch&&result?.preview
 useEffect(()=>{
  const element=dialog.current
  let live=true
  element.showModal()
  promise.then(data=>{if(live)setResult(data)})
  return ()=>{live=false;element.close()}
 },[promise])
 async function accept(){
  if(waiting.current||!preview||fitting)return
  waiting.current=true;save(true)
  try{
   const copy=await api('cleanup','POST',{...input,preview})
   if(!copy.asset)throw Error(s('Run cleanup again.','Repite la limpieza.'))
   finish(copy)
  }catch(error){setResult({error:error.message});save(false);waiting.current=false}
 }
 function keep(){if(fitting)fit(false);else if(!waiting.current)finish(null)}
 return <dialog className={'genDialog importCleanup'+(fitting?' eyeFitOpen':'')} ref={dialog} onCancel={e=>{e.preventDefault();keep()}}
  aria-label={s('Review model cleanup','Revisar limpieza de modelo')}>
  <div className="modalInner">
   <div className="importSource"><Shapes/><div>
    <small>{profileNames[gameProfile]} · {s('Local GLB','GLB local')}</small>
    <h1>{file.name}</h1>
   </div></div>
   {fitting?<Suspense fallback={<>
    <p role="status"><LoaderCircle className="spin"/> {s('Opening eye editor…','Abriendo el editor de ojos…')}</p>
    <button className="outline full" onClick={keep}>{s('Cancel','Cancelar')}</button>
   </>}>
    <EyeFit asset={file.key} initial={turned?null:input.eyes} yaw={yaw} cancel={keep} review={eyes=>run(eyes,yaw)}/>
   </Suspense>:<>
   {!result&&<p role="status"><LoaderCircle className="spin"/> {s('Preparing a copy in Blender…','Preparando una copia en Blender…')}</p>}
   {mismatch&&<small role="alert" className="warning">{s('The eye settings or orientation changed. Review the fit again.',
    'Cambió la configuración de los ojos o la orientación. Revisa el ajuste de nuevo.')}</small>}
   {result?.error&&<small role="alert" className="warning">
    {input.eyes&&result.error.startsWith('Adjust both eye boxes')?
     s(result.error,'Ajusta los dos recuadros a las aberturas visibles de los ojos en la vista frontal e inténtalo de nuevo.'):result.error}
   </small>}
   {result?.protected&&<p>{s('This model contains a rig, animation or shape keys. Use the original to preserve them.',
    'Este modelo contiene huesos, animación o formas faciales. Usa el original para conservarlos.')}</p>}
   {preview&&<CleanupCompare input={input} preview={preview} s={s}/>}
   <div className="cleanupDecision">
   {result?.cleanup&&!mismatch&&<CleanupReport expanded value={result.cleanup}/>}
   {head&&(preview||input.eyes)&&<div className="eyeFitOption">
    {input.eyes&&preview&&<small><span style={{backgroundColor:input.eyes.color}}/>{s('Static Forma3D eyes and individual lashes','Ojos estáticos de Forma3D y pestañas individuales')}</small>}
    {result&&<button className="outline full" disabled={saving} onClick={()=>fit(true)}><Eye/>
     {input.eyes?s('Adjust eyes and lashes','Ajustar ojos y pestañas'):s('Replace eyes and lashes','Reemplazar ojos y pestañas')}
    </button>}
    {input.eyes&&<button className="textButton" disabled={saving} onClick={()=>run()}>
     {s('Use regular cleanup','Usar limpieza normal')}</button>}
   </div>}
   {preview&&Object.keys(file.objectEdits?.materials??{}).some(i=>result.materialMap?.[i]==null)&&
    <p className="warning" role="alert">{s('Some material names changed or are duplicated. Unmatched material edits stay on the original only.',
     'Algunos nombres de materiales cambiaron o se repiten. Los ajustes sin coincidencia se conservan solo en el original.')}</p>}
   {preview&&<p>{s('The original stays in the file list. Select either version to switch between them.',
    'El original se conserva en la lista de archivos. Elige una versión para cambiar entre ellas.')}</p>}
   {input.kind==='part'&&preview&&<small>{s('This part keeps its original size, pivot and orientation.','La pieza conserva su tamaño, pivote y orientación.')}</small>}
   {preview&&<button className="primary full" disabled={saving} onClick={accept}>
    {saving?<LoaderCircle className="spin"/>:<Check/>}{s('Add cleaned copy','Añadir copia limpia')}</button>}
   {result?.error&&<button className="outline full" onClick={()=>run(input.eyes,yaw)}><RefreshCw/>{s('Retry cleanup','Reintentar limpieza')}</button>}
   <button className="outline full" disabled={saving} onClick={keep}>
    {manual?s('Cancel','Cancelar'):s('Use original','Usar original')}</button>
   <small>{s('Change automatic cleanup in Settings → Game Development.','Ajusta la limpieza automática en Ajustes → Desarrollo de juegos.')}</small>
   </div>
   </>}
  </div>
 </dialog>
}
