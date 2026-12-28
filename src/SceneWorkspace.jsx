import {say} from './locale.js'
import React,{lazy,Suspense,useCallback,useEffect,useImperativeHandle,useRef,useState} from 'react'
import {ArrowDownToLine,Box,Camera,Check,ChevronDown,Copy,Eye,EyeOff,Focus,Folder,FolderOpen,Grid2X2,Grid3X3,Mountain,
 Layers3,Library,Maximize2,Minimize2,Move3D,Orbit,Pencil,Play,Plus,RefreshCw,Rotate3D,Scan,Search,
 Download,Film,Pause,Square,Scaling,Trash2,Upload,UserRound,Volume2,VolumeX,X} from 'lucide-react'
import {included,missingAsset} from './model.js'
import {addInstance,duplicateInstance,libraryProjects,refreshInstance,removeInstance,sceneLimit,
 sceneProject,snapValue,updateInstance,visibleInstances,sceneAssetMatches,selectSceneItems,translateSceneItems} from './sceneModel.js'
import SceneArrange,{Snapping,SurfaceGuide} from './SceneArrange.jsx'
import Choreography from './Choreography.jsx'
import DirectorPanel from './DirectorPanel.jsx'
import WeatherPanel from './WeatherPanel.jsx'
import {directorDuration,directorFPS} from './director.js'
import {Modal} from './Panels.jsx'
import TransformInput from './TransformInput.jsx'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {lightingFor} from './renderSettings.js'
import {scenePlayback} from './sceneBuild.js'
import {clearMotion,generateMotion,motionTarget} from './sceneMotion.js'
import TakeSound,{useSceneAudio} from './TakeSound.jsx'
import {takeStart} from './takeTiming.js'
import {asset} from './storage.js'
import VideoMotion from './VideoMotion.jsx'
import bundledModels from './trackingAssets.js'
import RenderTools from './RenderTools.jsx'
import './sceneWorkspace.css'
import {cameraLimit,cameraRatio,cameraRecord,validCameras} from './sceneCameras.js'
import {isScanPortrait} from './scanPortrait.js'
import {followsPortrait} from './scanPeople.js'
import ScanMotion from './ScanMotion.jsx'
import ArmEditor from './ArmEditor.jsx'
import {scanFile,scanLoop} from './scanPerformance.js'
import {modelFiles} from './modelFormats.js'

const SceneCanvas=lazy(()=>import('./SceneCanvas.jsx'))
const dragType='application/x-forma-project'
const useText=()=>translator(usePreferences().language)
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
 return <Modal title={t('Add to scene')} open={open}>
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
 const {webgpu}=usePreferences()
 const template=p.source==='brandon'
 const Icon=p.mode==='environment'?Mountain:p.mode==='object'?Box:UserRound
 useEffect(()=>{
  if(template||url||!node.current)return
  const controller=new AbortController()
  const observer=new IntersectionObserver(entries=>{
   if(!entries.some(entry=>entry.isIntersecting))return
   observer.disconnect()
   import('./sceneThumbnail.js').then(module=>module.thumbnail(p,controller.signal,large,webgpu))
    .then(src=>{if(src&&!controller.signal.aborted)setURL(src)}).catch(()=>{})
  })
  observer.observe(node.current)
  return ()=>{observer.disconnect();controller.abort()}
 },[p,template,url,large])
 const src=template&&assets.template?'/portraits/'+([1,2,3,4].includes(p.hair)?p.hair:0)+'-37.png':url
 return <span ref={node} className="assetThumb">{src?<img src={src} alt="" draggable={false}/>:<Icon/>}</span>
}

function AssetRow({source,parts,matched,expanded,toggle,assets,place,disabled}){
 const t=useText(),object=source.mode==='object'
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
  {(matched||parts.length>1)&&<>
   {matched?<small className="partExpand">{t('Matching parts · {count}',{count:parts.length})}</small>:
    <button className="partExpand" aria-expanded={expanded} onClick={toggle}>
     <ChevronDown/>{t('{count} parts',{count:parts.length})}</button>}
   {(matched||expanded)&&parts.map(f=><button key={f.key} disabled={blocked} className="assetButton partButton"
    aria-label={t('Place {name}',{name:f.name})} draggable={!blocked} onDragStart={e=>drag(e,f.key)}
    title={f.name} onClick={()=>place(source,undefined,f.key)}><Box/><span><b>{f.name}</b></span><Plus/></button>)}
  </>}
 </div>
}

