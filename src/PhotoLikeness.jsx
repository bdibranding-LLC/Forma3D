import React,{useEffect,useRef,useState} from 'react'
import {usePreferences} from './preferences.jsx'
import {folderModels} from './trackingWorker.js'
import bundledModels from './trackingAssets.js'
import {likenessRecord} from './likeness.js'

const labels={jaw:['Jaw width','Ancho de mandíbula'],cheeks:['Cheek width','Ancho de pómulos'],
 chinWidth:['Chin width','Ancho de mentón'],nose:['Nose projection','Proyección de nariz'],
 chin:['Chin projection','Proyección de mentón'],forehead:['Forehead slope','Inclinación frontal']}

export default function PhotoLikeness({value,onChange,s,busy,wait}){
 const {trackingPath}=usePreferences()
 const [front,setFront]=useState(null),[side,setSide]=useState(null)
 const [message,status]=useState('')
 const worker=useRef(),sideInput=useRef(),values=likenessRecord(value)
 useEffect(()=>()=>worker.current?.terminate(),[])
 function fit(){
  const path=trackingPath?folderModels.face:bundledModels?.face
  wait(true);status('')
  function finish({values,error}){
   worker.current?.terminate();wait(false)
   if(values){
    onChange(values)
    status(side?s('Front and side fitted.','Frente y perfil ajustados.'):s('Front fitted. Adjust depth below.','Frente ajustado. Ajusta la profundidad abajo.'))
   }else status(error==='front'?s('Use one clear, front-facing face.','Usa una sola cara de frente y nítida.'):
    error==='side'?s('Use a clear three-quarter profile, or remove the side photo.','Usa un perfil de tres cuartos o quita la foto lateral.'):
    s('Check the local face model in Settings.','Verifica el modelo facial local en Ajustes.'))
  }
  if(!path)return finish({})
  try{
   const w=worker.current=new Worker(new URL('./likenessWorker.js',import.meta.url),{type:'module'})
   w.onmessage=e=>finish(e.data)
   w.onerror=()=>finish({})
   w.postMessage({front,side,path})
  }catch{finish({})}
 }
 return <details className="designControls">
  <summary>{s('Photo likeness','Parecido por foto')}</summary>
  <small>{s('Use a neutral expression and a clear view. Only the estimated proportions are saved. Photos stay on this device.',
   'Usa una expresión neutra y una vista clara. Solo se guardan las proporciones estimadas. Las fotos quedan en este dispositivo.')}</small>
  {[[s('Front photo','Foto frontal'),setFront],[s('Side photo (optional)','Foto de perfil (opcional)'),setSide]].map(([label,set],i)=>
   <label key={i}>{label}<input ref={i?sideInput:null} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
    onChange={e=>{set(e.target.files?.[0]);status('')}}/></label>)}
  {side&&<button className="textButton" disabled={busy} onClick={()=>{sideInput.current.value='';setSide(null);status('')}}>{s('Remove side photo','Quitar foto lateral')}</button>}
  <button className="outline full" onClick={fit} disabled={!front||busy}>{busy?s('Fitting…','Ajustando…'):s('Fit from photos','Ajustar con fotos')}</button>
  {message&&<small role="status">{message}</small>}
  {Object.entries(labels).map(([key,title])=><label className="bodySlider" key={key}>
   <span className="row">{s(...title)}<output>{Math.round(values[key]*100)}</output></span>
   <input type="range" min="-100" max="100" disabled={busy} aria-label={s(...title)} value={Math.round(values[key]*100)}
    onChange={e=>onChange({...values,[key]:+e.target.value/100})}/>
  </label>)}
  <button className="textButton" disabled={busy||!value} onClick={()=>{onChange(undefined);status('')}}>{s('Reset proportions','Restablecer proporciones')}</button>
 </details>
}
