import React,{useEffect,useRef,useState} from 'react'
import {AlertCircle,ArrowRight,Bookmark,Check,ChevronRight,Clock3,Copy,GitBranch,History,Images,LockKeyhole,RotateCcw,Save,Trash2,X} from 'lucide-react'
import {activeProject,addVersion,deleteVersion,makeVersion,restoreVersion,variantOf,versionsFor} from './versions'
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

const date=t=>new Date(t).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'})
const has3D=p=>p.source==='brandon'||typeof p.hair==='string'||included(p).length>0
function describe(p,library){
 const hair=typeof p.hair==='string'?selectedHair(library,p)?.label:p.source==='brandon'?hairStyles.find(([k])=>k===p.hair)?.[1]:null
 const beard=p.source==='brandon'?beardStyles.find(b=>b.id===beardStyle(p))?.label:null
 const {mustache,beardColor}=facialHairSettings(p)
 const groom=beard&&beardStyle(p)!=='shaved'?[beard,!mustache&&'no mustache',beardColor?.toUpperCase()].filter(Boolean).join(', '):beard
 const chain=p.necklace?.enabled?p.necklace.length+' cm chain'+(p.necklace.pendant?' + pendant':''):null
 return [hair,groom,lipMode(p)==='matched'?'Photo match':p.relaxedLips?'Relaxed lips':null,chain,piercingSummary(p),wristSummary(p),ringSummary(p),steps[p.stage]?.title,p.files.length?p.files.length+' files':null].filter(Boolean).join(' · ')
}
function Dialog({label,children,close,styleName}){
 const ref=useRef()
 useEffect(()=>{const d=ref.current;d.showModal();return()=>d.close()},[])
 return <dialog className={styleName} aria-label={label} ref={ref}
   onCancel={e=>{e.preventDefault();close?.()}} onClick={e=>{if(e.target===ref.current)close?.()}}>
  <div className="modalInner">{children}</div>
 </dialog>
}

export function Conflict({resolve}){
 const [error,issue]=useState(''),[waiting,busy]=useState(false)
 async function act(action){
  busy(true)
  try{await resolve(action)}catch(e){issue(e.message);busy(false)}
 }
 return <Dialog label="Save conflict" styleName="saveConflict">
  <div className="historyTitle"><AlertCircle/><h1>Another tab saved changes</h1></div>
  <p>Saving has paused. Keep this character as a new copy alongside the latest saved projects, or discard this tab’s edits and reload the saved workspace.</p>
  <small>Making a copy preserves this character and its versions. Shared library tags come from the latest save.</small>
  {error&&<p role="alert" className="warning">{error}</p>}
  <button className="primary" disabled={waiting} onClick={()=>act('copy')}><Copy/>Keep my character as a copy</button>
  <button className="outline" disabled={waiting} onClick={()=>act('reload')}>Discard my edits and reload</button>
 </Dialog>
}

