import React,{useEffect,useRef,useState,useMemo} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUpRight,Box,CheckCircle2,ChevronDown,Circle, CircleDot,CloudCheck,Download,Folder,FolderOpen,Image as Picture, Menu,Mountain,PlaySquare,Plus,Shirt,UserRound,Bone,PersonStanding,ScanFace,X,AlertCircle,Check} from 'lucide-react'
import {steps,chapter,reviewed,isPhoto,isVideo,initialView,setPart,missingAsset} from './model'
import mark from './mark.svg?no-inline'
import {useWorkspace,upload} from './storage'
import Viewport from './Viewport'
import Inspector from './Inspector'
import Wardrobe from './Wardrobe.jsx'
import {CreateDialog,FilesDialog,ExportDialog} from './Panels'
import HairLibrary from './HairLibrary'
import HairlineEditor from './HairlineEditor'
import {hairlinePatch} from './hairline'
import {browseLibrary} from './hair'
import './style.css'
import './hair.css'
import './hairColor.css'
import './hairline.css'
import './render.css'
import './history.css'
import {History,Columns2,Undo2,Redo2} from 'lucide-react'
import HistoryDialog,{Conflict} from './History'
import Compare from './Compare'
import {editProject,travel,timeline,activeProject,versionsFor} from './versions'
import {pinHead} from './headLock'

const icons=[Picture,ScanFace,UserRound,Shirt,Bone,PersonStanding,Mountain,Box]
function Header({db,save,choose,open,retry,stepBack,compare,loading,missing}){
 const [show,setShow]=useState(false)
 const menu=useRef()
 useEffect(()=>{function close(e){if(!menu.current?.contains(e.target)||e.key==='Escape')setShow(false)}
 document.addEventListener('pointerdown',close);document.addEventListener('keydown',close)
 return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}},[])
 return <header>
  {!missing&&<button className="icon mobile" aria-label="Open workflow" onClick={()=>open('workflow')}><Menu/></button>}
  <div className="brand"><img src={mark} alt=""/>Forma</div><i className="separator"/>
  <div ref={menu} className="switcher">
   <button className="selectName" onClick={()=>setShow(!show)} aria-expanded={show}><Folder/><span>{db.projects.find(p=>p.id===db.current).name}</span><ChevronDown size={17}/></button>
   {show&&<div className="dropdown"><div className="menuTitle">Characters</div>{db.projects.map(c=><button key={c.id} onClick={()=>{choose(c.id);setShow(false)}}><span>{c.name}</span>{db.current===c.id&&<Check size={16}/>}</button>)}
    {!missing&&<button className="menuEnd" onClick={()=>{open('files');setShow(false)}}><FolderOpen/>Project settings</button>}</div>}
  </div>
  {!missing&&<div className="editBar">
   <button className="icon" aria-label="Undo" title="Undo (Ctrl+Z)" disabled={loading||!timeline(db).past.length} onClick={()=>stepBack(false)}><Undo2/></button>
   <button className="icon" aria-label="Redo" title="Redo (Ctrl+Y)" disabled={loading||!timeline(db).future.length} onClick={()=>stepBack(true)}><Redo2/></button>
   <button className="editLink" aria-label="Version history" title="Version history" onClick={()=>open('history')}><History/><span>History</span></button>
   <button className="editLink" aria-label="Compare" title="Compare references" onClick={()=>compare()}><Columns2/><span>Compare</span></button>
  </div>}
  <div className="spacer"/>
  {save==='Retry save'?<button className="warning" onClick={retry}><AlertCircle/>{save}</button>:<div className="save"><CloudCheck size={21}/>{save}</div>}
  <i className="separator second"/>
  <button className="outline create" aria-label="New character" onClick={()=>open('create')}><Plus/><span>New character</span></button>
  {!missing&&<button className="primary" aria-label="Export" onClick={()=>open('export')}><Download/>Export</button>}
 </header>
}

