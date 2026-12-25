import React,{useEffect,useRef,useState} from 'react'
import {activeScope} from './workspaceSession.js'
import {Download,FolderOpen} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {download} from './storage.js'
import {editorHeaders} from './editorSession.js'
import {exportStem} from './exportName.js'
import {portableContent,portableBlob,portableEstimate,previewPortable,isReference} from './portableProject.js'
import './portable.css'

const loadScans=()=>import('./ScannedPeople.jsx')
const ScannedPeople=React.lazy(loadScans)

function Contents({content,estimate}){
 const {language}=usePreferences(),es=language==='es'
 const {project,files}=content
 const refs=[...files.values()].filter(isReference).length
 const formatter=new Intl.NumberFormat(language,{maximumFractionDigits:2})
 const size=n=>n==null?(es?'Tamaño desconocido':'Unknown size'):
  n<1024?formatter.format(n)+' B':n<1024**2?formatter.format(n/1024)+' KiB':formatter.format(n/1024**2)+' MiB'
 return <div className="portableContents">
  <strong>{project.name}</strong>
  <small>{project.instances&&project.instances.length+(es?' elementos · ':' placements · ')}
   {files.size} {es?(files.size===1?'archivo':'archivos'):(files.size===1?'file':'files')} · {refs} {es?(refs===1?'referencia':'referencias'):(refs===1?'reference':'references')}</small>
  {estimate&&<div className="portableEstimate" role="status" aria-live="polite">
   <strong>{estimate.unknown?(es?'Mínimo':'At least'):(es?'Estimación':'Estimated')} {size(estimate.total)} / 256 MiB</strong>
   <meter min={0} max={256} value={Math.min(256,estimate.total/1024**2)} aria-label={es?'Tamaño del proyecto':'Package size'}/>
   <small className={estimate.blocked?'warning':''}>{estimate.remaining<0?
    (es?'Supera el límite en ':'Over the limit by ')+size(-estimate.remaining):
    (estimate.unknown?(es?'Hasta ':'Up to '):'')+size(estimate.remaining)+(es?' disponibles':' remaining')}</small>
   {estimate.unknown>0&&<small className="warning">{es?'Archivos sin tamaño conocido':'Files with unknown size'} · {estimate.unknown}. {es?'Se comprobarán al guardar.':'Checked when packaging.'}</small>}
   {estimate.tooLarge&&<small className="warning">{es?'Un archivo supera el límite de 200 MiB.':'A file exceeds the 200 MiB per-file limit.'}</small>}
   {estimate.largeManifest&&<small className="warning">{es?'Los datos del proyecto superan los 4 MiB.':'Project metadata exceeds 4 MiB.'}</small>}
   {!!estimate.largest.length&&<><small>{es?'Archivos más grandes':'Largest files'}</small>
    {estimate.largest.map(f=><div key={f.key}><span>{f.name}</span><b>{size(f.bytes)}</b></div>)}</>}
  </div>}
  {!!files.size&&<details><summary>{es?'Archivos incluidos':'Included files'}</summary>
   <ul>{[...files.values()].map(f=><li key={f.key}>{f.name}{estimate&&' · '+size(content.sizes.get(f.key))}</li>)}</ul>
  </details>}
 </div>
}