function AssetRail({projects,assets,drawer,open,place,disabled,askImport}){
 const t=useText(),[query,search]=useState(''),[filter,choose]=useState('all')
 const [expanded,setExpanded]=useState(()=>new Set())
 const library=libraryProjects(projects)
 const results=sceneAssetMatches(library,query,filter)
 function toggle(id){
  setExpanded(previous=>{
   const next=new Set(previous)
   if(!next.delete(id))next.add(id)
   return next
  })
 }
 return <aside className={'rail assetRail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2><Library/>{t('Asset library')}</h2>
   {drawer&&<button className="icon" aria-label={t('Close library')} onClick={()=>open(null)}><X/></button>}
  </div>
  <label className="assetSearch"><Search/><input type="search" aria-label={t('Search assets')} placeholder={t('Project or filename')} value={query} onChange={e=>search(e.target.value)}/></label>
  <div className="assetFilters">{[['all','All'],['character','Characters'],['object','Objects'],['environment','Environments']].map(([key,label])=>
   <button key={key} aria-pressed={filter===key} onClick={()=>choose(key)}>{t(label)}</button>)}</div>
  <div className="assetResults">
   {results.map(row=><AssetRow key={row.source.id} {...row} expanded={expanded.has(row.source.id)}
    toggle={()=>toggle(row.source.id)} {...{assets,place,disabled}}/>)}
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
 return <Modal open={close} title={t('Import asset')}>
  <div className="genProviders">
   <button aria-pressed={kind==='character'} onClick={()=>select('character')}><UserRound/>{t('Character')}</button>
   <button aria-pressed={kind==='object'} onClick={()=>select('object')}><Box/>{t('Object')}</button>
  </div>
  <label className="field">{t('GLB, OBJ, VRM or USD')}
   <input type="file" accept={modelFiles} onChange={e=>pick(e.target.files[0])}/>
  </label>
  {file&&<strong className="instanceTitle">{file.name}</strong>}
  <p>{t('Creates a reusable project in this workspace and places a copy in your scene.')}</p>
  <button className="primary full" disabled={!file} onClick={()=>{close();submit(file,kind,initial.point)}}><Plus/>{t('Import and place')}</button>
 </Modal>
}

function NumberField({label,value,min=-10000,max=10000,step=.01,change}){
 return <TransformInput aria-label={label} display={Number(value.toFixed(5))} {...{value,min,max,step,change}}/>
}

const trackingLabels={body:'Body',face:'Face',lips:'Lip sync',Left:'Left hand',Right:'Right hand'}
function hasFaceCamera(take){
 const source=take?.original
 return !!(take?.channels?.face||take?.channels?.lips)&&
  (source?.source==='brandon'||source?.files?.some(f=>f.generatedBy==='local'||f.rigSource==='brandon'))
}
function MotionTools({item,begin,clear,edit,audio,seek}){
 const t=useText(),target=motionTarget(item.motion?.original??item.project)
 const configured=usePreferences().trackingPath||bundledModels
 if(!target)return null
 const take=item.motion,file=item.project.files[0]
 const issue=configured?target.error:'Choose a tracking model folder in Settings → Assets to capture video.'
 return <div className="sceneMotion">
  <button className="outline full" disabled={!!issue||!item.enabled} onClick={()=>begin('video')}>
   <Film/>{t(take?'Replace animation':'Video to animation')}
  </button>
  <div className="captureModes">
   <button className="outline" disabled={!!issue||!item.enabled} onClick={()=>begin('webcam')}>{t('Live webcam')}</button>
   <button className="outline" disabled={!!target.error||!item.enabled} onClick={()=>begin('dialogue')}>{t(take?.dialogue?'Edit dialogue':'Dialogue to animation')}</button>
  </div>
  {issue&&<small>{t(issue)}</small>}
  {take&&<>
   <small>{t('{seconds} s · {fps} fps',{seconds:take.duration.toFixed(2),fps:take.fps})}</small>
   <label className="row">{t('Take start (s)')}
    <NumberField label={t('Take start (s)')} value={takeStart(take)} min={0} max={Number.MAX_SAFE_INTEGER/1000}
     change={startSeconds=>edit({motion:{...take,startSeconds}})}/>
   </label>
   <div className="takeChannels" role="group" aria-label={t(take.dialogue?'Animated channels':'Tracking coverage')}>
    {Object.entries(take.channels??{body:take.tracked}).map(([key,n])=>
     <small key={key} className={!n?'warning':''}>{t(trackingLabels[key])}
      <b>{n===null?t('No rig'):n?take.dialogue?t('Animated'):Math.round(n*100/take.samples)+'%':t('Not seen')}</b>
     </small>)}
   </div>
   {!take.dialogue&&take.channels?.body>0&&take.channels.body<take.samples&&
    <small>{t('Filled {count} missed body frames.',{count:take.samples-take.channels.body})}</small>}
   {!!take.filledGaps?.length&&<details className="filledGaps">
    <summary>{t('Jump to gap')} · {t('Source clip')}</summary>
    {take.filledGaps.map(({first,count})=>{
     const source=take.trim?.start??0,offset=first/take.fps
     const end=Math.min(take.duration,(first+count)/take.fps)
     return <button key={first} className="textButton" disabled={!item.enabled}
      onClick={()=>seek(takeStart(take)+offset)}>
      {(source+offset).toFixed(2)} – {(source+end).toFixed(2)} s · {t('{count} frames',{count})}
     </button>
    })}
   </details>}
   {take.sync&&<small className="syncSummary">
    {take.channels?.lips>0&&t(take.dialogue?'Dialogue timing':take.sync.audio?'Audio + video timing':'Video timing')}
    {take.sync.tongue!=null&&<span>{t(take.sync.tongue?'Tongue motion estimated':'No tongue controls')}</span>}
   </small>}
   {take.sync?.audio&&<TakeSound key={file.key} {...{item,audio,t}}/>}
   <div className="row">
    <a href={asset(file)} download={file.name} className="textButton"><Download/>{t('Animated GLB')}</a>
    <button className="textButton" onClick={clear}>{t('Remove animation')}</button>
   </div>
  </>}
 </div>
}

function SceneTimeline({ref,playing,duration,seek,toggle,fps,sound,toggleSound,solo,restoreMix}){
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
  {solo&&<button className="soloMix" title={t('Solo · {name}',{name:solo.name})}
   aria-label={t('Restore mix')+' · '+solo.name}
   onClick={restoreMix}>{t('Restore mix')}</button>}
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

function Placement({item,edit,controls,source,choose,refresh,duplicate,remove,disabled,assets,hasGround,beginMotion,removeMotion,audio,seek,snapping,children}){
 const t=useText(),[naming,rename]=useState(false)
 const canRefresh=!item.motion&&source&&!missingAsset(source,assets)&&libraryProjects([source]).length&&(!item.fileKey||included(source).some(f=>f.key===item.fileKey))
 return <div className="placement">
  {naming?<form onSubmit={e=>{e.preventDefault();const name=e.target.elements.label.value.trim();if(name)edit({name});rename(false)}}>
   <input name="label" aria-label={t('Item name')} autoFocus defaultValue={item.name} maxLength={72} required onKeyDown={e=>{if(e.key==='Escape')rename(false)}}/>
   <button className="icon" aria-label={t('Rename')}><Check/></button>
  </form>:<div className="row"><h2 title={item.name}>{item.name}</h2><button className="icon" aria-label={t('Rename')} onClick={()=>rename(true)}><Pencil/></button></div>}
  <MotionTools {...{item,edit,audio,seek}} begin={kind=>beginMotion(item,kind)} clear={()=>removeMotion(item)}/>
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

function SceneCameras({cameras,shot,modified,chooseView,cameraReader,update,notify,available,project}){
 const t=useText()
 const [name,setName]=useState('')
 function save(e){
  e.preventDefault()
  const record=cameraRecord(cameraReader.current?.(),name)
  if(!record)return notify(t('Wait for the model to finish loading.'))
  if(cameras.some(c=>c.name.toLowerCase()===record.name.toLowerCase()))return notify(t('Choose a different camera name.'))
  update({cameraViews:[...cameras,record]})
  setName('')
  chooseView('saved:'+record.id)
 }
 return <details className="sceneCameras">
  <summary><Camera/>{t('Saved cameras')} · {cameras.length}<ChevronDown/></summary>
  {cameras.length<cameraLimit?<form onSubmit={save}>
   <input aria-label={t('Camera name')} placeholder={t('Camera name')} maxLength={64} value={name} onChange={e=>setName(e.target.value)}/>
   <button type="submit" className="outline" disabled={!available||!name.trim()}>{t('Save view')}</button>
  </form>:<small>{t('Remove a camera to save another view.')}</small>}
  {cameras.map(c=><div className="instanceRow" key={c.id}>
   <button type="button" title={c.name} aria-label={t('Recall {name}',{name:c.name})}
    aria-pressed={shot===c&&!modified} onClick={()=>chooseView('saved:'+c.id)}>
    <span>{c.name}</span><small>{cameraRatio(c)} · {+c.fov.toFixed(1)}°</small>
   </button>
   <button type="button" className="icon" aria-label={t('Remove camera {name}',{name:c.name})}
    onClick={()=>{
     const patch={cameraViews:cameras.filter(v=>v!==c)}
     const d=project.director
     if(d?.shots.some(s=>s.cameraId===c.id))patch.director={...d,shots:d.shots.filter(s=>s.cameraId!==c.id)}
     update(patch)
     if(shot===c)chooseView('Fit')
    }}><Trash2/></button>
  </div>)}
 </details>
}

function GroupPlacement({item,selection,moveGroup,arrange,select}){
 const t=useText()
 return <div className="placement">
  <div className="row">
   <h2 aria-live="polite">{t('{count} selected',{count:selection.length})}</h2>
   <button className="textButton" onClick={()=>select(item.id)}>{t('Select one')}</button>
  </div>
  <div className="transform">
   <strong>{t('Move together')}</strong>
   <small>{t('The handle and grid follow {name}.',{name:item.name})}</small>
   <div><small>{t('Position (m)')}</small>
    <div className="vector">{item.position.map((value,index)=>
     <label key={index}>{'XYZ'[index]}<TransformInput value={value} display={Number(value.toFixed(5))}
      aria-label={t('Position (m)')+' '+'XYZ'[index]} step={arrange.snapping.position||.01}
      change={number=>moveGroup(item.position.map((x,i)=>i===index?number:x))}/></label>)}
    </div>
   </div>
  </div>
  <div className="sceneArrange"><Snapping {...arrange} group/></div>
 </div>
}

function SceneInspector({p,update,open,select,controls,projects,choose,disabled,notify,assets,beginMotion,removeMotion,arrange,views,audio,seek,selection,moveGroup}){
 const t=useText()
 const item=p.instances.find(i=>i.id===p.active)
 const scan=item?.enabled&&!item.motion&&selection.length===1&&scanFile(item.project)
 const source=item&&projects.find(project=>project.id===item.sourceId)
 const list=useRef(null)
 useEffect(()=>{
  const box=list.current,selected=box.querySelector('[aria-current=true]')
  if(!selected)return
  const outer=box.getBoundingClientRect(),inner=selected.getBoundingClientRect()
  if(inner.top<outer.top)box.scrollTop+=inner.top-outer.top
  else if(inner.bottom>outer.bottom)box.scrollTop+=inner.bottom-outer.bottom
 },[p.active])
 function refresh(){
  try{update(refreshInstance(p,item.id,source));notify(t('Updated from the library.'))}
  catch(e){notify(say(e.message))}
 }
 return <aside className="inspector sceneInspector">
  <div className="scroll">
   <div className="row"><h1><Layers3/>{t('Scene')}</h1><span className="muted">{p.instances.length} / {sceneLimit}</span></div>
   {p.instances.length>1&&<small className="selectHint">{t('Shift-click items here or in the scene to move them together.')}</small>}
   <div className="instanceList" ref={list}>
    {p.instances.map(i=>{
     const Icon=i.project.mode==='environment'?Mountain:i.project.mode==='object'?Box:i.motion?Film:UserRound,Visibility=i.enabled?Eye:EyeOff
     const selected=selection.includes(i.id)
     return <div className={'instanceRow'+(selected?' selected':'')} key={i.id}>
      <button title={i.name} aria-pressed={selected} aria-current={p.active===i.id}
       onClick={e=>select(i.id,e.shiftKey)} onDoubleClick={()=>controls.current?.focus(i.id)}>
       <Icon/><span>{i.name}</span></button>
      <button className="icon" aria-label={t(i.enabled?'Hide {name}':'Show {name}',{name:i.name})}
       onClick={()=>update(updateInstance(p,i.id,{enabled:!i.enabled}))}><Visibility/></button>
     </div>
    })}
    {!p.instances.length&&<p>{t('Use the library to add a character, object or environment.')}</p>}
   </div>
   <SceneCameras {...views} project={p} update={update} notify={notify}/>
   {scan&&<ScanMotion key={item.id+scan.key} file={scan} itemId={item.id} update={update} loading={disabled}
    clock={{time:()=>controls.current?.time()??0,seek}}
    trail={followsPortrait(p,item,scan)} path={item.performance?.path?.length>0}
    recorded={item.performance?.drive?.length>0}/>}
   {!scan&&item?.enabled&&!item.motion&&selection.length===1&&<ArmEditor p={item.project} itemId={item.id}
    update={update} loading={disabled} clock={{time:()=>controls.current?.time()??0,seek}}
    getModels={()=>controls.current?.getModels(item.id)} recorded={!!item.performance?.drive?.length}/>}
   <div className="director"><WeatherPanel {...{p,update,controls,notify}}/></div>
   <DirectorPanel {...views} {...{p,update,controls,seek,audio}}/>
   {item?.enabled&&selection.length===1&&!['environment','object'].includes(item.project.mode)&&<div className="playable">
    <button className="outline full" disabled={!views.available} onClick={views.drive}>{t('Play as character')}</button>
    {!!item.performance?.drive?.length&&<div className="row"><small>{t('Recorded movement')} · {item.performance.drive.at(-1).time.toFixed(1)} s</small>
     <button className="textButton" onClick={()=>update(updateInstance(p,item.id,{performance:{...item.performance,drive:undefined}}))}>{t('Clear movement')}</button></div>}
   </div>}
   {item&&selection.length>1?<GroupPlacement key={item.id} {...{item,selection,moveGroup,arrange,select}}/>:
    item?<Placement key={item.id} item={item} edit={patch=>update(old=>updateInstance(old,item.id,patch))}
    refresh={refresh} source={source} choose={choose} controls={controls} disabled={disabled} assets={assets} {...{beginMotion,removeMotion,audio,seek}}
    snapping={arrange.snapping}
    hasGround={visibleInstances(p).some(i=>i.project.mode==='environment')}
    duplicate={()=>update(duplicateInstance(p,item.id))} remove={()=>update(removeInstance(p,item.id))}>
    <Choreography {...{item,projects,controls,seek}} instances={p.instances} edit={patch=>update(old=>updateInstance(old,item.id,patch))}/>
    <SceneArrange {...{p,item,controls,update,disabled,notify,arrange}}/>
   </Placement>:
    !!p.instances.length&&<p>{t('Select an item to adjust its placement.')}</p>}
  </div>
  <button className="sceneSettings" onClick={()=>open('files')}><Folder/>{t('Project settings')}</button>
 </aside>
}

export default function SceneWorkspace({p,projects,assets,update,choose,drawer,open,notify,loading,renderRequest,importAsset}){
 const t=useText()
 const [tool,setTool]=useState('translate'),[grid,setGrid]=useState(true),[wire,setWire]=useState(false)
 const [snapping,setSnapping]=useState({position:0,rotation:0}),[surfaceFor,setSurfaceFor]=useState(null)
 const [playing,play]=useState(false),[ready,setReady]=useState(false),[problem,report]=useState('')
 const [cursor,setCursor]=useState(0),[actor,capture]=useState(null)
 const [captureKind,setCaptureKind]=useState('video')
 const [driving,driveAs]=useState(false),driveTime=useRef(null)
 const timeline=useRef(null)
 const [expanded,expand]=useState(false),[dragging,drag]=useState(false),[importing,askImport]=useState(null)
 const [view,setView]=useState(()=>isScanPortrait(p)?'Director':
  p.instances.some(i=>i.enabled&&i.project.mode==='environment')?'Overview':'Fit'),[resetKey,reset]=useState(0)
 const controls=useRef(null),cameraReader=useRef(null)
 const bindCamera=useCallback(reader=>{cameraReader.current=reader},[])
 const visible=visibleInstances(p),disabled=loading||p.instances.length>=sceneLimit
 const subject=visible.find(i=>i.id===p.active)
 const [picked,setPicked]=useState([])
 const selection=React.useMemo(()=>{
  if(!p.active)return []
  if(picked[0]!==p.active)return [p.active]
  const shown=new Set(visibleInstances(p).map(i=>i.id))
  return shown.has(p.active)?picked.filter(id=>shown.has(id)):[p.active]
 },[p.active,p.instances,picked])
 const grouped=selection.length>1
 useEffect(()=>{
  if(picked.length&&selection.length!==picked.length)setPicked(grouped?selection:[])
 },[picked,selection,grouped])
 const surface=!!(!grouped&&surfaceFor&&surfaceFor===subject&&ready&&!playing&&!actor&&visible.some(i=>i!==subject&&i.project.mode==='object'))
 if(surfaceFor&&!surface)setSurfaceFor(null)
 function toggleSurface(){
  if(!surface)seek(controls.current?.time()??0)
  setSurfaceFor(surface?null:subject)
 }
 const arrange={snapping,setSnapping,surface,toggleSurface,ready}
 const playback=scenePlayback(p),sequence=directorDuration(p),simulating=p.director?.dynamics?.enabled
 const climate=p.atmosphere?.enabled?p.atmosphere.seconds:0
 const duration=Math.max(playback.duration,sequence,climate,simulating&&!sequence&&!playback.duration?5:0)
 const fps=sequence?directorFPS(p):playback.fps
 const canRenderFrame=playback.supported&&!sequence&&!simulating&&!climate
 useEffect(()=>{
  if(!duration)play(false)
  setCursor(time=>Math.min(time,duration))
 },[duration])
 const audio=useSceneAudio({instances:p.instances,playing,play,setCursor,timeline,t,notify})
 const {sound,toggleSound,syncClock}=audio
 // Temporarily assemble the original Studio surfaces behind the dialog.
 // This lets a replacement add details missing from the previous take.
 const preview=actor?.motion&&actor.project.source==='brandon'?
  {...p,instances:p.instances.map(i=>i.id===actor.id?actor:i)}:p
 function seek(time){play(false);setCursor(time)}
 function beginMotion(item,kind='video'){
  setCaptureKind(kind)
  seek(controls.current?.time()??0)
  const original=item.motion?.original
  capture(original?.source==='brandon'&&!missingAsset(original,assets)?{...item,project:original}:item)
 }
 function removeMotion(item){
  seek(0)
  update(updateInstance(p,item.id,clearMotion(item)))
 }
 async function applyMotion(options){
  const patch=await generateMotion(actor,options,()=>controls.current?.getModels(actor.id))
  options.signal.throwIfAborted()
  if(patch.motion.sync?.audio)audio.register(patch,options.file,patch.motion.trim)
  update(scene=>updateInstance(scene,actor.id,patch))
  if(!options.body&&!options.fingers&&hasFaceCamera(patch.motion)&&view==='Fit')setView('Face close-up')
  capture(null)
  setCursor(takeStart(patch.motion))
  play(true)
 }
 const lighting=lightingFor(p)
 function select(id,shift=false){
  if(duration&&playing&&id)seek(controls.current?.time()??0)
  const next=selectSceneItems(p,selection,id,shift)
  setPicked(next.length>1?next:[])
  if(next.length>1){
   setTool('translate')
   if(view==='Face close-up'||view==='Follow body')setView('Fit')
  }
  if(p.active!==(next[0]??null))update({active:next[0]??null})
 }
 function moveGroup(position){
  const patch=translateSceneItems(p,selection,position,snapping.position)
  if(!patch)return notify(t('This move exceeds the scene limits. No items moved.'))
  if(patch.instances!==p.instances)update(patch)
 }
 function place(source,point,fileKey){
  if(disabled)return
  try{
   update(addInstance(p,source,point,fileKey))
   if(!visible.length&&source.mode==='environment')setView('Overview')
   open(null)
  }
  catch(e){notify(say(e.message))}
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
  else notify(t('Drop one model file at a time.'))
 }
 useEffect(()=>{
  function shortcut(e){
   if(driving){
    if(e.key==='Escape'){e.preventDefault();driveAs(false)}
    else if(e.key==='Delete'||((e.ctrlKey||e.metaKey)&&['z','y','d'].includes(e.key.toLowerCase())))e.preventDefault()
    return
   }
   if(e.defaultPrevented||e.repeat||e.altKey||drawer||document.querySelector('dialog[open]')||
     e.target.closest?.('input,textarea,select,[contenteditable]'))return
   if(e.key==='Escape'){
    if(surface)setSurfaceFor(null)
    else if(grouped)setPicked([])
    else expand(false)
   }
   if(grouped){
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='d')e.preventDefault()
    return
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
 const animatedScan=!!scanLoop(scanFile(subject?.project))
 const hasFace=animatedScan||hasFaceCamera(subject?.motion)
 const cameraOptions=['Fit',...(sequence?['Director']:[]),...(animatedScan?['Follow body']:[]),
  ...(hasFace?['Face close-up']:[]),'Overview','Front','Three-quarter','Profile','Back','Top']
 const cameras=React.useMemo(()=>validCameras(p.cameraViews)?p.cameraViews:[],[p.cameraViews])
 const directed=view==='Director'&&sequence>0
 const shot=cameras.find(c=>directed?c.id===p.director.shots[0].cameraId:'saved:'+c.id===view)
 const [modified,setModified]=useState(false)
 const cameraView=shot||cameraOptions.includes(view)?view:'Fit'
 const chooseView=value=>{setView(value);setModified(false);reset(v=>v+1)}
 function drive(){
  seek(0);setSurfaceFor(null);chooseView('Fit');driveAs(true)
 }
 function keepDrive(){
  const recorded=controls.current?.recording()
  if(!recorded?.length||!subject)return
  const performance={...subject.performance,drive:recorded,path:[],ground:false}
  update(old=>updateInstance(old,subject.id,{performance}))
  if(animatedScan)chooseView('Follow body')
  driveAs(false);seek(0)
 }
 const views={cameras,shot:directed?null:shot,modified,chooseView,cameraReader,available:!!visible.length&&ready&&!loading,directed,duration,sequence,drive}
 const cameraLabel=k=>t(k==='Fit'?'Fit scene':k==='Top'?'Top view':k)
 return <>
  <main className="sceneWorkspace">
   {drawer&&<button className="shade" aria-label={t('Dismiss')} onClick={()=>open(null)}/>}
   <AssetRail {...{projects,assets,drawer,open,place,disabled}} askImport={()=>{open(null);askImport({})}}/>
   <section className={'viewport modelStage sceneView lit-'+lighting.preset+(expanded||driving?' expanded':'')+(driving?' driving':'')}
    aria-label={t('Scene preview')} onDragOver={allowDrop} onDrop={drop}
    onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))drag(false)}}>
    <Suspense fallback={null}>
     <SceneCanvas project={preview} {...{lighting,grid,tool,resetKey,cursor,duration,snapping,surface,canRenderFrame,selection}} view={cameraView} playing={duration>0&&playing}
      driving={driving} onDriveTime={n=>{if(driveTime.current)driveTime.current.textContent=n.toFixed(1)+' / 180 s'}}
      onGroupMove={moveGroup}
      wire={wire&&actor?.project.source!=='brandon'}
      shot={shot} onCameraMove={()=>setModified(true)}
      onTime={syncClock}
      controlsRef={controls} onIssue={report} onReady={setReady} onCameraReady={bindCamera}
      onSelect={select} onTransform={(id,patch)=>{setSurfaceFor(null);update(old=>updateInstance(old,id,patch))}}/>
    </Suspense>
    {driving&&<div className="driveHUD">
     <strong>● {t('Recording')} <output ref={driveTime}/></strong>
     <small>{t('WASD move · ← → turn · Shift run · Space jump · C crouch')}</small>
     <small>{t('Gamepad · Left stick move · Right stick turn · RB run · A jump · B crouch')}</small>
     <small>{t('Keeping this take replaces the movement path. Undo restores it.')}</small>
     <div><button className="outline" onClick={()=>driveAs(false)}>{t('Discard')}</button>
      <button className="primary" onClick={keepDrive}>{t('Keep movement')}</button></div>
    </div>}
    {!driving&&!!visible.length&&<>
     <div className="float sceneTools" role="group" aria-label={t('Scene tools')}>
      {tools.map(([key,Icon,label])=><button key={key} aria-label={t(label)}
       disabled={grouped&&(key==='rotate'||key==='scale')}
       title={t(grouped&&(key==='rotate'||key==='scale')?'Select one item to rotate or scale.':label)}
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
    {!driving&&duration>0&&<SceneTimeline ref={timeline} {...{duration,playing,seek,fps,sound,toggleSound}}
     solo={audio.solo} restoreMix={audio.restoreMix}
     toggle={()=>playing?seek(controls.current?.time()??0):play(true)}/>}
    <div className="viewControls">
     <label className="float camera"><Camera/><span>{shot&&!directed?shot.name+(modified?' *':''):cameraLabel(cameraView)}</span><ChevronDown/>
      <select aria-label={t('Model view')} value={cameraView} onChange={e=>chooseView(e.target.value)}>
       {cameraOptions.map(k=><option key={k} value={k}>{cameraLabel(k)}</option>)}
       {!!cameras.length&&<optgroup label={t('Saved cameras')}>
        {cameras.map(c=><option key={c.id} value={'saved:'+c.id}>{c.name} · {cameraRatio(c)}</option>)}
       </optgroup>}
      </select>
     </label>
     <div className="float tools">
      <button className="icon" aria-pressed={grid} title={t('Floor grid')} aria-label={t('Floor grid')} onClick={()=>setGrid(!grid)}><Grid3X3/></button>
      <button className="icon" aria-pressed={wire} title={t('Wireframe')} aria-label={t('Wireframe')} onClick={()=>setWire(!wire)}><Grid2X2/></button>
      <button className="icon" aria-label={t('Recenter scene')} title={shot?t('Recall {name}',{name:shot.name}):t('Recenter scene')} onClick={()=>chooseView(cameraView)}><Scan/></button>
     </div>
     <div className="spacer"/>
     <button className="float icon expand" aria-label={t(expanded?'Exit full screen':'Full screen')} onClick={()=>expand(!expanded)}>{expanded?<Minimize2/>:<Maximize2/>}</button>
    </div>
    {dragging&&<div className="sceneDrop"><Move3D/>{t('Drop to place')}</div>}
   </section>
   <SceneInspector {...{p,update,open,select,controls,projects,choose,disabled,notify,assets,beginMotion,removeMotion,arrange,views,audio,seek,selection,moveGroup}}/>
  </main>
  {importing&&<ImportAsset initial={importing} close={()=>askImport(null)} submit={importAsset}/>}
  {actor&&<VideoMotion item={actor} close={()=>capture(null)} onGenerate={applyMotion}
   initialMode={captureKind} getModels={()=>controls.current?.getModels(actor.id)}
   linkedAudio={actor.motion?.dialogue?audio.file(actor.project.files[0].key):undefined}
   hint={t(motionTarget(actor.motion?.original??actor.project).hint||'')}/>}
 </>
}
