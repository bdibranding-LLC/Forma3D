import React,{useEffect,useRef,useState} from 'react'
import {AlertCircle,ArrowRight,Bookmark,Check,ChevronRight,Clock3,Copy,GitBranch,History,Images,LockKeyhole,RotateCcw,Save,Trash2,X} from 'lucide-react'
import {activeProject,addVersion,deleteVersion,undoVersionDeletion,makeVersion,restoreVersion,variantOf,versionsFor} from './versions'
import {api} from './storage'
import {hairStyles,steps,restoreOutfit,included,missingAsset} from './model'
import {beardStyle,beardStyles} from './beardStyles'
import {facialHairSettings} from './facialHair.js'
import {supported,snapshotHead} from './headLock'
import {lipMode} from './sculpt.js'
import {selectedHair} from './hair'
import {piercingSummary} from './piercings'
import {wristSummary} from './wristwear'
import {ringSummary} from './rings'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'

const date=(value,language)=>new Date(value).toLocaleString(language,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})
const has3D=p=>p.source==='brandon'||typeof p.hair==='string'||included(p).length>0
function describe(p,library,t){
 if(p.mode==='scene')return t('Scene mode')+' · '+t('{count} items',{count:p.instances.length})
 if(p.mode==='environment')return t(p.environment.kind==='room'?'Room':'Terrain')+' · '+p.environment.width+' × '+p.environment.depth+' m'
 if(p.mode==='object')return [t('Object mode'),p.files.length+' '+t(p.files.length===1?'file':'files')].join(' · ')
 const hair=typeof p.hair==='string'?selectedHair(library,p)?.label:p.source==='brandon'?hairStyles.find(([k])=>k===p.hair)?.[1]:null
 const beard=p.source==='brandon'?beardStyles.find(b=>b.id===beardStyle(p))?.label:null
 const {mustache,beardColor}=facialHairSettings(p)
 const groom=beard&&beardStyle(p)!=='shaved'?[beard,!mustache&&t('no mustache'),beardColor?.toUpperCase()].filter(Boolean).join(', '):beard
 const chain=p.necklace?.enabled?t(p.necklace.pendant?'{length} cm chain + pendant':'{length} cm chain',{length:p.necklace.length}):null
 return [hair,groom,lipMode(p)==='matched'?t('Photo match'):p.relaxedLips?t('Relaxed lips'):null,chain,piercingSummary(p),wristSummary(p),ringSummary(p),t(steps[p.stage]?.title),p.files.length?p.files.length+' '+t(p.files.length===1?'file':'files'):null].filter(Boolean).join(' · ')
}
function Dialog({label,children,close,styleName}){
 const ref=useRef()
 useEffect(()=>{const d=ref.current;d.showModal();return()=>d.close()},[])
 return <dialog className={styleName} aria-label={label} ref={ref}
   onCancel={e=>{e.preventDefault();close?.()}} onClick={e=>{if(e.target===ref.current)close?.()}}>
  <div className="modalInner">{children}</div>
 </dialog>
}

export function Conflict({resolve,copies}){
 const {language}=usePreferences(),t=translator(language),s=(en,es)=>language==='es'?es:en
 const [error,issue]=useState(''),[waiting,busy]=useState(false)
 async function act(action){
  busy(true)
  try{await resolve(action)}catch(e){issue(e.message);busy(false)}
 }
 return <Dialog label={t('Save conflict')} styleName="saveConflict">
  <div className="historyTitle"><AlertCircle/><h1>{t('Another tab saved changes')}</h1></div>
  <p>{s('Saving paused. Keep a separate copy of each listed project and its versions, or discard this tab’s edits.','Se pausó el guardado. Conserva una copia de cada proyecto de la lista y sus versiones o descarta los cambios de esta pestaña.')}</p>
  <ul className="conflictProjects">{copies.map(p=><li key={p.id}>{p.name}</li>)}</ul>
  <small>{s('Saved projects and shared library tags stay as they are.','Los proyectos guardados y las etiquetas de la biblioteca compartida se mantienen sin cambios.')}</small>
  {error&&<p role="alert" className="warning">{error}</p>}
  <button className="primary" disabled={waiting} onClick={()=>act('copy')}><Copy/>{copies.length===1?t('Keep my project as a copy'):s('Keep '+copies.length+' local copies','Conservar '+copies.length+' copias locales')}</button>
  <button className="outline" disabled={waiting} onClick={()=>act('reload')}>{t('Discard my edits and reload')}</button>
 </Dialog>
}

