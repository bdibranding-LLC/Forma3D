import React,{useEffect,useRef,useState} from 'react'
import {activeScope} from './workspaceSession.js'
import {Download,FolderOpen} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {asset,download} from './storage.js'
import {exportStem} from './exportName.js'
import {portableContent,portableBlob,previewPortable,isReference} from './portableProject.js'
import './portable.css'

function Contents({content}){
 const {language}=usePreferences(),es=language==='es'
 const {project,files}=content
 const refs=[...files.values()].filter(isReference).length
 return <div className="portableContents">
  <strong>{project.name}</strong>
  <small>{project.instances&&project.instances.length+(es?' elementos · ':' placements · ')}
   {files.size} {es?(files.size===1?'archivo':'archivos'):(files.size===1?'file':'files')} · {refs} {es?(refs===1?'referencia':'referencias'):(refs===1?'reference':'references')}</small>
  {!!files.size&&<details><summary>{es?'Archivos incluidos':'Included files'}</summary>
   <ul>{[...files.values()].map(f=><li key={f.key}>{f.name}</li>)}</ul>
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
   const blob=await portableBlob(content,async f=>{
    check()
    const r=await fetch(asset(f),{mode:'same-origin',redirect:'error',signal:controller.signal})
    if(!r.ok)throw Error(s('Missing file: ','Falta el archivo: ')+f.name)
    return new Uint8Array(await r.arrayBuffer())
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
  {content&&<Contents content={content}/>}
  <small>{s('Includes complete source files. Review their contents before sharing. Limit 256 MB.','Incluye archivos fuente completos. Revisa su contenido antes de compartir. Límite de 256 MB.')}</small>
  {!!empty&&<p className="warning">{s('No files or placements selected.','No se han seleccionado archivos o elementos.')}</p>}
  {(problem||error)&&<p role="alert" className="warning long">{problem||error}</p>}
  <button className="primary full" disabled={busy||!content||!!empty} onClick={save}><Download/>{busy?s('Packaging…','Preparando…'):s('Save .forma3d','Guardar .forma3d')}</button>
 </div>
}

export function OpenPortable({busy,setBusy,importPortable,opened}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const selected=useRef()
 const [content,show]=useState(null),[error,warn]=useState('')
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
  try{opened(await importPortable(selected.current))}catch(e){warn(e.message)}finally{setBusy(false)}
 }
 return <div className="exportBlock portable">
  <p>{s('Open a copy in this workspace. Existing projects and files stay unchanged.','Abre una copia en este espacio. Los proyectos y archivos existentes no cambian.')}</p>
  <input aria-label={s('Portable project','Proyecto portátil')} type="file" accept=".forma3d" disabled={busy} onChange={e=>preview(e.target.files[0])}/>
  {content&&<><Contents content={content}/>{content.project.mode==='scene'&&<small>{s('Scene sources will also open as editable projects.','Las fuentes de la escena también se abrirán como proyectos editables.')}</small>}</>}
  {error&&<p role="alert" className="warning long">{error}</p>}
  <button className="primary full" disabled={busy||!content} onClick={load}><FolderOpen/>{busy?s('Opening…','Abriendo…'):s('Import as new copy','Importar como copia nueva')}</button>
 </div>
}
