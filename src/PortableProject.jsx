import {say} from './locale.js'
import {translator} from './locale.js'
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
 const {language}=usePreferences(),tr=translator(language)
 const {project,files}=content
 const refs=[...files.values()].filter(isReference).length
 const formatter=new Intl.NumberFormat(language,{maximumFractionDigits:2})
 const size=n=>n==null?(tr('Unknown size')):
  n<1024?formatter.format(n)+' B':n<1024**2?formatter.format(n/1024)+' KiB':formatter.format(n/1024**2)+' MiB'
 return <div className="portableContents">
  <strong>{project.name}</strong>
  <small>{project.instances&&project.instances.length+(tr(' placements · '))}
   {files.size} {files.size===1?tr('file'):tr('files')} · {refs} {refs===1?tr('reference##count'):tr('references##count')}</small>
  {estimate&&<div className="portableEstimate" role="status" aria-live="polite">
   <strong>{estimate.unknown?(tr('At least')):(tr('Estimated'))} {size(estimate.total)} / 256 MiB</strong>
   <meter min={0} max={256} value={Math.min(256,estimate.total/1024**2)} aria-label={tr('Package size')}/>
   <small className={estimate.blocked?'warning':''}>{estimate.remaining<0?
    (tr('Over the limit by '))+size(-estimate.remaining):
    (estimate.unknown?(tr('Up to ')):'')+size(estimate.remaining)+(tr(' remaining'))}</small>
   {estimate.unknown>0&&<small className="warning">{tr('Files with unknown size')} · {estimate.unknown}. {tr('Checked when packaging.')}</small>}
   {estimate.tooLarge&&<small className="warning">{tr('A file exceeds the 200 MiB per-file limit.')}</small>}
   {estimate.largeManifest&&<small className="warning">{tr('Project metadata exceeds 4 MiB.')}</small>}
   {!!estimate.largest.length&&<><small>{tr('Largest files')}</small>
    {estimate.largest.map(f=><div key={f.key}><span>{f.name}</span><b>{size(f.bytes)}</b></div>)}</>}
  </div>}
  {!!files.size&&<details><summary>{tr('Included files')}</summary>
   <ul>{[...files.values()].map(f=><li key={f.key}>{f.name}{estimate&&' · '+size(content.sizes.get(f.key))}</li>)}</ul>
  </details>}
 </div>
}

export function PortableExport({project,busy,setBusy}){
 const preferences=usePreferences(),s=translator(preferences.language)
 const [hidden,showHidden]=useState(false),[references,showRefs]=useState(false),[error,warn]=useState('')
 const pending=useRef(null)
 useEffect(()=>()=>pending.current?.abort(),[])
 let content,problem
 try{content=portableContent(project,{hidden,references})}catch(e){problem=say(e.message)}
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
    if(r.status===413)throw Error(s('Project is too large to package.'))
    if(r.status===409)throw Error(s('The workspace or file changed. Reopen Export.'))
    if(!r.ok)throw Error(s('Missing file: ')+f.name)
    return r
   })
   check()
   download(blob,exportStem(project.name,preferences)+'.forma3d')
  }catch(e){if(!controller.signal.aborted)warn(say(e.message))}finally{pending.current=null;setBusy(false)}
 }
 return <div className="exportBlock portable">
  <h2>{s('Portable project')}</h2>
  <p>{s('Keep an editable copy with its models, textures and animations. Notes, history and app settings stay here.')}</p>
  <label><input type="checkbox" checked={hidden} disabled={busy} onChange={e=>{showHidden(e.target.checked);warn('')}}/>{s('Include hidden parts and placements')}</label>
  {project.mode!=='scene'&&<label><input type="checkbox" checked={references} disabled={busy} onChange={e=>{showRefs(e.target.checked);warn('')}}/>{s('Include reference photos and videos')}</label>}
  {content&&<Contents content={content} estimate={estimate}/>}
  <small>{s('Includes complete source files. Review their contents before sharing. Limit 256 MiB.')}</small>
  {!!empty&&<p className="warning">{s('No files or placements selected.')}</p>}
  {(problem||error)&&<p role="alert" className="warning long">{problem||error}</p>}
  <button className="primary full" disabled={busy||!content||!!empty||estimate?.blocked} onClick={save}><Download/>{busy?s('Packaging…'):s('Save .forma3d')}</button>
  {busy&&<button className="textButton" onClick={()=>pending.current?.abort()}>{s('Cancel')}</button>}
 </div>
}

export function OpenPortable({busy,setBusy,importPortable,opened,save,initial}){
 const {language}=usePreferences(),s=translator(language)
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
  }catch(e){if(selected.current===file)warn(e instanceof SyntaxError?s('Invalid project.'):say(e.message))}
 }
 // A file opened from Windows arrives already chosen.
 useEffect(()=>{if(initial)preview(initial)},[initial])
 async function load(){
  setBusy(true);warn('')
  try{
   let file=selected.current
   if(scan){
    const {scanPackage}=await loadScans()
    file=await scanPackage(scan,s)
   }
   opened(await importPortable(file))
  }catch(e){warn(say(e.message))}finally{setBusy(false)}
 }
 return <div className="exportBlock portable">
  <div className="portableChoices" role="group" aria-label={s('Import source')}>
   <button disabled={busy} aria-pressed={!scan} onClick={()=>source(false)}>{s('Project file')}</button>
   <button disabled={busy} aria-pressed={!!scan} onClick={()=>source(true)}>{s('Scanned people')}</button>
  </div>
  {scan?<React.Suspense fallback={<small role="status">{s('Loading portraits…')}</small>}>
   <ScannedPeople {...{scan,busy,s}} choose={next=>{select(next);warn('')}}/>
  </React.Suspense>:<>
   <p>{s('Open a copy in this workspace. Existing projects and files stay unchanged.')}</p>
   <input aria-label={s('Portable project')} type="file" accept=".forma3d" disabled={busy} onChange={e=>preview(e.target.files[0])}/>
   {initial&&selected.current===initial&&<small role="status">{initial.name}</small>}
   {content&&<><Contents content={content}/>{content.project.mode==='scene'&&<small>{s('Scene sources will also open as editable projects.')}</small>}</>}
  </>}
  {error&&<p role="alert" className="warning long">{error}</p>}
  {busy&&save==='Saving…'&&<small role="status">{s('Saving your workspace before importing…')}</small>}
  <button className="primary full" disabled={busy||!(scan?scan.name:content)} onClick={load}><FolderOpen/>{busy?s('Opening…'):s('Import as new copy')}</button>
 </div>
}
