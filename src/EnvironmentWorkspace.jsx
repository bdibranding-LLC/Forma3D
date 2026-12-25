import React,{lazy,Suspense,useCallback,useEffect,useMemo,useRef,useState} from 'react'
import {Camera,Check,ChevronDown,Dices,Download,Focus,Folder,Grid2X2,Grid3X3,House,Layers3,LoaderCircle,Maximize2,Minimize2,Mountain,RotateCcw,X} from 'lucide-react'
import {environmentDefaults,environmentRanges,normalizeEnvironment} from './environmentSettings.js'
import {environmentPresets,environmentPreview} from './environmentModel.js'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {download} from './storage.js'
import {exportStem} from './exportName.js'
import {lightingFor} from './renderSettings.js'
import {separateEdit} from './versions.js'
import {Modal} from './Panels.jsx'
import {AssetThumb} from './SceneWorkspace.jsx'
import RenderTools from './RenderTools.jsx'
import './environment.css'
import BuildMap from './BuildMap.jsx'

const SceneCanvas=lazy(()=>import('./SceneCanvas.jsx'))
const presets=environmentPresets.map(({name,settings})=>({name,mode:'environment',files:[],environment:settings}))
const ranges={width:'Width',depth:'Depth',height:'Height',relief:'Hill height',trees:'Trees',seed:'Seed',doorAngle:'Opening angle'}
const finishes={wallColor:'Walls',floorColor:'Floor',trimColor:'Trim',groundColor:'Ground',treeColor:'Foliage'}
const views=['Overview','Front','Profile','Back','Top']
const label=view=>view==='Top'?'Top view':view
const matches=(settings,preset)=>Object.keys(settings).length===Object.keys(preset).length&&Object.entries(preset).every(([key,value])=>settings[key]===value)

