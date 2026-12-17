import React,{useEffect,useRef,useState} from 'react'
import {Check,Copy,Download,Image as Picture,LoaderCircle,Maximize2,Minimize2,RotateCcw,Sun,X} from 'lucide-react'
import {api,buildCharacter} from './storage'
import {displayPose} from './poses'
import {exportBeard,exportParts} from './model'
import {faceSettings} from './sculpt.js'
import {editedLine,getHairline} from './hairline'
import {hasGroom,parseHairColor} from './hairColor'
import {defaultLighting,lightPresets,outputSize,renderSettings} from './renderSettings'

const stages={preparing:'Preparing model…',lighting:'Setting up lights…',sampling:'Rendering image…'}
const busy=job=>job?.status==='queued'||job?.status==='running'
const dimensions=({width,height})=>width+' × '+height

function Lights({lighting,update}){
 const {preset,exposure}=lighting
 const set=change=>update({lighting:{...lighting,...change}})
 return <>
  <div className="row lightsTitle"><h2>Lighting</h2>
   <button className="textButton" aria-label="Reset" title="Reset lighting" disabled={preset==='studio'&&!exposure} onClick={()=>set(defaultLighting)}><RotateCcw/><span>Reset</span></button>
  </div>
  <div className="lightChoices">
   {Object.entries(lightPresets).map(([key,name])=>
    <button key={key} aria-pressed={preset===key} onClick={()=>set({preset:key})}>
     <span className={'lightSample '+key}/>{name}
    </button>)}
  </div>
  <div className="lightLevel">
   <label htmlFor="light-exposure">Exposure</label>
   <output htmlFor="light-exposure">{exposure>0?'+':''}{exposure.toFixed(1)} EV</output>
   <input id="light-exposure" type="range" min="-2" max="2" step=".1" value={exposure}
    onChange={e=>set({exposure:e.target.valueAsNumber})}/>
  </div>
 </>
}

function Result({job,close}){
 const ref=useRef(),[zoom,setZoom]=useState(false),[copied,copy]=useState(false),[failed,fail]=useState(false)
 const file=job.path.split(/[\\/]/).pop()
 const {preset,exposure}=job.render
 useEffect(()=>{const dialog=ref.current;dialog.showModal();return()=>dialog.close()},[])
 return <dialog className="renderResult" ref={ref} aria-label="Rendered image"
  onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();close()}}}
  onCancel={e=>{e.preventDefault();close()}}>
  <div className="renderFrame">
   <div className="renderBar"><h2>Rendered image</h2><span>{lightPresets[preset]} · {exposure>0?'+':''}{exposure.toFixed(1)} EV</span>
    <div className="spacer"/><button className="icon" title={zoom?'Fit image':'Actual size'} aria-label={zoom?'Fit image':'Actual size'}
     onClick={()=>setZoom(!zoom)}>{zoom?<Minimize2/>:<Maximize2/>}</button>
    <button className="icon" aria-label="Close rendered image" onClick={close}><X/></button></div>
   <div className={'renderPlate'+(zoom?' actual':'')}>
    {failed?<p>Unable to load this image. Check the saved file below.</p>:
     <img src={job.image} alt="Character rendered in Blender" onError={()=>fail(true)}/>}
   </div>
   <div className="renderBar renderBottom">
    <div><strong>PNG · {dimensions(job.render)} px</strong><small title={job.path}>{job.path}</small></div>
    <button className="subtle" title={copied?'Path copied':'Copy path'} aria-label="Copy render path"
     onClick={async()=>{try{await navigator.clipboard.writeText(job.path);copy(true)}catch{window.prompt('Copy the image path',job.path)}}}>
     {copied?<Check/>:<Copy/>}</button>
    {!failed&&<a className="primary" href={job.image} download={file}><Download/>Download PNG</a>}
   </div>
  </div>
 </dialog>
}