export default function HistoryDialog({p,db,setDb,save,open,library,compare,switchProject,restored,loading,assets}){
 const [name,rename]=useState(''),[tab,select]=useState('versions'),[list,backups]=useState(null)
 const [pending,setPending]=useState(null),[notice,note]=useState(''),[error,issue]=useState('')
 const [fetching,setFetching]=useState(null)
 const entries=versionsFor(db)
 const locked=p.source==='brandon'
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
  rename('');note('Version added');select('versions');setPending(null)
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
   if(!project)throw Error('This backup does not contain this character.')
   const entry={...item,kind:'automatic',name:'Autosave · '+date(item.savedAt),createdAt:item.savedAt,project:snapshotHead(restoreOutfit(project))}
   setPending({entry,action:'review'})
  }catch(e){issue(e.message)}finally{setFetching(null)}
 }
 function commit(){
  const {action,entry}=pending
  if(action==='delete'){
   setDb(old=>deleteVersion(old,entry.id));setPending(null);note('Version removed')
   return
  }
  const before=makeVersion(p,'Before restore · '+entry.name,'automatic')
  setDb(old=>restoreVersion(old,entry,before))
  restored(entry)
 }
 function tools(entry){
  const missing=missingAsset(entry.project,assets)
  const usable=!missing&&supported(entry.project)
  return <div className="versionActions">
    {has3D(p)&&has3D(entry.project)&&<button className="subtle" disabled={!usable} onClick={()=>compare(entry)}><Images/>Compare</button>}
    <button className="subtle" disabled={!usable||loading} onClick={()=>setPending({entry,action:'restore'})}><RotateCcw/>Restore</button>
    <button className="icon" title="Open as a new character" aria-label={'Create variant from '+entry.name} disabled={!usable||loading} onClick={()=>variant(entry.project)}><GitBranch/></button>
    {tab==='versions'&&<button className="icon" title="Delete version" aria-label={'Delete '+entry.name} onClick={()=>setPending({entry,action:'delete'})}><Trash2/></button>}
    {!usable&&<small className="warning">This version needs {missing?'the local '+missing:'its original head revision'}.</small>}
   </div>
 }
 return <Dialog label="Version history" styleName="historySheet" close={close}>
  <div className="row"><div className="historyTitle"><History/><h1>Version history</h1></div><button className="icon" aria-label="Close history" onClick={close}><X/></button></div>
  <div className="activeVersion">
   <div className="row"><strong>{p.name}</strong><small role="status">{save==='Saved locally'&&<Check/>}{save}</small></div>
   <small>{describe(p,library)}</small>
   <form onSubmit={checkpoint}>
    <input aria-label="Version name" maxLength={72} placeholder="Name this version" value={name} onChange={e=>rename(e.target.value)}/>
    <button className="primary" disabled={!name.trim()||loading}><Save/>Save version</button>
   </form>
   <button className="versionLink" disabled={loading} onClick={()=>variant(p)}><GitBranch/>Create editable variant</button>
  </div>
  {locked&&<button className="sourceLock" onClick={()=>compare()}><LockKeyhole/><span><strong>Original Meshy</strong><small>Locked 3D reference · Compare with current</small></span><ChevronRight/></button>}
  <div className="historyTabs">{[['versions','Versions'],['recovery','Autosaves']].map(([key,label])=>
   <button key={key} aria-pressed={tab===key} onClick={()=>{setPending(null);select(key);note('');issue('')}}>{label}{key==='versions'&&<span>{entries.length}</span>}</button>)}</div>
  {notice&&<span role="status" className="versionNote">{notice}</span>}
  {error&&<p className="warning" role="alert">{error}</p>}
  {pending?<div className="confirmVersion">
   <strong>{pending.entry.name}</strong>
   <small>{describe(pending.entry.project,library)}</small>
   {pending.action==='review'?tools(pending.entry):<p>{pending.action==='delete'?'Remove this version from the history? The current character and uploaded files will stay in place.':'Restore this character’s settings and attached files? Forma will save your current version first. Other characters will stay in place.'}</p>}
   <div className="actions"><button onClick={()=>setPending(null)}>{pending.action==='review'?'Back to autosaves':'Cancel'}</button>
    {pending.action!=='review'&&<button className="primary" onClick={commit} disabled={loading}>{pending.action==='delete'?'Delete version':'Restore version'}<ArrowRight/></button>}</div>
  </div>:tab==='versions'?<div className="versionList">
   {!entries.length&&<p>Save a version before trying a new look. You can compare it, restore it or open it as a separate character.</p>}
   {entries.map(v=><article key={v.id}>
    <div className="versionName">{v.kind==='automatic'?<Clock3/>:<Bookmark/>}<strong>{v.name}</strong></div>
    <small>{date(v.createdAt)} · {describe(v.project,library)}</small>{tools(v)}
   </article>)}
  </div>:<div className="versionList">
   <p>Earlier saves containing this character, from the last 30 workspace saves. Select a time to review it.</p>
   {!list&&!error&&<small>Loading autosaves…</small>}
   {list?.length===0&&<small>No earlier saves for this character yet.</small>}
   {list?.map(v=><button className="autoRow" key={v.id} disabled={!!fetching} onClick={()=>recover(v)}><Clock3/>{date(v.savedAt)}<span className="spacer"/>{fetching===v.id?'Loading…':<ChevronRight/>}</button>)}
  </div>}
 </Dialog>
}
