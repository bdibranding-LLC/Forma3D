import React,{lazy,Suspense,useCallback,useEffect,useImperativeHandle,useRef,useState} from 'react'
import {ArrowDownToLine,Box,Camera,Check,ChevronDown,Copy,Eye,EyeOff,Focus,Folder,FolderOpen,Grid2X2,Grid3X3,Mountain,
 Layers3,Library,Maximize2,Minimize2,Move3D,Orbit,Pencil,Play,Plus,RefreshCw,Rotate3D,Scan,Search,
 Download,Film,Pause,Square,Scaling,Trash2,Upload,UserRound,Volume2,VolumeX,X} from 'lucide-react'
import {included,missingAsset} from './model.js'
import {addInstance,duplicateInstance,libraryProjects,refreshInstance,removeInstance,sceneLimit,
 sceneProject,snapValue,updateInstance,visibleInstances} from './sceneModel.js'
import SceneArrange,{SurfaceGuide} from './SceneArrange.jsx'
import {Modal} from './Panels.jsx'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {lightingFor} from './renderSettings.js'
import {clearMotion,generateMotion,motionTarget} from './sceneMotion.js'
import {takeAudio} from './takeAudio.js'
import {asset} from './storage.js'
import VideoMotion from './VideoMotion.jsx'
import {folderModels} from './trackingWorker.js'
import bundledModels from './trackingAssets.js'
import RenderTools from './RenderTools.jsx'
import './sceneWorkspace.css'

const SceneCanvas=lazy(()=>import('./SceneCanvas.jsx'))
const dragType='application/x-forma-project'
const useText=()=>translator(usePreferences().language)
const useTrackingModels=()=>usePreferences().trackingPath?folderModels:bundledModels
const tools=[['translate',Move3D,'Move'],['rotate',Rotate3D,'Rotate'],['scale',Scaling,'Scale'],['orbit',Orbit,'Orbit']]

export function PlaceDialog({p,projects,open,create,place}){
 const t=useText()
 const scenes=projects.filter(project=>project.mode==='scene')
 const [target,setTarget]=useState(scenes.find(s=>s.instances.length<sceneLimit)?.id||'')
 const [name,rename]=useState('')
 const duplicate=projects.some(c=>c.name.toLowerCase()===name.trim().toLowerCase())
 function submit(e){
  e.preventDefault()
  if(target)return place(scenes.find(s=>s.id===target))
  if(duplicate||!name.trim())return
  const scene=sceneProject(name.trim())
  create({...scene,...addInstance(scene,p)})
 }
 return <Modal title="Add to scene" open={open}>
  <form onSubmit={submit}>
   <strong className="instanceTitle">{p.name}</strong>
   <label className="field">{t('Destination')}
    <select value={target} onChange={e=>setTarget(e.target.value)}>
     <option value="">{t('New scene')}</option>
     {scenes.map(s=><option key={s.id} value={s.id} disabled={s.instances.length>=sceneLimit}>{s.name}</option>)}
    </select>
   </label>
   {!target&&<label className="field">{t('Scene name')}<input required maxLength={64} value={name} onChange={e=>rename(e.target.value)}/></label>}
   {!target&&duplicate&&<small className="warning">{t('A project already has this name.')}</small>}
   <p>{t('This copy keeps the current look. You can refresh it from the library later.')}</p>
   <button className="primary" disabled={!target&&(!name.trim()||duplicate)}><Layers3/>{t('Add to scene')}</button>
  </form>
 </Modal>
}

export function AssetThumb({p,assets,large=false}){
 const [url,setURL]=useState(null)
 const node=useRef()
 const template=p.source==='brandon'
 const Icon=p.mode==='environment'?Mountain:p.mode==='object'?Box:UserRound
 useEffect(()=>{
  if(template||url||!node.current)return
  const controller=new AbortController()
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(entry=>entry.isIntersecting))return
   observer.disconnect()
   import('./sceneThumbnail.js').then(module=>module.thumbnail(p,controller.signal,large))
    .then(src=>{if(src&&!controller.signal.aborted)setURL(src)}).catch(()=>{})
  })
  observer.observe(node.current)
  return ()=>{observer.disconnect();controller.abort()}
 },[p,template,url,large])
 const src=template&&assets.template?'/portraits/'+([1,2,3,4].includes(p.hair)?p.hair:0)+'-37.png':url
 return <span ref={node} className="assetThumb">{src?<img src={src} alt="" draggable={false}/>:<Icon/>}</span>
}

