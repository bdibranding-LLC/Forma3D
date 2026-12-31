import {say} from './locale.js'
import React,{useEffect,useLayoutEffect,useRef,useState,useMemo} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowUpRight,Box,CheckCircle2,ChevronDown,Circle, CircleDot,Download,Folder,FolderOpen,Image as Picture, Menu,Mountain,PlaySquare,Plus,Shirt,UserRound,Bone,PersonStanding,ScanFace,X,Check} from 'lucide-react'
import {character,steps,chapter,reviewed,isPhoto,isVideo,initialView,missingAsset} from './model'
import {attachImport} from './importCleanup.js'
import ImportCleanup,{useImportCleanup} from './ImportCleanup.jsx'
import {importBatch,runImportBatch} from './importBatch.js'
import ImportResults from './ImportResults.jsx'
import mark from './mark.svg?no-inline'
import {useWorkspace,upload} from './storage'
import {openEditor,editorHeaders} from './editorSession.js'
import Viewport from './Viewport'
import Inspector from './Inspector'
import Wardrobe from './Wardrobe.jsx'
import {CreateDialog,FilesDialog,ExportDialog,Modal} from './Panels'
import {OpenPortable} from './PortableProject.jsx'
import HairLibrary from './HairLibrary'
import HairlineEditor from './HairlineEditor'
import {hairlinePatch} from './hairline'
import {Presets} from './Presets.jsx'
import {presetList,addPreset,removePreset} from './assetPack.js'
import {Package} from 'lucide-react'
const AssetPacks=React.lazy(()=>import('./AssetPacks.jsx'))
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
import {Settings as SettingsIcon} from 'lucide-react'
import {Preferences,usePreferences} from './preferences.jsx'
import AppSettings from './AppSettings.jsx'
import PerformanceOverlay from './PerformanceOverlay.jsx'
import EditorErrors from './EditorErrors.jsx'
import UpdateNotice from './UpdateNotice.jsx'
import FirstProject from './FirstProject.jsx'
import {sampleName,writeGuide} from './firstProject.js'
import {watchErrors} from './problemReport.js'
import ProjectPicker from './ProjectPicker.jsx'
import StartupRecovery from './StartupRecovery.jsx'
import {attachGenerated,newAssembly,walkingProject} from './generatedModel.js'
import {armProject} from './armProjects.js'
import {objectFileKind,objectProject,OBJECT_STAGE} from './objectModel.js'
import ObjectWorkspace from './ObjectWorkspace.jsx'
import EnvironmentWorkspace from './EnvironmentWorkspace.jsx'
import {Layers3,Keyboard} from 'lucide-react'
import Shortcuts from './Shortcuts.jsx'
import {asksForShortcuts} from './shortcuts.js'
import {returnDialogFocus} from './dialogFocus.js'
import SceneWorkspace,{PlaceDialog} from './SceneWorkspace.jsx'
import {addInstance,libraryProjects,sceneLimit} from './sceneModel.js'
import {translator,useAppearance} from './locale.js'
import './appearance.css'
import './settings.css'
import SaveStatus from './SaveStatus.jsx'
import {convertModel} from './modelFormats.js'