function RenderOptions({job,lighting,quality,setQuality,cameraReader,wire,start,view}){
 const [frame,frameTo]=useState(null)
 useEffect(()=>{
  function refresh(){
   const next=cameraReader.current?.()
   frameTo(old=>old?.width===next?.width&&old?.height===next?.height?old:next)
  }
  refresh()
  const id=setInterval(refresh,450)
  return()=>clearInterval(id)
 },[cameraReader])
 return <>
  <div className="row"><h2>Render image</h2><span className="renderEngine">Cycles</span></div>
  {busy(job)?<div role="status" className="renderPending">
   <strong><LoaderCircle className="spin"/>{job.status==='queued'?'Queued…':stages[job.stage]||'Starting Blender…'}</strong>
   <small>You can close this panel while Blender works. The PNG will be saved in the exports folder.</small>
  </div>:<>
   <div className="renderChoices">
    {[['preview','Preview'],['final','Full']].map(([key,name])=><button key={key} aria-pressed={quality===key} onClick={()=>setQuality(key)}>
     {name}<small>{frame?dimensions(outputSize(frame,key)):'…'}</small>
    </button>)}
   </div>
   <small>{frame?lightPresets[lighting.preset]+' · Current camera · PNG':'Waiting for the model…'}</small>
   {wire&&<small>The render will use solid materials.</small>}
   <button className="primary full" disabled={!frame} onClick={start}><Picture/>Render image</button>
   {job?.status==='error'&&<p role="alert" className="warning">{job.error}</p>}
   {job?.status==='done'&&<button className="textButton full" onClick={view}><Check/>View last render</button>}
  </>}
 </>
}

import {supported} from './headLock'
export default function RenderTools({p,update,lighting,cameraReader,wire}){
 const toolbar=useRef(null),[panel,show]=useState(null),[quality,setQuality]=useState('final')
 const storageKey='forma-image-'+p.id
 const [job,setJob]=useState(()=>{
  const id=sessionStorage.getItem(storageKey)
  return id?{id,status:'running'}:null
 })
 // Each character keeps its most recent job while the tab is open. Switching
 // views detaches polling without interrupting the local Blender process.
 useEffect(()=>{
  if(!busy(job)||!job.id)return
  let alive=true
  const timer=setTimeout(async()=>{
   try{
    const next=await api('build/'+job.id)
    if(!alive)return
    setJob(next)
    if(next.status==='done')show(current=>current==='render'?'result':current)
    if(next.status==='error')sessionStorage.removeItem(storageKey)
   }catch(e){
    if(alive){sessionStorage.removeItem(storageKey);setJob({status:'error',error:e.message})}
   }
  },job.stage?1100:550)
  return()=>{alive=false;clearTimeout(timer)}
 },[job,storageKey])
 useEffect(()=>{
  if(!panel||panel==='result')return
  function away(e){if(!toolbar.current?.contains(e.target))show(null)}
  function escape(e){if(e.key==='Escape'){e.preventDefault();show(null)}}
  document.addEventListener('pointerdown',away)
  document.addEventListener('keydown',escape)
  return()=>{document.removeEventListener('pointerdown',away);document.removeEventListener('keydown',escape)}
 },[panel])
 async function start(){
  if(busy(job))return
  try{
   if(!supported(p))throw Error('Restore the saved head revision before rendering.')
   const render=renderSettings(cameraReader.current?.(),lighting,quality)
   if(displayPose(p))render.pose=displayPose(p)
   setJob({status:'queued'})
   const next=await buildCharacter(p,{
    name:p.name,source:p.source,hair:p.hair,hairFit:p.hairFit,shirt:p.shirt??null,move:p.move,
    hairColor:hasGroom(p)?parseHairColor(p.hairColor):null,hairline:editedLine(p)?getHairline(p):null,
    beard:exportBeard(p),...faceSettings(p),parts:exportParts(p),render
   })
   sessionStorage.setItem(storageKey,next.id)
   setJob(next)
  }catch(e){setJob({status:'error',error:e.message})}
 }
 function toggle(key){show(value=>value===key?null:key)}
 return <div className="renderTools" ref={toolbar}>
  <div className="float renderActions">
   <button aria-label="Lighting" title="Lighting" aria-expanded={panel==='lights'} onClick={()=>toggle('lights')}><Sun/><span>Lighting</span></button>
   <button aria-label="Render" title="Render image" aria-expanded={panel==='render'} onClick={()=>toggle('render')}>
    {busy(job)?<LoaderCircle className="spin"/>:<Picture/>}<span>Render</span>
    {job?.status==='done'&&<i aria-label="Render complete"/>}
   </button>
  </div>
  {(panel==='lights'||panel==='render')&&<div className={'renderPopover '+panel} role="region" aria-label={panel==='lights'?'Lighting controls':'Image settings'}>
   {panel==='lights'?<Lights lighting={lighting} update={update}/>:
    <RenderOptions {...{job,lighting,cameraReader,wire,quality,setQuality,start}} view={()=>show('result')}/>}
  </div>}
  {panel==='result'&&job?.image&&<Result job={job} close={()=>show(null)}/>}
 </div>
}