function Presets({t,drawer,open,settings,request}){
 return <aside className={'rail environmentRail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2><Mountain/>{t('Environments')}</h2>
   {drawer&&<button className="icon" onClick={()=>open(null)} aria-label={t('Close')}><X/></button>}
  </div>
  <div className="environmentPresets">
   {['room','terrain'].map(kind=><section key={kind}>
    <h3>{t(kind==='room'?'Interiors':'Landscapes')}</h3>
    {presets.filter(p=>p.environment.kind===kind).map(p=>{
     const e=p.environment,selected=matches(settings,e)
     return <button key={p.name} aria-pressed={selected} aria-label={t(p.name)}
       onClick={()=>selected?open(null):request(p)}>
      <AssetThumb p={p} large/>
      <span><strong>{t(p.name)}</strong><small>{e.width} × {e.depth} m</small></span>
      {selected&&<Check/>}
     </button>
    })}
   </section>)}
  </div>
  <div className="railFooter"><button onClick={()=>open('files')}><Folder/>{t('Project settings')}</button></div>
 </aside>
}

function Dimension({t,settings,field,change}){
 const [min,max]=environmentRanges[settings.kind][field]
 const [draft,set]=useState(null)
 const value=settings[field],title=t(ranges[field])
 const integer=field==='trees'||field==='seed'||field==='doorAngle'
 function commit(){
  if(draft!==null&&draft!==''&&Number.isFinite(Number(draft)))change({[field]:Number(draft)})
  set(null)
 }
 return <div className="envDimension">
  <div className="row"><label htmlFor={'env-'+field}>{title}</label>
   <span><input type="number" id={'env-'+field} min={min} max={max} step={integer?1:.1} value={draft??value}
    onChange={e=>set(e.target.value)} onBlur={commit}
    onKeyDown={e=>{if(e.key==='Enter')e.target.blur();if(e.key==='Escape')set(null)}}/>
    {field==='doorAngle'?'°':!integer&&'m'}
    {field==='seed'&&<button className="icon" title={t('New seed')} aria-label={t('New seed')}
     onClick={()=>change({seed:(value+Math.floor(Math.random()*9998))%9999+1})}><Dices/></button>}
   </span>
  </div>
  {field!=='seed'&&<input type="range" aria-label={t('Adjust {field}',{field:title})} value={value} min={min} max={max}
   step={integer?1:.1} onChange={e=>change({[field]:e.target.valueAsNumber})}/>}
 </div>
}

function EnvironmentInspector({t,p,settings,update,open,request,notify,preferences}){
 const [packing,pack]=useState(false)
 const room=settings.kind==='room',Icon=room?House:Mountain
 const defaults=environmentDefaults[settings.kind]
 function change(patch){
  update(old=>{
   const environment=normalizeEnvironment({...old.environment,...patch})
   return Object.keys(patch).every(k=>old.environment[k]===environment[k])?{}:{environment}
  })
 }
 async function save(){
  pack(true)
  try{
   const {environmentGLB}=await import('./environmentExport.js')
   const bytes=await environmentGLB(settings)
   download(new Blob([bytes],{type:'model/gltf-binary'}),exportStem(p.name,preferences)+'.glb')
  }catch(error){notify(error.message)}finally{pack(false)}
 }
 return <aside className="inspector environmentInspector">
  <div className="scroll" key={settings.kind}>
   <div className="row">
    <h1><Icon/>{t(room?'Room':'Terrain')}</h1>
    <button className="textButton" disabled={matches(settings,defaults)} onClick={()=>request({environment:defaults})}><RotateCcw/>{t('Reset')}</button>
   </div>
   <section>
    <h2>{t('Dimensions')}</h2>
    {['width','depth',room?'height':'relief'].map(k=>
     <Dimension key={k} field={k} {...{t,settings,change}}/>)}
   </section>
   <BuildMap {...{settings,change}}/>
   <section>
    <label className="row envToggle">{preferences.language==='es'?'Detalle cinematográfico':'Film set detail'}
     <input type="checkbox" checked={!!settings.filmSet} onChange={e=>change({filmSet:e.target.checked})}/>
    </label>
    <small>{room?(preferences.language==='es'?'Roble escaneado, vigas y herrajes':'Scanned wood, beams and ironwork'):
     (preferences.language==='es'?'Suelo escaneado, ramas, hierba y helechos':'Scanned forest floor, branches, grasses and ferns')}</small>
   </section>
   <section>
    <h2>{t(room?'Openings':'Landscape')}</h2>
    {!room&&['seed','trees'].map(k=><Dimension key={k} field={k} {...{t,settings,change}}/>)}
    {(room?settings.walls?[]:[['window','Window'],['door','Doorway']]:[['rocks','Rocks']]).map(([field,title])=>
     <label className="row envToggle" key={field}>{t(title)}
      <input type="checkbox" checked={settings[field]} onChange={e=>change({[field]:e.target.checked})}/>
     </label>)}
    {room&&(settings.walls?settings.walls.some(w=>w[4]===1):settings.door)&&<>
     <label className="row envToggle">{t('Hinged door')}
      <input type="checkbox" checked={settings.doorLeaf} onChange={e=>change({doorLeaf:e.target.checked})}/>
     </label>
     {settings.doorLeaf&&<Dimension field="doorAngle" {...{t,settings,change}}/>}
    </>}
   </section>
   <section>
    <h2>{t('Colors')}</h2>
    {Object.entries(finishes).filter(([field])=>field in settings).map(([field,title])=>
     <label className="row envColor" key={field}>{t(title)}
      <span>{settings[field]}<input type="color" aria-label={t(title)} value={settings[field]} onChange={e=>change({[field]:e.target.value})}/></span>
     </label>)}
   </section>
  </div>
  <div className="envActions">
   <button className="primary full" onClick={()=>open('place')}><Layers3/>{t('Add to scene')}</button>
   <button className="outline full" disabled={packing} onClick={save}>
    {packing?<LoaderCircle className="spin"/>:<Download/>}{t('Download GLB')}
   </button>
  </div>
 </aside>
}

export default function EnvironmentWorkspace({p,drawer,open,update,notify,renderRequest}){
 const preferences=usePreferences(),t=translator(preferences.language)
 const [expanded,expand]=useState(false),[wire,setWire]=useState(false),[grid,setGrid]=useState(false)
 const [view,setView]=useState('Overview'),[resetKey,reset]=useState(0),[problem,report]=useState('')
 const [pending,request]=useState(null)
 const cameraReader=useRef(null),bindCamera=useCallback(read=>{cameraReader.current=read},[])
 const preview=useMemo(()=>environmentPreview(p),[p])
 const settings=normalizeEnvironment(p.environment),lighting=lightingFor(p)
 function apply(){
  update({environment:{...pending.environment},[separateEdit]:true})
  request(null);open(null)
  setView('Overview');reset(v=>v+1)
 }
 useEffect(()=>{
  if(!expanded)return
  const close=e=>{if(!e.defaultPrevented&&e.key==='Escape')expand(false)}
  window.addEventListener('keydown',close)
  return ()=>window.removeEventListener('keydown',close)
 },[expanded])
 return <main className="environmentWorkspace">
  {drawer&&<button className="shade" aria-label={t('Dismiss')} onClick={()=>open(null)}/>}
  <Presets {...{t,drawer,open,settings,request}}/>
  <section className={'viewport modelStage sceneView envView lit-'+lighting.preset+(expanded?' expanded':'')} aria-label={t('Environment preview')}>
   <Suspense fallback={<div className="empty">{t('Loading preview…')}</div>}>
    <SceneCanvas project={preview} {...{lighting,wire,grid,view,resetKey}} tool="orbit" onIssue={report} onCameraReady={bindCamera}/>
   </Suspense>
   <label className="float camera envCamera"><Camera/><span>{t(label(view))}</span><ChevronDown/>
    <select aria-label={t('Model view')} value={view} onChange={e=>{setView(e.target.value);reset(v=>v+1)}}>
     {views.map(v=><option key={v} value={v}>{t(label(v))}</option>)}
    </select>
   </label>
   <RenderTools {...{p,update,cameraReader,lighting,wire,renderRequest}}/>
   {problem&&<div className="problem" role="alert">{problem}</div>}
   <div className="viewControls">
    <div className="float tools">
     <button className="icon" title={t('Floor grid')} aria-label={t('Floor grid')} aria-pressed={grid} onClick={()=>setGrid(!grid)}><Grid3X3/></button>
     <button className="icon" title={t('Wireframe')} aria-label={t('Wireframe')} aria-pressed={wire} onClick={()=>setWire(!wire)}><Grid2X2/></button>
     <button className="icon" title={t('Recenter model')} aria-label={t('Recenter model')} onClick={()=>reset(v=>v+1)}><Focus/></button>
    </div>
    <div className="spacer"/>
    <span className="envArea">{settings.width} × {settings.depth} m · {Number((settings.width*settings.depth).toFixed(2))} m²</span>
    <button className="float icon expand" aria-label={t(expanded?'Exit full screen':'Full screen')} onClick={()=>expand(!expanded)}>{expanded?<Minimize2/>:<Maximize2/>}</button>
   </div>
  </section>
  <EnvironmentInspector {...{t,p,settings,update,open,request,notify,preferences}}/>
  {pending&&<Modal title={settings.kind==='room'?'Replace this room?':'Replace this terrain?'} open={request}>
   <strong>{t(pending.name||'Default settings')} · {pending.environment.width} × {pending.environment.depth} m</strong>
   <p>{t('This will replace the current layout, dimensions and colors. You can undo this change.')}</p>
   <div className="actions">
    <button onClick={()=>request(null)}>{t('Cancel')}</button>
    <button className="primary" onClick={apply}>{t(pending.name?'Apply preset':'Reset')}</button>
   </div>
  </Modal>}
 </main>
}