const icons=[Picture,ScanFace,UserRound,Shirt,Bone,PersonStanding,Mountain,Box]
const settingsTabs={settings:'blender',reportProblem:'about',apiKeys:'keys',gameSettings:'game',generalSettings:'general',storageSettings:'storage'}
function Header({db,save,saveIssue,choose,open,retry,stepBack,compare,loading,missing,browse}){
 const {language}=usePreferences(),t=translator(language)
 const current=activeProject(db),scene=current.mode==='scene'
 const [show,setShow]=useState(false)
 const menu=useRef()
 useEffect(()=>{function close(e){if(!menu.current?.contains(e.target)||e.key==='Escape')setShow(false)}
 document.addEventListener('pointerdown',close);document.addEventListener('keydown',close)
 return ()=>{document.removeEventListener('pointerdown',close);document.removeEventListener('keydown',close)}},[])
 return <header>
  {!missing&&<button className="icon mobile" aria-label={t(scene?'Open asset library':current.mode==='environment'?'Environment presets':'Open workflow')} onClick={()=>open('workflow')}><Menu/></button>}
  <div className="brand"><img src={mark} alt=""/>Forma3D</div><i className="separator"/>
  <div ref={menu} className="switcher">
   <button className="selectName" onClick={()=>setShow(!show)} aria-expanded={show}><Folder/><span>{db.projects.find(p=>p.id===db.current).name}</span><ChevronDown size={17}/></button>
   {show&&<div className="dropdown">
    <button className="menuTitle" disabled={loading||save!=='Saved locally'} onClick={browse}><FolderOpen/>{translator(language)('Browse projects')}</button>
    <button disabled={loading} onClick={()=>{open('portable');setShow(false)}}><FolderOpen/>{translator(language)('Open .forma3d')}</button>
    {db.projects.map(c=><button className="projectChoice" key={c.id} onClick={()=>{choose(c.id);setShow(false)}}>{c.mode==='scene'?<Layers3 aria-label={t('Scene mode')}/>:c.mode==='environment'?<Mountain aria-label={t('Environment mode')}/>:c.mode==='object'?<Box aria-label={t('Object mode')}/>:<UserRound aria-label={t('Character mode')}/>}<span>{c.name}</span>{db.current===c.id&&<Check size={16}/>}</button>)}
    {!missing&&libraryProjects([current]).length>0&&<button className="menuEnd" onClick={()=>{open('place');setShow(false)}}><Layers3/>{t('Add to scene')}</button>}
    <button className="menuEnd" disabled={loading} onClick={()=>{open('packs');setShow(false)}}><Package/>{t('Asset packs')}</button>
    {!missing&&<button className="menuEnd" onClick={()=>{open('files');setShow(false)}}><FolderOpen/>{t('Project settings')}</button>}
    <button onClick={()=>{open('settings');setShow(false)}}><SettingsIcon/>{t('App settings')}</button>
    <button onClick={()=>{open('shortcuts');setShow(false)}}><Keyboard/>{translator(language)('Keyboard shortcuts')}</button></div>}
  </div>
  {!missing&&<div className="editBar">
   <button className="icon" aria-label={t('Undo')} title={t('Undo (Ctrl+Z)')} disabled={loading||!timeline(db).past.length} onClick={()=>stepBack(false)}><Undo2/></button>
   <button className="icon" aria-label={t('Redo')} title={t('Redo (Ctrl+Y)')} disabled={loading||!timeline(db).future.length} onClick={()=>stepBack(true)}><Redo2/></button>
   <button className="editLink" aria-label={t('Version history')} title={t('Version history')} onClick={()=>open('history')}><History/><span>{t('History')}</span></button>
   {!scene&&current.mode!=='environment'&&<button className="editLink" aria-label={t('Compare')} title={t('Compare references')} onClick={()=>compare()}><Columns2/><span>{t('Compare')}</span></button>}
  </div>}
  <div className="spacer"/>
  <SaveStatus save={save} issue={saveIssue} retry={retry}/>
  <button className="icon appSettingsButton" aria-label={t('Settings')} title={t('App settings')} onClick={()=>open('settings')}><SettingsIcon/></button>
  <i className="separator second"/>
  <button className="outline create" aria-label={t('New project')} onClick={()=>open('create')}><Plus/><span>{t('New project')}</span></button>
  {!missing&&<button className="primary" aria-label={t('Export')} onClick={()=>open('export')}><Download/>{t('Export')}</button>}
 </header>
}