export default function HistoryDialog({p,db,setDb,save,open,library,compare,switchProject,restored,loading,assets,initialTab='versions'}){
 const {language,retention}=usePreferences()
 const t=translator(language),s=(en,es)=>language==='es'?es:en
 const [name,rename]=useState(''),[tab,select]=useState(initialTab),[list,backups]=useState(null)
 const [pending,setPending]=useState(null),[notice,note]=useState(null),[error,issue]=useState('')
 const [fetching,setFetching]=useState(null)
 const entries=versionsFor(db)
 const locked=p.source==='brandon'
 const copyOnly=!!missingAsset(p,assets)
 const close=()=>open(null)
 useEffect(()=>{
  if(tab!=='recovery')return
  let live=true
  api('recovery').then(({items})=>{if(live)backups(items.filter(v=>v.projectIds.includes(p.id)))})
   .catch(e=>{if(live)issue(e.message)})
  return()=>{live=false}
 },[p.id,tab,save])
 function checkpoint(e){
  e.preventDefault()
  if(!name.trim())return
  const entry=makeVersion(p,name)
  setDb(old=>addVersion(old,entry))
  rename('');note({text:t('Version added')});select('versions');setPending(null)
 }
 function variant(project){
  const copy=variantOf(db,project)
  switchProject(copy.id,copy)
 }
 async function recover(item){
  setFetching(item.id);issue('')
  try{
   const old=await api('recovery/'+item.id)
   const project=activeProject(old,p.id)
   if(!project)throw Error(t('This backup does not contain this project.'))
   const entry={...item,kind:'automatic',name:t('Autosave')+' · '+date(item.savedAt,language),createdAt:item.savedAt,project:snapshotHead(restoreOutfit(project))}
   setPending({entry,action:'review'})
  }catch(e){issue(e.message)}finally{setFetching(null)}
 }
 function commit(){
  const {action,entry}=pending
  if(action==='delete'){
   setDb(old=>deleteVersion(old,entry.id));setPending(null)
   note({text:t('Version removed')+' · '+entry.name,entry,index:entries.findIndex(v=>v.id===entry.id)})
   return
  }
  const before=makeVersion(p,t('Before restore')+' · '+entry.name,'automatic')
  setDb(old=>restoreVersion(old,entry,before))
  restored(entry)
 }
 function tools(entry){
  const missing=missingAsset(entry.project,assets)
  const usable=!missing&&supported(entry.project)
  return <div className="versionActions">
    {copyOnly?usable&&<button className="subtle" disabled={loading} onClick={()=>variant(entry.project)}><GitBranch/>{s('Open as a copy','Abrir como copia')}</button>:<>
    {has3D(p)&&has3D(entry.project)&&<button className="subtle" disabled={!usable} onClick={()=>compare(entry)}><Images/>{t('Compare')}</button>}
    <button className="subtle" disabled={!usable||loading} onClick={()=>setPending({entry,action:'restore'})}><RotateCcw/>{t('Restore')}</button>
    <button className="icon" title={t('Open as a new project')} aria-label={t('Create variant from {name}',{name:entry.name})} disabled={!usable||loading} onClick={()=>variant(entry.project)}><GitBranch/></button>
    {tab==='versions'&&<button className="icon" title={t('Delete version')} aria-label={t('Delete {name}',{name:entry.name})} onClick={()=>setPending({entry,action:'delete'})}><Trash2/></button>}
    </>}
    {!usable&&<small className="warning">{missing?t('This character needs the local {asset}.',{asset:t(missing)}):t('This version needs its original head revision.')}</small>}
   </div>
 }
 return <Dialog label={t('Version history')} styleName="historySheet" close={close}>
  <div className="row"><div className="historyTitle"><History/><h1>{t('Version history')}</h1></div><button className="icon" aria-label={t('Close history')} onClick={close}><X/></button></div>
  <div className="activeVersion">
   <div className="row"><strong>{p.name}</strong><small role="status">{save==='Saved locally'&&<Check/>}{t(save)}</small></div>
   <small>{describe(p,library,t)}</small>
   {copyOnly?<small>{s('Open a compatible version as a new project. The original will stay unchanged.','Abre una versión compatible como proyecto nuevo. El original se mantendrá sin cambios.')}</small>:<>
   <form onSubmit={checkpoint}>
    <input aria-label={t('Version name')} maxLength={72} placeholder={t('Name this version')} value={name} onChange={e=>rename(e.target.value)}/>
    <button className="primary" disabled={!name.trim()||loading}><Save/>{t('Save version')}</button>
   </form>
   <button className="versionLink" disabled={loading} onClick={()=>variant(p)}><GitBranch/>{t('Create editable variant')}</button>
   </>}
  </div>
  {locked&&!copyOnly&&<button className="sourceLock" onClick={()=>compare()}><LockKeyhole/><span><strong>{t('Original Meshy')}</strong><small>{t('Locked 3D reference · Compare with current')}</small></span><ChevronRight/></button>}
  <div className="historyTabs">{[['versions','Versions'],['recovery','Autosaves']].map(([key,label])=>
   <button key={key} aria-pressed={tab===key} onClick={()=>{setPending(null);select(key);note(null);issue('')}}>{t(label)}{key==='versions'&&<span>{entries.length}</span>}</button>)}</div>
  {notice&&!pending&&<div className="row versionNote">
   <span role="status">{notice.text}</span>
   {notice.entry&&<button className="textButton" onClick={()=>{
    setDb(old=>undoVersionDeletion(old,notice.entry,notice.index))
    note({text:s('Version restored','Versión recuperada')+' · '+notice.entry.name})
   }}><RotateCcw/>{t('Undo')}</button>}
  </div>}
  {error&&<p className="warning" role="alert">{error}</p>}
  {pending?<div className="confirmVersion">
   <strong>{pending.entry.name}</strong>
   <small>{describe(pending.entry.project,library,t)}</small>
   {pending.action==='review'?tools(pending.entry):<p>{t(pending.action==='delete'?'Remove this version from the history? The current project and uploaded files will stay in place.':'Restore this project’s settings and attached files? Forma3D will save your current version first. Other projects will stay in place.')}</p>}
   <div className="actions"><button onClick={()=>setPending(null)}>{t(pending.action==='review'?'Back to autosaves':'Cancel')}</button>
    {pending.action!=='review'&&<button className="primary" onClick={commit} disabled={loading}>{t(pending.action==='delete'?'Delete version':'Restore version')}<ArrowRight/></button>}</div>
  </div>:tab==='versions'?<div className="versionList">
   {!entries.length&&<p>{copyOnly?s('No versions saved. Check Autosaves for an earlier copy.','No hay versiones guardadas. Busca una copia anterior en los guardados automáticos.'):t('Save a version to compare it, restore it or open it as a separate project.')}</p>}
   {entries.map(v=><article key={v.id}>
    <div className="versionName">{v.kind==='automatic'?<Clock3/>:<Bookmark/>}<strong>{v.name}</strong></div>
    <small>{date(v.createdAt,language)} · {describe(v.project,library,t)}</small>{tools(v)}
   </article>)}
  </div>:<div className="versionList">
   <p>{s('Review this project in the last '+retention+' workspace backups. Switching projects alone does not use a backup.',
    'Revisa este proyecto en las últimas '+retention+' copias del espacio de trabajo. Cambiar de proyecto no ocupa una copia.')}</p>
   {!list&&!error&&<small>{t('Loading autosaves…')}</small>}
   {list?.length===0&&<small>{t('No earlier saves for this project yet.')}</small>}
   {list?.map(v=><button className="autoRow" key={v.id} disabled={!!fetching} onClick={()=>recover(v)}><Clock3/>{date(v.savedAt,language)}<span className="spacer"/>{fetching===v.id?t('Loading…'):<ChevronRight/>}</button>)}
  </div>}
 </Dialog>
}
