import React,{useEffect,useRef,useState} from 'react'
import {Download,LoaderCircle,RotateCcw} from 'lucide-react'
import {activeScope} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import {download} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {exportStem} from './exportName.js'
import {cinematicControls,cinematicDefaults,cinematicErrors} from './cinematicHead.js'
import './cinematicHead.css'

const labels={
 spacing:['Eye center spacing','Distancia entre centros de los ojos'],
 roughnessOffset:['Roughness offset','Ajuste de rugosidad'],
 scatterStrength:['Skin scattering','Dispersión en la piel'],
 fuzz:['Fine facial hair','Vello facial'],
 stubble:['Stubble','Barba corta'],
 brows:['Brow density','Densidad de cejas'],
 clump:['Hair grouping','Agrupación del vello']
}

export default function CinematicHead({project,head,busy,setBusy,connected,flush,savedRevision}){
 const preferences=usePreferences(),es=preferences.language==='es'
 const s=(en,spanish)=>es?spanish:en
 const [settings,setSettings]=useState(cinematicDefaults),[error,warn]=useState('')
 const controller=useRef()
 useEffect(()=>()=>controller.current?.abort(),[])
 const modified=Object.keys(settings).some(key=>settings[key]!==cinematicDefaults[key])
 function slider(name){
  const [min,max,step]=cinematicControls[name],value=settings[name]
  const label=s(...labels[name])
  const amount=name==='spacing'?value.toFixed(1)+' mm':name==='roughnessOffset'?
   (value>0?'+':'')+value.toFixed(2):Math.round(value*100)+'%'
  const text=es?amount.replace('.',','):amount
  return <label key={name}><span>{label}</span><output>{text}</output>
   <input type="range" aria-label={label} aria-valuetext={text} min={min} max={max} step={step}
    value={value} disabled={busy} onChange={e=>setSettings({...settings,[name]:e.target.valueAsNumber})}/>
  </label>
 }
 async function save(){
  if(busy||controller.current)return
  const scope=activeScope,request=new AbortController()
  controller.current=request
  setBusy(true);warn('')
  try{
   await flush()
   const revision=savedRevision(project)
   if(!revision||scope!==activeScope)throw Error(s(...cinematicErrors.changed))
   const query=new URLSearchParams({project:project.id,key:head.key,revision})
   const result=await fetch('/api/cinematic-head?'+query,{
    method:'POST',mode:'same-origin',redirect:'error',signal:request.signal,
    headers:{...editorHeaders(),'X-Forma-Scope':scope,'Content-Type':'application/json'},
    body:JSON.stringify(settings)
   })
   if(!result.ok){
    const {error}=await result.json()
    const message=Object.values(cinematicErrors).find(([en])=>error===en)
    throw Error(s(...(message??(result.status===409?cinematicErrors.changed:cinematicErrors.failed))))
   }
   if(result.headers.get('Content-Type')!=='application/zip')throw Error(s(...cinematicErrors.failed))
   const zip=await result.blob()
   request.signal.throwIfAborted()
   if(scope!==activeScope||revision!==savedRevision(project))throw Error(s(...cinematicErrors.changed))
   download(zip,exportStem(project.name,preferences)+'-Cinematic.zip')
  }catch(e){
   if(!request.signal.aborted)warn(e.message)
  }finally{controller.current=null;setBusy(false)}
 }
 return <div className="exportBlock">
  <div className="row"><h2>{s('Cinematic head','Cabeza cinematográfica')}</h2>
   <button className="textButton" disabled={!modified||busy} onClick={()=>setSettings(cinematicDefaults)}>
    <RotateCcw/>{s('Reset','Restablecer')}
   </button>
  </div>
  <strong className="long">{head.name}</strong>
  <p>{s('Build an Unreal Engine 5.7 head with facial expressions, layered skin and individual facial hairs.',
   'Prepara una cabeza para Unreal Engine 5.7 con expresiones, piel por capas y vello facial individual.')}</p>
  <small>{s('Use an upright, neutral head with fitted Forma3D eyes and one textured skin material. Only the saved GLB is exported. Other parts and project transforms stay here.',
   'Usa una cabeza erguida y neutra con ojos de Forma3D ajustados y un material de piel con textura. Solo se exporta el GLB guardado. Las demás piezas y transformaciones se conservan aquí.')}</small>
  <div className="cinematicControls">{slider('spacing')}</div>
  <small>{s('Spacing sets the physical scale. Measure between the centers of the two eye openings.',
   'La distancia fija la escala física. Mide entre los centros de las dos aberturas oculares.')}</small>
  <div className="cinematicControls">{['roughnessOffset','scatterStrength','fuzz','stubble','brows','clump'].map(slider)}</div>
  {connected===false&&<p role="alert" className="warning">{s(...cinematicErrors.blender)}</p>}
  <button className="primary full" onClick={save} disabled={busy||!connected}>
   {busy?<LoaderCircle className="spin"/>:<Download/>}
   {busy?s('Building in Blender…','Preparando en Blender…'):s('Download cinematic ZIP','Descargar ZIP cinematográfico')}
  </button>
  {error&&<p role="alert" className="warning long">{error}</p>}
 </div>
}