function Rail({p,go,open,drawer}){
 return <aside className={'rail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2>Workflow</h2><span>{p.done.length} / 8</span>{drawer&&<button aria-label="Close workflow" className="icon" onClick={()=>open(null)}><X/></button>}</div>
  <div className="progress"><div style={{width:(p.done.length*12.5)+'%'}}/></div>
  <nav aria-label="Workflow">{steps.map((s,i)=>{
    const Icon=icons[i],done=p.done.includes(i),current=p.stage===i
    return <button key={s.title} className={current?'selected':''} aria-current={current?'step':undefined} onClick={()=>go(i)}>
    <Icon className="stepIcon"/><span>{s.title}</span>{done?<CheckCircle2 className="completed"/>:current?<CircleDot className="here"/>:<Circle className="pending"/>}</button>
  })}</nav>
  <div className="railFooter">
   <button onClick={()=>open('files')}><Folder/>Project files</button>
   <a href={chapter(0)} target="_blank" rel="noreferrer"><PlaySquare/>Video guide<ArrowUpRight size={17}/></a>
  </div>
 </aside>
}

function App(){
 const {db,setDb,assets,save,error,conflict,resolveConflict,retry}=useWorkspace()
 const missing=db&&missingAsset(activeProject(db),assets)
 const [reference,setReference]=useState(null)
 const [epoch,resetEditor]=useState(0)
 const [modal,open]=useState(null),[mode,modeTo]=useState(null),[message,notify]=useState(''),[loading,busy]=useState(false)
 const [jobs,setJobs]=useState({}),[moves,setMoves]=useState([])
 const [hideBeard,setHideBeard]=useState(false)
 const [wardrobe,setWardrobe]=useState(false)
 useEffect(()=>setHideBeard(false),[db?.current,db?.projects.find(c=>c.id===db.current)?.stage])
 const [catalog,setCatalog]=useState(null)
 useEffect(()=>{
  if(!assets?.hair)return
  fetch('/hair/forma-tags.json').then(r=>{
   if(!r.ok)throw Error('Catalog missing')
   return r.json()
  }).then(setCatalog).catch(()=>setCatalog({error:true}))
 },[assets])
 const library=useMemo(()=>catalog?.styles?browseLibrary(catalog.styles,db?.hairTags):[],[catalog,db?.hairTags])
 function tagHair(root,change){
  setDb(prev=>{
   const hairTags={...prev.hairTags}
   if(change)hairTags[root]=change
   else delete hairTags[root]
   return {...prev,hairTags}
  })
 }
 useEffect(()=>{
  if(assets?.template&&assets.moves)fetch('/moves.json').then(r=>r.json()).then(setMoves).catch(()=>notify('Could not load the motion catalog.'))
 },[assets])
 useEffect(()=>{if(!message)return;const id=setTimeout(()=>notify(''),5200);return()=>clearTimeout(id)},[message])
 useEffect(()=>{const close=e=>{if(e.key==='Escape'&&!e.defaultPrevented)open(null)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[])
 function stepBack(redo){
   const next=travel(db,redo)
   if(next===db)return
   setDb(next)
   const target=activeProject(next)
   if(target.stage!==activeProject(db).stage)modeTo(initialView(target))
   resetEditor(n=>n+1)
   notify(redo?'Edit reapplied.':'Edit undone.')
 }
 useEffect(()=>{
   function shortcut(e){
    if(!db||missing||modal||conflict||loading||e.defaultPrevented||e.altKey||!(e.ctrlKey||e.metaKey))return
    if(e.target.closest?.('input,textarea,select,[contenteditable],dialog')||document.querySelector('dialog[open]'))return
    const key=e.key.toLowerCase()
    if(key==='z'||key==='y'){e.preventDefault();stepBack(key==='y'||e.shiftKey)}
   }
   window.addEventListener('keydown',shortcut)
   return()=>window.removeEventListener('keydown',shortcut)
 })
 if(!db)return <div className="boot">{error?<><p>Could not open your local projects. {error}</p><button className="primary" onClick={()=>location.reload()}>Retry</button></>:'Opening Forma…'}</div>
 const p=db.projects.find(c=>c.id===db.current)
 function update(change){
  const time=Date.now()
  setDb(old=>editProject(old,p.id,change,time))
 }
 function switchProject(id,newP){
  setWardrobe(false)
  const target=newP||db.projects.find(c=>c.id===id)
  setDb(old=>({...old,current:id,projects:newP?[...old.projects,pinHead(newP)]:old.projects}))
  modeTo(initialView(target));open(null);window.scrollTo(0,0)
 }
 function go(i){
  setWardrobe(false)
  update({stage:i});open(null)
  modeTo(i===0?'Portrait':initialView({...p,stage:i}));window.scrollTo(0,0)
  if(i===0||i===2&&p.source==='brandon')update({active:p.files.find(f=>isPhoto(f)&&f.stage===i)?.key||null})
  if(i===6){const img=p.files.find(f=>isPhoto(f)&&f.stage===6);if(img){modeTo('Portrait');update({active:img.key})}}
 }
 function complete(){
  const r=reviewed(p);update(r)
  if(r.stage!==p.stage)go(r.stage)
  else notify(r.done.includes(p.stage)?(r.done.length===8?'All eight steps reviewed.':'Step completed. Review any remaining steps.'):'Step reopened.')
 }
 function focus(f){
  setWardrobe(false)
  update({active:f.key,stage:f.stage});modeTo(isPhoto(f)?'Portrait':isVideo(f)?'Motion':'3D model');open(null);window.scrollTo(0,0)
 }
 async function add(files,kind){
  if(!files.length||loading)return
  busy(true)
  try{
   for(const file of files){
    const item=await upload(file,kind,p.stage)
    update(old=>({files:setPart(old,item),active:item.key}))
    if(db.current===p.id)modeTo(isPhoto(item)?'Portrait':isVideo(item)?'Motion':'3D model')
   }
   notify(files.length===1?'File added to '+p.name+'.':files.length+' files added to '+p.name+'.')
  }catch(e){notify(e.message)}finally{busy(false)}
 }
 function compare(entry=null){notify('');setReference(entry);open('compare')}
 function showRestored(project){
  resetEditor(n=>n+1);open(null);modeTo(initialView(project))
 }
 const common={p,assets,update,add,open,focus,modeTo,notify,loading,moves,mode:mode||initialView(p),library,catalogError:catalog?.error,compare,hideBeard,setHideBeard}
 const preview=hideBeard&&p.stage===1&&p.source==='brandon'?{...p,beard:'shaved'}:p
 return <div className="shell">
  {!missing&&modal==='compare'?<Compare {...common} p={preview} versions={versionsFor(db)} reference={reference} save={save} close={()=>open(null)}/>:<>
  <Header db={db} save={save} choose={switchProject} open={open} retry={retry} compare={compare} stepBack={stepBack} loading={loading} missing={missing}/>
  {missing?<section className="empty">
   <h2>This character needs the local {missing}.</h2>
   <p>Restore the files and rebuild Forma, or switch to another character.</p>
   <button className="primary" onClick={()=>open('create')}><Plus/>Create a blank character</button>
  </section>:wardrobe&&p.stage===3&&modal!=='workflow'?<Wardrobe key={p.id} {...common} projects={db.projects}
    close={()=>setWardrobe(false)}/>:<main>
   {modal==='workflow'&&<button className="shade" aria-label="Dismiss" onClick={()=>open(null)}/>}
   <Rail p={p} go={go} open={open} drawer={modal==='workflow'}/>
   <Viewport key={p.id} {...common} preview={preview}/>
   <Inspector key={p.id+p.stage+'-'+epoch} {...common} complete={complete} wardrobe={()=>{modeTo('3D model');setWardrobe(true)}}/>
  </main>}
  </>}
  {modal==='history'&&<HistoryDialog {...common} db={db} setDb={setDb} save={save} switchProject={switchProject}
   restored={entry=>{showRestored(entry.project);notify('Restored “'+entry.name+'”. Your previous version is in History.')}}/>}
  {modal==='create'&&<CreateDialog {...common} projects={db.projects} create={c=>switchProject(c.id,c)}/>}
  {modal==='files'&&<FilesDialog {...common} projects={db.projects}/>}
  {modal==='hair'&&<HairLibrary {...common} tagHair={tagHair}/>}
  {modal==='hairline'&&<HairlineEditor p={p} onCancel={()=>open(null)} onApply={line=>{
   update({...hairlinePatch(p,line),active:null});modeTo('3D model');open(null);window.scrollTo(0,0)
  }}/>}
  {modal==='export'&&<ExportDialog {...common} job={jobs[p.id]} onJob={j=>setJobs(old=>({...old,[p.id]:j}))}/>}
  {message&&<div className="toast" role="status">{message}<button aria-label="Dismiss message" onClick={()=>notify('')}><X size={16}/></button></div>}
  {conflict&&<Conflict resolve={async action=>{const chosen=await resolveConflict(action);showRestored(chosen);notify(action==='copy'?'Local edits opened in a new character.':'Loaded the latest workspace.')}}/>}
 </div>
}
createRoot(document.getElementById('root')).render(<App/>)