function Rail({p,go,open,drawer}){
 const {localOnly,language}=usePreferences(),t=translator(language)
 return <aside className={'rail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2>{t('Workflow')}</h2><span>{p.done.length} / 8</span>{drawer&&<button aria-label={t('Close workflow')} className="icon" onClick={()=>open(null)}><X/></button>}</div>
  <div className="progress"><div style={{width:(p.done.length*12.5)+'%'}}/></div>
  <nav aria-label={t('Workflow')}>{steps.map((s,i)=>{
    const Icon=icons[i],done=p.done.includes(i),current=p.stage===i
    return <button key={s.title} className={current?'selected':''} aria-current={current?'step':undefined} onClick={()=>go(i)}>
    <Icon className="stepIcon"/><span>{t(s.title)}</span>{done?<CheckCircle2 className="completed"/>:current?<CircleDot className="here"/>:<Circle className="pending"/>}</button>
  })}</nav>
  <div className="railFooter">
   <button onClick={()=>open('files')}><Folder/>{t('Project files')}</button>
   {!localOnly&&<a href={chapter(0)} target="_blank" rel="noreferrer"><PlaySquare/>{t('Video guide')}<ArrowUpRight size={17}/></a>}
  </div>
 </aside>
}

function App(){
 const {db,setDb,summary,openSelection,assets,save,saveIssue,error,conflict,copies,resolveConflict,retry,preferences,configure,flush,savedRevision,choosing,showProjects,importPortable}=useWorkspace()
 const renderRequest=useRef(null)
 const modelRef=useRef(null)
 useAppearance(preferences)
 const t=translator(preferences.language)
 const missing=db&&missingAsset(activeProject(db),assets)
 const [reference,setReference]=useState(null)
 const [epoch,resetEditor]=useState(0)
 const [modal,open]=useState(null),[mode,modeTo]=useState(null),[message,notify]=useState(''),[loading,busy]=useState(false)
 const [jobs,setJobs]=useState({}),[moves,setMoves]=useState([])
 const {review,inspect}=useImportCleanup(preferences)
 const [importResults,showResults]=useState(null)
 const currentDb=useRef(db)
 useLayoutEffect(()=>{currentDb.current=db},[db])
 useEffect(()=>{
  function reconnect(){
   if(!location.hash.startsWith('#open='))return
   const fail=()=>notify(t('Open a fresh link from the Forma3D terminal.'))
   openEditor().then(ok=>ok?notify(t('Editor connected.')):fail(),fail)
  }
  window.addEventListener('hashchange',reconnect)
  return ()=>window.removeEventListener('hashchange',reconnect)
 },[preferences.language])
 const [hideBeard,setHideBeard]=useState(false)
 const [wardrobe,setWardrobe]=useState(false)
 useEffect(()=>setHideBeard(false),[db?.current,db?.projects.find(c=>c.id===db.current)?.stage])
 const [catalog,setCatalog]=useState(null)
 const loaded=!!db
 // Pick up a project file the user opened from Windows, once per page.
 const [offered,setOffered]=useState(null)
 const waiting=useRef(false),ready=loaded||!!summary
 useEffect(()=>{
  if(!ready)return
  fetch('/api/opened-file',{headers:editorHeaders(),redirect:'error',mode:'same-origin'}).then(async res=>{
   if(res.status!==200)return
   const name=decodeURIComponent(res.headers.get('X-Forma-Name')||'')||'Project.forma3d'
   setOffered(new File([await res.blob()],name))
   waiting.current=true
  }).catch(()=>{})
 },[ready])
 // From the startup list, open the workspace first, as its own button does.
 useEffect(()=>{
  if(!offered||!waiting.current||loading)return
  waiting.current=false
  if(loaded)open('portable')
  else fromPicker(null,'portable')
 },[offered,loaded,loading])
 useEffect(()=>{
  if(!loaded||!assets?.hair)return
  fetch('/hair/forma-tags.json').then(r=>{
   if(!r.ok)throw Error('Catalog missing')
   return r.json()
  }).then(setCatalog).catch(()=>setCatalog({error:true}))
 },[assets,loaded])
 const library=useMemo(()=>catalog?.styles?browseLibrary(catalog.styles,db?.hairTags):[],[catalog,db?.hairTags])
 const presetStore=useMemo(()=>({
  list:presetList(db),
  // The first call reports a problem to the caller; the second applies it to the latest workspace.
  save(kind,name,data){addPreset(db,kind,name,data);setDb(old=>addPreset(old,kind,name,data))},
  remove(id){setDb(old=>removePreset(old,id))}
 }),[db?.presets])
 function tagHair(root,change){
  setDb(prev=>{
   const hairTags={...prev.hairTags}
   if(change)hairTags[root]=change
   else delete hairTags[root]
   return {...prev,hairTags}
  })
 }
 useEffect(()=>{
  if(loaded&&assets?.template&&assets.moves)fetch('/moves.json').then(r=>r.json()).then(setMoves).catch(()=>notify(t('Could not load the motion catalog.')))
 },[assets,loaded])
 useEffect(()=>{if(!message)return;const id=setTimeout(()=>notify(''),5200);return()=>clearTimeout(id)},[message])
 useEffect(()=>{const close=e=>{if(e.key==='Escape'&&!e.defaultPrevented&&!document.querySelector('dialog[open]'))open(null)};window.addEventListener('keydown',close);return()=>window.removeEventListener('keydown',close)},[])
 function stepBack(redo){
   const next=travel(db,redo)
   if(next===db)return
   setDb(next)
   const target=activeProject(next)
   if(target.mode==='object'||target.stage!==activeProject(db).stage)modeTo(initialView(target))
   resetEditor(n=>n+1)
   notify(redo?t('Edit reapplied.'):t('Edit undone.'))
 }
 useEffect(()=>{
   function shortcut(e){
    if(db&&!choosing&&!modal&&!conflict&&!document.querySelector('dialog[open]')&&asksForShortcuts(e)){e.preventDefault();open('shortcuts');return}
    if(!db||choosing||missing||modal||conflict||loading||e.defaultPrevented||e.altKey||!(e.ctrlKey||e.metaKey))return
    if(e.target.closest?.('input,textarea,select,[contenteditable],dialog')||document.querySelector('dialog[open]'))return
    const key=e.key.toLowerCase()
    if(key==='z'||key==='y'){e.preventDefault();stepBack(key==='y'||e.shiftKey)}
   }
   window.addEventListener('keydown',shortcut)
   return()=>window.removeEventListener('keydown',shortcut)
 })
 async function fromPicker(id,action){
  if(loading)return
  busy(true);open(null);notify('')
  try{
   const result=await openSelection(id)
   if(!result)return
   if(result.summary)return notify(translator(preferences.language)('Projects changed. Review the updated list and choose again.'))
   if(action==='sample')await openSample(result.db.projects)
   else if(action)open(action)
   else{modeTo(initialView(activeProject(result.db)));window.scrollTo(0,0)}
  }finally{busy(false)}
 }
 // Adds Scout as an ordinary character project and starts the guide on it.
 async function openSample(projects){
  busy(true);open(null)
  try{
   const reply=await fetch('/api/sample',{headers:editorHeaders(),redirect:'error',mode:'same-origin'})
   if(!reply.ok)throw Error((await reply.json().catch(()=>null))?.error||t('Could not open the Scout sample.'))
   const mesh=await upload(new File([await reply.blob()],'Scout.glb',{type:'model/gltf-binary'}),'Body',3)
   const base=character(sampleName(projects))
   const sample={...base,stage:3,...attachImport(base,mesh,null)}
   setDb(old=>({...old,current:sample.id,projects:[...old.projects,pinHead(sample)]}))
   showProjects(false);setWardrobe(false);modeTo('3D model');window.scrollTo(0,0)
   writeGuide({project:sample.id,done:[],closed:false})
  }catch(e){notify(say(e.message))}finally{busy(false)}
 }
 const settings=settingsTabs[modal]&&<AppSettings initialTab={settingsTabs[modal]} project={db?activeProject(db):null} projects={db?.projects||summary?.projects||[]} save={save} flush={flush} loading={loading}
   close={()=>open(null)} recovery={db?()=>open('recovery'):summary?()=>fromPicker(null,'recovery'):null}
   changed={next=>{if((!db&&!summary)||next.reload){location.reload();return}
    configure(next.preferences);open(null);notify(translator(next.preferences.language)('Settings saved'))}}/>
 if(summary)return <Preferences.Provider value={preferences}><div className="shell">
  {/* No project is open here, so there is nothing left to save. */}
  <UpdateNotice save="Saved locally"/>
  <ProjectPicker db={summary} choose={id=>fromPicker(id)} busy={loading} notice={message}
   open={action=>settingsTabs[action]?open(action):fromPicker(null,action)}/>
  {settings}
 </div></Preferences.Provider>
 if(!db)return <Preferences.Provider value={preferences}><div className="boot">{error?<><p>{t('Could not open your local projects.')} {error}</p>
  <button className="primary" onClick={()=>location.reload()}>{t('Retry')}</button>
  <button className="outline" onClick={()=>open('startupRecovery')}>{translator(preferences.language)('Open a backup')}</button>
  <button className="outline" onClick={()=>open('settings')}>{t('Settings')}</button>
  {modal==='startupRecovery'&&<StartupRecovery close={()=>open(null)}/>}{settings}</>:t('Opening Forma3D…')}</div></Preferences.Provider>
 const p=db.projects.find(c=>c.id===db.current)
 function update(change){
  const time=Date.now()
  setDb(old=>editProject(old,p.id,change,time))
 }
 function switchProject(id,newP){
  showProjects(false)
  setWardrobe(false)
  const target=newP||db.projects.find(c=>c.id===id)
  if(newP||id!==db.current)setDb(old=>({...old,current:id,projects:newP?[...old.projects,pinHead(newP)]:old.projects}))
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
  else notify(r.done.includes(p.stage)?(r.done.length===8?t('All eight steps reviewed.'):t('Step completed. Review any remaining steps.')):t('Step reopened.'))
 }
 function focus(f){
  setWardrobe(false)
  update({active:f.key,stage:f.stage});modeTo(isPhoto(f)?'Portrait':isVideo(f)?'Motion':'3D model');open(null);window.scrollTo(0,0)
 }
 function add(files,kind){
  if(!files.length||loading)return
  return importFiles(importBatch(p,files,kind))
 }
 async function importFiles(batch,replacement){
  if(loading)return
  showResults(null)
  busy(true)
  try{
   let missing=0
   const result=await runImportBatch(batch,async file=>{
    file=await convertModel(file)
    missing+=file.missingPictures||0
    const type=batch.mode==='object'?objectFileKind(file.name):batch.kind
    if(!type)throw Error(t('Choose a GLB, OBJ, VRM, USD, PNG, JPEG or WebP file.'))
    const item=await upload(file,type,batch.stage)
    const copy=await inspect(item)
    const current=currentDb.current,project=activeProject(current,batch.id)
    if(!project)throw Error(translator(preferences.language)('The original project is no longer available.'))
    const time=Date.now()
    setDb(old=>editProject(old,batch.id,target=>{
     const patch=attachImport(target,item,copy)
     return target.stage===batch.stage?patch:{files:patch.files}
    },time))
    if(current.current===batch.id&&project.stage===batch.stage)modeTo(isPhoto(item)?'Portrait':isVideo(item)?'Motion':'3D model')
   },replacement)
   if(result.rows.length===1&&result.rows[0].added)notify(missing?t('File added. Pictures stored outside the file were left out.'):t('File added to {name}.',{name:batch.name}))
   else showResults(result)
  }finally{busy(false)}
 }
 async function reviewImport(item){
  if(loading)return
  busy(true)
  try{
   const copy=await inspect(item,true)
   if(copy){
    update(old=>attachImport(old,item,copy))
    modeTo('3D model')
   }
  }catch(e){notify(say(e.message))}finally{busy(false)}
 }
 function compare(entry=null){showProjects(false);notify('');setReference(entry);open('compare')}
 function showRestored(project){
  showProjects(false);resetEditor(n=>n+1);open(null);modeTo(initialView(project))
 }
 function addGenerated(job){
  if(p.source==='brandon'){
   const project=newAssembly(db.projects,job)
   switchProject(project.id,project)
  }else update(old=>attachGenerated(old,job))
  modeTo('3D model')
 }
 function addWalk(file,asset){
  const project=walkingProject(db.projects,p,file,asset)
  switchProject(project.id,project)
 }
 function addPerformance(file,asset,value){
  const project=armProject(db.projects,p,file,asset,value)
  switchProject(project.id,project)
 }
 function placeInScene(target){
  const patch=addInstance(target,p)
  setDb(old=>({...editProject(old,target.id,patch,Date.now()),current:target.id}))
  setWardrobe(false);modeTo('3D model');open(null);window.scrollTo(0,0)
 }
 async function importAsset(file,kind,point){
  if(!file||loading||p.instances.length>=sceneLimit)return
  busy(true)
  try{
   file=await convertModel(file)
   if(objectFileKind(file.name)!=='Prop')throw Error(t('Choose a GLB, OBJ, VRM or USD file.'))
   const object=kind==='object'
   const mesh=await upload(file,object?'Prop':'Body',object?OBJECT_STAGE:3)
   const stem=file.name.replace(/\.[^.]+$/,'').trim().slice(0,54)||t('Model')
   const names=new Set(db.projects.map(c=>c.name.toLowerCase()))
   let name=stem,n=2
   while(names.has(name.toLowerCase()))name=stem+' '+n++
   const copy=await inspect(mesh)
   const base=object?objectProject(name):character(name)
   const source={...base,stage:mesh.stage,...attachImport(base,mesh,copy)}
   const time=Date.now()
   const patch=addInstance(p,source,point)
   setDb(old=>{
    const next=editProject(old,p.id,scene=>scene.instances.length<sceneLimit?
     {instances:[...scene.instances,patch.instances.at(-1)],active:patch.active}:{},time)
    return {...next,projects:[...next.projects,source]}
   })
   open(null)
  }catch(e){notify(say(e.message))}finally{busy(false)}
 }
 const common={p,assets,renderRequest,modelRef,update,add,reviewImport,addGenerated,addWalk,addPerformance,open,focus,modeTo,notify,loading,moves,mode:mode||initialView(p),library,catalogError:catalog?.error,compare,hideBeard,setHideBeard}
 const preview=hideBeard&&p.stage===1&&p.source==='brandon'?{...p,beard:'shaved'}:p
 return <Preferences.Provider value={preferences}><Presets.Provider value={presetStore}><div className="shell">
  <PerformanceOverlay/>
  <UpdateNotice save={save}/>
  {!choosing&&!missing&&<FirstProject project={p} versions={versionsFor(db)} modal={modal} busy={loading}
   fresh={db.projects.length===1&&!p.files.length} start={()=>openSample(db.projects)}/>}
  <EditorErrors language={preferences.language} resetKey={p.id+'|'+choosing} where={(p.mode||'character')+', '+(choosing?'projects':mode||'stage '+p.stage)} flush={flush}
   undo={timeline(db).past.length?()=>stepBack(false):null} browse={choosing?null:()=>showProjects(true)}>
  {choosing?<ProjectPicker db={db} choose={switchProject} open={action=>action==='sample'?openSample(db.projects):open(action)}/>:
   !missing&&modal==='compare'?<Compare {...common} p={preview} versions={versionsFor(db)} reference={reference} save={save} close={()=>open(null)}/>:<>
  <Header db={db} save={save} saveIssue={saveIssue} choose={switchProject} open={open} retry={retry} compare={compare} stepBack={stepBack} loading={loading} missing={missing} browse={()=>showProjects(true)}/>
  {missing?<section className="empty">
   <h2>{t('This character needs the local {asset}.',{asset:t(missing)})}</h2>
   <p>{translator(preferences.language)('Check for a compatible version or restore the missing files.')}</p>
   <button className="primary" onClick={()=>open('history')}><History/>{t('Version history')}</button>
   <button className="outline" onClick={()=>open('create')}><Plus/>{t('Create a blank character')}</button>
  </section>:p.mode==='scene'?<SceneWorkspace key={p.id} {...common} projects={db.projects} choose={switchProject} drawer={modal==='workflow'} importAsset={importAsset}/>:
   p.mode==='environment'?<EnvironmentWorkspace key={p.id} {...common} drawer={modal==='workflow'}/>:
   p.mode==='object'?<ObjectWorkspace key={p.id} {...common} drawer={modal==='workflow'}/>:wardrobe&&p.stage===3&&modal!=='workflow'?<Wardrobe key={p.id} {...common} projects={db.projects}
    close={()=>setWardrobe(false)}/>:<main>
   {modal==='workflow'&&<button className="shade" aria-label={t('Dismiss')} onClick={()=>open(null)}/>}
   <Rail p={p} go={go} open={open} drawer={modal==='workflow'}/>
   <Viewport key={p.id} {...common} preview={preview}/>
   <Inspector key={p.id+p.stage+'-'+epoch} {...common} complete={complete} wardrobe={()=>{modeTo('3D model');setWardrobe(true)}}/>
  </main>}
  </>}
  {settings}
  {modal==='portable'&&<Modal title={translator(preferences.language)('Open .forma3d')} open={()=>{if(!loading)open(null)}}>
   <OpenPortable busy={loading} save={save} setBusy={busy} importPortable={importPortable} initial={offered} opened={project=>{
    setWardrobe(false);showRestored(project);notify((translator(preferences.language)('Opened copy · '))+project.name)
   }}/>
  </Modal>}
  {review&&<ImportCleanup key={review.id} review={review}/>}
  {importResults&&<ImportResults batch={importResults} project={activeProject(db,importResults.id)} retry={importFiles} close={()=>showResults(null)}/>}
  {(modal==='history'||modal==='recovery')&&<HistoryDialog {...common} initialTab={modal==='recovery'?'recovery':'versions'} db={db} setDb={setDb} save={save} switchProject={switchProject}
   restored={entry=>{showRestored(entry.project);notify(t('Restored “{name}”. Your previous version is in History.',{name:entry.name}))}}/>}
  {modal==='shortcuts'&&<Shortcuts open={open}/>}
  {modal==='create'&&<CreateDialog {...common} projects={db.projects} create={c=>switchProject(c.id,c)}/>}
  {modal==='place'&&<PlaceDialog {...common} projects={db.projects} place={placeInScene} create={c=>switchProject(c.id,c)}/>}
  {modal==='files'&&<FilesDialog {...common} projects={db.projects}/>}
  {modal==='packs'&&<Modal title={t('Asset packs')} open={()=>{if(!loading)open(null)}}><React.Suspense fallback={null}><AssetPacks p={p} update={update}/></React.Suspense></Modal>}
  {modal==='hair'&&<HairLibrary {...common} tagHair={tagHair}/>}
  {modal==='hairline'&&<HairlineEditor p={p} onCancel={()=>open(null)} onApply={line=>{
   update({...hairlinePatch(p,line),active:null});modeTo('3D model');open(null);window.scrollTo(0,0)
  }}/>}
  {modal==='export'&&<ExportDialog {...common} savedRevision={savedRevision} flush={flush} job={jobs[p.id]} onJob={j=>setJobs(old=>({...old,[p.id]:j}))}/>}
  {message&&<div className="toast" role="status">{message}<button aria-label={t('Dismiss message')} onClick={()=>notify('')}><X size={16}/></button></div>}
  {conflict&&<Conflict copies={copies} resolve={async action=>{
   const chosen=await resolveConflict(action)
   if(!chosen)return
   showRestored(chosen)
   const kept=copies.length===1?t('Local edits opened in a new project.'):
    t('Created {count} local copies.',{count:copies.length})
   notify(action==='copy'?kept:t('Loaded the latest workspace.'))
  }}/>}
  </EditorErrors>
 </div></Presets.Provider></Preferences.Provider>
}
returnDialogFocus()
const view=createRoot(document.getElementById('root'))
async function start(){
 // Preferences are not loaded yet, so these two screens follow the browser.
 const t=translator((navigator.language||'en').slice(0,2))
 try{
  if(await openEditor()){
   window.removeEventListener('hashchange',start)
   view.render(<EditorErrors><App/></EditorErrors>)
   return
  }
 }catch{
  view.render(<div className="boot"><h1>Forma3D</h1><p>{t('Check that Forma3D is running and this tab allows local storage.')}</p>
   <button className="primary" onClick={()=>location.reload()}>{t('Retry')}</button></div>)
  return
 }
 view.render(<div className="boot"><h1>Forma3D</h1><p>{t('Open the private link from the Forma3D terminal.')}</p>
  <p>{t('Press Enter in that terminal for a fresh link. Each link works once for two minutes.')}</p></div>)
}
// Reusing a tab at the same address changes only the fragment. Once mounted,
// the editor refreshes its session in place to preserve pending edits.
window.addEventListener('hashchange',start)
watchErrors()
start()