function AssetRow({source,assets,place,disabled}){
 const t=useText(),[expanded,expand]=useState(false)
 const object=source.mode==='object',parts=object?included(source):[]
 const missing=missingAsset(source,assets)
 const blocked=disabled||!!missing
 function drag(e,fileKey){
  e.dataTransfer.setData(dragType,JSON.stringify({sourceId:source.id,fileKey}))
  e.dataTransfer.effectAllowed='copy'
 }
 return <div className="libraryEntry">
  <button className="assetButton" disabled={blocked} aria-label={t('Place {name}',{name:source.name})}
   draggable={!blocked} onDragStart={e=>drag(e)} onClick={()=>place(source)} title={source.name}>
   <AssetThumb p={source} assets={assets}/>
   <span><b>{source.name}</b><small>{missing?t('Missing {asset}',{asset:t(missing)}):t(source.mode==='environment'?'Environment':object?'Object':'Character')}</small></span><Plus/>
  </button>
  {parts.length>1&&<><button className="partExpand" aria-expanded={expanded} onClick={()=>expand(!expanded)}>
   <ChevronDown/>{t('{count} parts',{count:parts.length})}</button>
   {expanded&&parts.map(f=><button key={f.key} disabled={blocked} className="assetButton partButton"
    aria-label={t('Place {name}',{name:f.name})} draggable={!blocked} onDragStart={e=>drag(e,f.key)}
    title={f.name} onClick={()=>place(source,undefined,f.key)}><Box/><span><b>{f.name}</b></span><Plus/></button>)}
  </>}
 </div>
}