export function PortableExport({project,busy,setBusy}){
 const preferences=usePreferences(),s=(en,es)=>preferences.language==='es'?es:en
 const [hidden,showHidden]=useState(false),[references,showRefs]=useState(false),[error,warn]=useState('')
 const pending=useRef(null)
 useEffect(()=>()=>pending.current?.abort(),[])
 let content,problem
 try{content=portableContent(project,{hidden,references})}catch(e){problem=e.message}
 const estimate=content&&portableEstimate(content)
 const empty=content&&(project.mode==='scene'?!content.project.instances.length:project.files.length&&!content.files.size)
 async function save(){
  const scope=activeScope,controller=new AbortController()
  pending.current=controller
  const check=()=>{
   controller.signal.throwIfAborted()
   if(scope!==activeScope)throw Error('The workspace changed. Reopen Export.')
  }
  setBusy(true);warn('')
  try{
   const blob=await portableBlob(content,async (f,limit)=>{
    check()
    const r=await fetch('/api/portable/asset',{method:'POST',mode:'same-origin',redirect:'error',signal:controller.signal,
     headers:{...editorHeaders(),'X-Forma-Scope':scope,'Content-Type':'application/json'},body:JSON.stringify({key:f.key,limit})})
    if(r.status===413)throw Error(s('Project is too large to package.','El proyecto es demasiado grande para empaquetarlo.'))
    if(r.status===409)throw Error(s('The workspace or file changed. Reopen Export.','El archivo o espacio de trabajo cambió. Vuelve a abrir Exportar.'))
    if(!r.ok)throw Error(s('Missing file: ','Falta el archivo: ')+f.name)
    return r
   })
   check()
   download(blob,exportStem(project.name,preferences)+'.forma3d')
  }catch(e){if(!controller.signal.aborted)warn(e.message)}finally{pending.current=null;setBusy(false)}
 }
 return <div className="exportBlock portable">
  <h2>{s('Portable project','Proyecto portátil')}</h2>
  <p>{s('Keep an editable copy with its models, textures and animations. Notes, history and app settings stay here.','Guarda una copia editable con modelos, texturas y animaciones. Las notas, el historial y los ajustes de la aplicación se quedan aquí.')}</p>
  <label><input type="checkbox" checked={hidden} disabled={busy} onChange={e=>{showHidden(e.target.checked);warn('')}}/>{s('Include hidden parts and placements','Incluir piezas y elementos ocultos')}</label>
  {project.mode!=='scene'&&<label><input type="checkbox" checked={references} disabled={busy} onChange={e=>{showRefs(e.target.checked);warn('')}}/>{s('Include reference photos and videos','Incluir fotos y vídeos de referencia')}</label>}
  {content&&<Contents content={content} estimate={estimate}/>}
  <small>{s('Includes complete source files. Review their contents before sharing. Limit 256 MiB.','Incluye archivos fuente completos. Revisa su contenido antes de compartir. Límite de 256 MiB.')}</small>
  {!!empty&&<p className="warning">{s('No files or placements selected.','No se han seleccionado archivos o elementos.')}</p>}
  {(problem||error)&&<p role="alert" className="warning long">{problem||error}</p>}
  <button className="primary full" disabled={busy||!content||!!empty||estimate?.blocked} onClick={save}><Download/>{busy?s('Packaging…','Preparando…'):s('Save .forma3d','Guardar .forma3d')}</button>
  {busy&&<button className="textButton" onClick={()=>pending.current?.abort()}>{s('Cancel','Cancelar')}</button>}
 </div>
}

export function OpenPortable({busy,setBusy,importPortable,opened,save}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const selected=useRef()
 const [content,show]=useState(null),[error,warn]=useState('')
 const [scan,select]=useState(null)
 function source(scans){
  if(scans===!!scan)return
  preview(null)
  select(scans?{name:'',part:'scene'}:null)
 }
 async function preview(file){
  selected.current=file;show(null);warn('')
  if(!file)return
  try{
   const result=await previewPortable(file)
   if(selected.current===file)show(result)
  }catch(e){if(selected.current===file)warn(e instanceof SyntaxError?s('Invalid project.','Proyecto no válido.'):e.message)}
 }
 async function load(){
  setBusy(true);warn('')
  try{
   let file=selected.current
   if(scan){
    const {scanPackage}=await loadScans()
    file=await scanPackage(scan,s)
   }
   opened(await importPortable(file))
  }catch(e){warn(e.message)}finally{setBusy(false)}
 }
 return <div className="exportBlock portable">
  <div className="portableChoices" role="group" aria-label={s('Import source','Origen de la importación')}>
   <button disabled={busy} aria-pressed={!scan} onClick={()=>source(false)}>{s('Project file','Archivo de proyecto')}</button>
   <button disabled={busy} aria-pressed={!!scan} onClick={()=>source(true)}>{s('Scanned people','Personas escaneadas')}</button>
  </div>
  {scan?<React.Suspense fallback={<small role="status">{s('Loading portraits…','Cargando retratos…')}</small>}>
   <ScannedPeople {...{scan,busy,s}} choose={next=>{select(next);warn('')}}/>
  </React.Suspense>:<>
   <p>{s('Open a copy in this workspace. Existing projects and files stay unchanged.','Abre una copia en este espacio. Los proyectos y archivos existentes no cambian.')}</p>
   <input aria-label={s('Portable project','Proyecto portátil')} type="file" accept=".forma3d" disabled={busy} onChange={e=>preview(e.target.files[0])}/>
   {content&&<><Contents content={content}/>{content.project.mode==='scene'&&<small>{s('Scene sources will also open as editable projects.','Las fuentes de la escena también se abrirán como proyectos editables.')}</small>}</>}
  </>}
  {error&&<p role="alert" className="warning long">{error}</p>}
  {busy&&save==='Saving…'&&<small role="status">{s('Saving your workspace before importing…','Guardando el espacio de trabajo antes de importar…')}</small>}
  <button className="primary full" disabled={busy||!(scan?scan.name:content)} onClick={load}><FolderOpen/>{busy?s('Opening…','Abriendo…'):s('Import as new copy','Importar como copia nueva')}</button>
 </div>
}