function AssetRail({projects,assets,drawer,open,place,disabled,askImport}){
 const t=useText(),[query,search]=useState(''),[filter,choose]=useState('all')
 const library=libraryProjects(projects)
 const results=library.filter(p=>(filter==='all'||(p.mode||'character')===filter)&&
  p.name.toLowerCase().includes(query.trim().toLowerCase()))
 return <aside className={'rail assetRail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2><Library/>{t('Asset library')}</h2>
   {drawer&&<button className="icon" aria-label={t('Close library')} onClick={()=>open(null)}><X/></button>}
  </div>
  <label className="assetSearch"><Search/><input type="search" aria-label={t('Search assets')} placeholder={t('Search assets')} value={query} onChange={e=>search(e.target.value)}/></label>
  <div className="assetFilters">{[['all','All'],['character','Characters'],['object','Objects'],['environment','Environments']].map(([key,label])=>
   <button key={key} aria-pressed={filter===key} onClick={()=>choose(key)}>{t(label)}</button>)}</div>
  <div className="assetResults">
   {results.map(source=><AssetRow key={source.id} source={source} assets={assets} place={place} disabled={disabled}/>)}
   {!results.length&&<p>{t(library.length?'No matching assets.':'Create a room, terrain, character or object to use it here.')}</p>}
  </div>
  <div className="libraryActions">
   <button className="outline full" disabled={disabled} onClick={()=>askImport()}><Upload/>{t('Import asset')}</button>
   <button className="textButton" onClick={()=>open('create')}><Plus/>{t('New project')}</button>
  </div>
 </aside>
}

function ImportAsset({initial,close,submit}){
 const t=useText(),[kind,select]=useState('object')
 const [file,pick]=useState(initial.file)
 return <Modal open={close} title="Import asset">
  <div className="genProviders">
   <button aria-pressed={kind==='character'} onClick={()=>select('character')}><UserRound/>{t('Character')}</button>
   <button aria-pressed={kind==='object'} onClick={()=>select('object')}><Box/>{t('Object')}</button>
  </div>
  <label className="field">{t('Self-contained GLB or plain OBJ')}
   <input type="file" accept=".glb,.obj" onChange={e=>pick(e.target.files[0])}/>
  </label>
  {file&&<strong className="instanceTitle">{file.name}</strong>}
  <p>{t('Creates a reusable project in this workspace and places a copy in your scene.')}</p>
  <button className="primary full" disabled={!file} onClick={()=>{close();submit(file,kind,initial.point)}}><Plus/>{t('Import and place')}</button>
 </Modal>
}

function NumberField({label,value,min=-10000,max=10000,step=.01,change}){
 const [draft,set]=useState(null)
 function commit(){
  const n=Number(draft)
  if(draft!=null&&draft!==''&&Number.isFinite(n)&&n!==value)change(Math.min(max,Math.max(min,n)))
  set(null)
 }
 return <input type="number" aria-label={label} value={draft??Number(value.toFixed(5))} min={min} max={max} step={step}
  onChange={e=>set(e.target.value)} onBlur={commit}
  onKeyDown={e=>{if(e.key==='Enter')e.target.blur();if(e.key==='Escape'){e.preventDefault();set(null)}}}/>
}

const trackingLabels={body:'Body',face:'Face',lips:'Lip sync',Left:'Left hand',Right:'Right hand'}
function hasFaceCamera(take){
 const source=take?.original
 return !!(take?.channels?.face||take?.channels?.lips)&&
  (source?.source==='brandon'||source?.files?.some(f=>f.generatedBy==='local'||f.rigSource==='brandon'))
}
function MotionTools({item,begin,clear}){
 const t=useText(),target=motionTarget(item.motion?.original??item.project)
 const models=useTrackingModels()
 if(!target)return null
 const take=item.motion,file=item.project.files[0]
 const issue=models?target.error:'Choose a tracking model folder in Settings → Assets to capture video.'
 return <div className="sceneMotion">
  <button className="outline full" disabled={!!issue||!item.enabled} onClick={begin}>
   <Film/>{t(take?'Replace animation':'Video to animation')}
  </button>
  {issue&&<small>{t(issue)}</small>}
  {take&&<>
   <small>{t('{seconds} s · {fps} fps',{seconds:take.duration.toFixed(2),fps:take.fps})}</small>
   <div className="takeChannels" role="group" aria-label={t('Tracking coverage')}>
    {Object.entries(take.channels??{body:take.tracked}).map(([key,n])=>
     <small key={key} className={!n?'warning':''}>{t(trackingLabels[key])}
      <b>{n===null?t('No rig'):n?Math.round(n*100/take.samples)+'%':t('Not seen')}</b>
     </small>)}
   </div>
   {take.sync&&<small className="syncSummary">
    {take.channels?.lips>0&&t(take.sync.audio?'Audio + video timing':'Video timing')}
    {take.sync.tongue!=null&&<span>{t(take.sync.tongue?'Tongue motion estimated':'No tongue controls')}</span>}
   </small>}
   <div className="row">
    <a href={asset(file)} download={file.name} className="textButton"><Download/>{t('Animated GLB')}</a>
    <button className="textButton" onClick={clear}>{t('Remove animation')}</button>
   </div>
  </>}
 </div>
}

function SceneTimeline({ref,playing,duration,seek,toggle,fps,sound,toggleSound}){
 const t=useText()
 const [time,show]=useState(0)
 useImperativeHandle(ref,()=>show,[])
 return <div className="float sceneTimeline">
  <button className="icon" aria-label={t(playing?'Pause motion':'Play motion')} onClick={toggle}>{playing?<Pause/>:<Play/>}</button>
  <button className="icon" aria-label={t('Stop')} onClick={()=>seek(0)}><Square/></button>
  {toggleSound&&<button className="icon" title={t('Source audio is available while this scene is open.')}
   aria-label={t(sound?'Mute source audio':'Play source audio')} onClick={toggleSound}>
   {sound?<Volume2/>:<VolumeX/>}
  </button>}
  <input aria-label={t('Scene time')} type="range" min={0} max={duration} step="0.001" value={time}
   onKeyDown={e=>{
    if(!['ArrowRight','ArrowLeft'].includes(e.key))return
    e.preventDefault()
    seek(Math.max(0,Math.min(duration,time+(e.key==='ArrowRight'?1:-1)/fps)))
   }}
   onChange={e=>seek(Number(e.target.value))}/>
  <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
 </div>
}

function Placement({item,edit,controls,source,choose,refresh,duplicate,remove,disabled,assets,hasGround,beginMotion,removeMotion,snapping,children}){
 const t=useText(),[naming,rename]=useState(false)
 const canRefresh=!item.motion&&source&&!missingAsset(source,assets)&&libraryProjects([source]).length&&(!item.fileKey||included(source).some(f=>f.key===item.fileKey))
 return <div className="placement">
  {naming?<form onSubmit={e=>{e.preventDefault();const name=e.target.elements.label.value.trim();if(name)edit({name});rename(false)}}>
   <input name="label" aria-label={t('Item name')} autoFocus defaultValue={item.name} maxLength={72} required onKeyDown={e=>{if(e.key==='Escape')rename(false)}}/>
   <button className="icon" aria-label={t('Rename')}><Check/></button>
  </form>:<div className="row"><h2 title={item.name}>{item.name}</h2><button className="icon" aria-label={t('Rename')} onClick={()=>rename(true)}><Pencil/></button></div>}
  <MotionTools item={item} begin={()=>beginMotion(item)} clear={()=>removeMotion(item)}/>
  <div className="transform">
   <div className="row"><strong>{t('Transform')}</strong><button className="textButton" onClick={()=>edit({position:[0,0,0],rotation:[0,0,0],scale:1})}>{t('Reset')}</button></div>
   {['position','rotation'].map(k=>{
    const label=t(k==='position'?'Position (m)':'Rotation (°)')
    const step=snapping[k],limit=step?Math.floor(10000/step)*step:10000
    return <div key={k}><small>{label}</small><div className="vector">{item[k].map((n,i)=>
     <label key={i}>{'XYZ'[i]}<NumberField label={label+' '+'XYZ'[i]} value={n} min={-limit} max={limit} step={step||(k==='position'?.01:5)}
      change={v=>edit({[k]:item[k].map((x,j)=>j===i?snapValue(v,step):x)})}/></label>)}</div></div>
   })}
   <label className="row">{t('Scale')}<NumberField label={t('Scale')} value={item.scale} step={.05} min={.00001} change={scale=>edit({scale})}/></label>
  </div>
  <div className="instanceActions">
   <button disabled={!item.enabled} onClick={()=>controls.current?.ground(item.id)}><ArrowDownToLine/>{t(hasGround&&item.project.mode!=='environment'?'Snap to ground':'Snap to floor')}</button>
   <button disabled={!item.enabled} onClick={()=>controls.current?.focus(item.id)}><Focus/>{t('Focus')}</button>
   <button disabled={disabled} onClick={duplicate}><Copy/>{t('Duplicate')}</button>
   <button onClick={remove}><Trash2/>{t('Remove')}</button>
  </div>
  {children}
  <div className="sourceAsset">
   <small>{t('Library source')}</small>
   <strong className="instanceTitle">{source?.name||item.project.name}</strong>
   <div className="row">
    <button className="textButton" disabled={!source} onClick={()=>choose(item.sourceId)}><FolderOpen/>{t('Open source')}</button>
    <button className="textButton" disabled={!canRefresh} onClick={refresh}><RefreshCw/>{t('Refresh copy')}</button>
   </div>
   <small>{t(item.motion?'Remove the animation before refreshing this copy.':canRefresh?'Refresh to apply source edits and keep this placement.':'The saved copy is still available in this scene.')}</small>
  </div>
 </div>
}

function SceneInspector({p,update,open,select,controls,projects,choose,disabled,notify,assets,beginMotion,removeMotion,arrange}){
 const t=useText()
 const item=p.instances.find(i=>i.id===p.active)
 const source=item&&projects.find(project=>project.id===item.sourceId)
 const list=useRef(null)
 useEffect(()=>{
  const box=list.current,selected=box.querySelector('.selected')
  if(!selected)return
  const outer=box.getBoundingClientRect(),inner=selected.getBoundingClientRect()
  if(inner.top<outer.top)box.scrollTop+=inner.top-outer.top
  else if(inner.bottom>outer.bottom)box.scrollTop+=inner.bottom-outer.bottom
 },[p.active])
 function refresh(){
  try{update(refreshInstance(p,item.id,source));notify(t('Updated from the library.'))}
  catch(e){notify(e.message)}
 }
 return <aside className="inspector sceneInspector">
  <div className="scroll">
   <div className="row"><h1><Layers3/>{t('Scene')}</h1><span className="muted">{p.instances.length} / {sceneLimit}</span></div>
   <div className="instanceList" ref={list}>
    {p.instances.map(i=>{
     const Icon=i.project.mode==='environment'?Mountain:i.project.mode==='object'?Box:i.motion?Film:UserRound,Visibility=i.enabled?Eye:EyeOff
     return <div className={'instanceRow'+(p.active===i.id?' selected':'')} key={i.id}>
      <button title={i.name} aria-pressed={p.active===i.id} onClick={()=>select(i.id)} onDoubleClick={()=>controls.current?.focus(i.id)}>
       <Icon/><span>{i.name}</span></button>
      <button className="icon" aria-label={t(i.enabled?'Hide {name}':'Show {name}',{name:i.name})}
       onClick={()=>update(updateInstance(p,i.id,{enabled:!i.enabled}))}><Visibility/></button>
     </div>
    })}
    {!p.instances.length&&<p>{t('Use the library to add a character, object or environment.')}</p>}
   </div>
   {item?<Placement key={item.id} item={item} edit={patch=>update(old=>updateInstance(old,item.id,patch))}
    refresh={refresh} source={source} choose={choose} controls={controls} disabled={disabled} assets={assets} {...{beginMotion,removeMotion}}
    snapping={arrange.snapping}
    hasGround={visibleInstances(p).some(i=>i.project.mode==='environment')}
    duplicate={()=>update(duplicateInstance(p,item.id))} remove={()=>update(removeInstance(p,item.id))}>
    <SceneArrange {...{p,item,controls,update,disabled,notify,arrange}}/>
   </Placement>:
    !!p.instances.length&&<p>{t('Select an item to adjust its placement.')}</p>}
  </div>
  <button className="sceneSettings" onClick={()=>open('files')}><Folder/>{t('Project settings')}</button>
 </aside>
}

export default function SceneWorkspace({p,projects,assets,update,choose,drawer,open,notify,loading,renderRequest,importAsset}){
 const t=useText()
 const models=useTrackingModels()
 const [tool,setTool]=useState('translate'),[grid,setGrid]=useState(true),[wire,setWire]=useState(false)
 const [snapping,setSnapping]=useState({position:0,rotation:0}),[surfaceFor,setSurfaceFor]=useState(null)
 const [playing,play]=useState(false),[ready,setReady]=useState(false),[problem,report]=useState('')
 const [cursor,setCursor]=useState(0),[actor,capture]=useState(null)
 const timeline=useRef(null)
 const [expanded,expand]=useState(false),[dragging,drag]=useState(false),[importing,askImport]=useState(null)
 const [view,setView]=useState(()=>p.instances.some(i=>i.enabled&&i.project.mode==='environment')?'Overview':'Fit'),[resetKey,reset]=useState(0)
 const controls=useRef(null),cameraReader=useRef(null)
 const bindCamera=useCallback(reader=>{cameraReader.current=reader},[])
 const visible=visibleInstances(p),disabled=loading||p.instances.length>=sceneLimit
 const subject=visible.find(i=>i.id===p.active)
 const surface=!!(surfaceFor&&surfaceFor===subject&&ready&&!playing&&!actor&&visible.some(i=>i!==subject&&i.project.mode==='object'))
 if(surfaceFor&&!surface)setSurfaceFor(null)
 function toggleSurface(){
  if(!surface)seek(controls.current?.time()??0)
  setSurfaceFor(surface?null:subject)
 }
 const arrange={snapping,setSnapping,surface,toggleSurface,ready}
 const duration=Math.max(0,...visible.map(i=>i.motion?.duration??0))
 const fps=Math.max(12,...visible.map(i=>i.motion?.fps??0))
 const sources=useRef(new Map())
 const [sound,setSound]=useState(false)
 const audible=new Set(visible.filter(i=>i.motion?.sync?.audio).map(i=>i.project.files[0].key))
 const hasAudio=[...audible].some(key=>sources.current.has(key))
 useEffect(()=>{
  const players=sources.current
  return ()=>{for(const player of players.values())player.dispose();players.clear()}
 },[])
 useEffect(()=>{
  const keys=new Set(p.instances.filter(i=>i.motion).map(i=>i.project.files[0].key))
  for(const [key,player] of sources.current){
   if(!keys.has(key)){player.dispose();sources.current.delete(key)}
   else if(!sound||!playing||!audible.has(key))player.stop()
  }
  if(sound&&!hasAudio)setSound(false)
 },[p.instances,playing,sound])
 function syncClock(time,running){
  // Use one voice as the reference for the whole scene, including other takes.
  let reference
  if(sound)for(const [key,player] of sources.current){
   const sample=player.sync(reference??time,running&&audible.has(key))
   reference??=sample
  }
  timeline.current?.(reference??time)
  return reference
 }
 const motion=duration>0||visible.some(i=>included(i.project).some(f=>f.walkCycle||['x','y','z'].includes(f.objectEdits?.spin)))
 // Temporarily assemble the original Studio surfaces behind the dialog.
 // This lets a replacement add details missing from the previous take.
 const preview=actor?.motion&&actor.project.source==='brandon'?
  {...p,instances:p.instances.map(i=>i.id===actor.id?actor:i)}:p
 function seek(time){play(false);setCursor(time)}
 function beginMotion(item){
  seek(controls.current?.time()??0)
  const original=item.motion?.original
  capture(original?.source==='brandon'&&!missingAsset(original,assets)?{...item,project:original}:item)
 }
 function removeMotion(item){
  seek(0)
  update(updateInstance(p,item.id,clearMotion(item)))
 }
 async function applyMotion(options){
  const patch=await generateMotion(actor,{...options,models},()=>controls.current?.getModels(actor.id))
  options.signal.throwIfAborted()
  if(patch.motion.sync?.audio){
   const {file,start,end}=options
   sources.current.set(patch.project.files[0].key,takeAudio(file,start,end,()=>{
    setSound(false)
    notify(t('Could not play the source audio.'))
   }))
  }
  update(scene=>updateInstance(scene,actor.id,patch))
  if(!options.body&&!options.fingers&&hasFaceCamera(patch.motion)&&view==='Fit')setView('Face close-up')
  capture(null)
  setCursor(0)
  play(true)
 }
 const lighting=lightingFor(p)
 function select(id){
  if(duration&&playing&&id)seek(controls.current?.time()??0)
  if(p.active!==id)update({active:id})
 }
 function place(source,point,fileKey){
  if(disabled)return
  try{
   update(addInstance(p,source,point,fileKey))
   if(!visible.length&&source.mode==='environment')setView('Overview')
   open(null)
  }
  catch(e){notify(e.message)}
 }
 function allowDrop(e){
  const types=e.dataTransfer.types
  if(!types.includes(dragType)&&!types.includes('Files'))return
  e.preventDefault()
  e.dataTransfer.dropEffect=disabled?'none':'copy'
  drag(!disabled)
 }
 function drop(e){
  drag(false);e.preventDefault()
  if(disabled)return
  const data=e.dataTransfer.getData(dragType)
  const point=controls.current?.dropPoint(e.clientX,e.clientY)
  if(data){
   try{
    const {sourceId,fileKey}=JSON.parse(data)
    const source=projects.find(c=>c.id===sourceId)
    place(source,source?.mode==='environment'?controls.current?.dropPoint(e.clientX,e.clientY,true):point,fileKey)
   }catch{notify(t('Choose a library asset.'))}
  }else if(e.dataTransfer.files.length===1)askImport({file:e.dataTransfer.files[0],point})
  else notify(t('Drop one GLB or OBJ file at a time.'))
 }
 useEffect(()=>{
  function shortcut(e){
   if(e.defaultPrevented||e.repeat||e.altKey||drawer||document.querySelector('dialog[open]')||
     e.target.closest?.('input,textarea,select,[contenteditable]'))return
   if(e.key==='Escape'){
    if(surface)setSurfaceFor(null)
    else expand(false)
   }
   if(!p.active||loading)return
   if(e.key==='Delete'){e.preventDefault();update(removeInstance(p,p.active))}
   if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d'){
    e.preventDefault()
    if(!disabled)update(duplicateInstance(p,p.active))
   }
  }
  window.addEventListener('keydown',shortcut)
  return ()=>window.removeEventListener('keydown',shortcut)
 })
 const hasFace=hasFaceCamera(subject?.motion)
 const cameraOptions=['Fit',...(hasFace?['Face close-up']:[]),'Overview','Front','Three-quarter','Profile','Back','Top']
 const cameraView=view==='Face close-up'&&!hasFace?'Fit':view
 const cameraLabel=k=>t(k==='Fit'?'Fit scene':k==='Top'?'Top view':k)
 return <>
  <main className="sceneWorkspace">
   {drawer&&<button className="shade" aria-label={t('Dismiss')} onClick={()=>open(null)}/>}
   <AssetRail {...{projects,assets,drawer,open,place,disabled}} askImport={()=>{open(null);askImport({})}}/>
   <section className={'viewport modelStage sceneView lit-'+lighting.preset+(expanded?' expanded':'')}
    aria-label={t('Scene preview')} onDragOver={allowDrop} onDrop={drop}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))drag(false)}}>
    <Suspense fallback={null}>
     <SceneCanvas project={preview} {...{lighting,grid,tool,resetKey,cursor,duration,snapping,surface}} view={cameraView} playing={motion&&playing}
      wire={wire&&actor?.project.source!=='brandon'}
      onTime={syncClock}
      controlsRef={controls} onIssue={report} onReady={setReady} onCameraReady={bindCamera}
      onSelect={select} onTransform={(id,patch)=>{setSurfaceFor(null);update(old=>updateInstance(old,id,patch))}}/>
    </Suspense>
    {!!visible.length&&<>
     <div className="float sceneTools" role="group" aria-label={t('Scene tools')}>
      {tools.map(([key,Icon,label])=><button key={key} aria-label={t(label)} title={t(label)}
       aria-pressed={!surface&&tool===key} onClick={()=>{
        if(duration&&playing&&key!=='orbit')seek(controls.current?.time()??0)
        setSurfaceFor(null)
        setTool(key)
       }}><Icon/><span>{t(label)}</span></button>)}
     </div>
     <RenderTools {...{p,update,cameraReader,lighting,wire,renderRequest}}/>
     {surface&&<SurfaceGuide cancel={()=>setSurfaceFor(null)}/>}
    </>}
    {!visible.length&&!problem&&<div className="sceneEmpty">
     <Layers3/><h2>{t(p.instances.length?'All items are hidden':'Start your scene')}</h2>
     <p>{t(p.instances.length?'Show an item in the scene list.':'Choose a library asset or drop a GLB or OBJ here.')}</p>
     <button className="outline mobile" onClick={()=>{expand(false);open('workflow')}}><Library/>{t('Asset library')}</button>
     {!p.instances.length&&<button className="outline sceneAdd" disabled={disabled} onClick={()=>askImport({})}><Upload/>{t('Import asset')}</button>}
    </div>}
    {problem&&<div className="problem" role="alert">{problem}</div>}
    {!problem&&(loading||(!ready&&!!visible.length))&&<span className="sceneLoading float" role="status">{t(loading?'Adding…':'Loading preview…')}</span>}
    {duration>0&&<SceneTimeline ref={timeline} {...{duration,playing,seek,fps,sound}}
     toggleSound={hasAudio?()=>setSound(!sound):null}
     toggle={()=>playing?seek(controls.current?.time()??0):play(true)}/>}
    <div className="viewControls">
     <label className="float camera"><Camera/><span>{cameraLabel(cameraView)}</span><ChevronDown/>
      <select aria-label={t('Model view')} value={cameraView} onChange={e=>{setView(e.target.value);reset(v=>v+1)}}>
       {cameraOptions.map(k=><option key={k} value={k}>{cameraLabel(k)}</option>)}
      </select>
     </label>
     <div className="float tools">
      <button className="icon" aria-pressed={grid} title={t('Floor grid')} aria-label={t('Floor grid')} onClick={()=>setGrid(!grid)}><Grid3X3/></button>
      <button className="icon" aria-pressed={wire} title={t('Wireframe')} aria-label={t('Wireframe')} onClick={()=>setWire(!wire)}><Grid2X2/></button>
      <button className="icon" aria-label={t('Recenter scene')} title={t('Recenter scene')} onClick={()=>reset(v=>v+1)}><Scan/></button>
      {motion&&!duration&&<button className="icon" aria-label={t(playing?'Stop':'Play')} title={t(playing?'Stop':'Play')} onClick={()=>play(!playing)}>{playing?<Square/>:<Play/>}</button>}
     </div>
     <div className="spacer"/>
     <button className="float icon expand" aria-label={t(expanded?'Exit full screen':'Full screen')} onClick={()=>expand(!expanded)}>{expanded?<Minimize2/>:<Maximize2/>}</button>
    </div>
    {dragging&&<div className="sceneDrop"><Move3D/>{t('Drop to place')}</div>}
   </section>
   <SceneInspector {...{p,update,open,select,controls,projects,choose,disabled,notify,assets,beginMotion,removeMotion,arrange}}/>
  </main>
  {importing&&<ImportAsset initial={importing} close={()=>askImport(null)} submit={importAsset}/>}
  {actor&&<VideoMotion item={actor} close={()=>capture(null)} onGenerate={applyMotion}
   hint={t(motionTarget(actor.motion?.original??actor.project).hint||'')}/>}
 </>
}
