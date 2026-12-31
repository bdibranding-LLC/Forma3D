import React,{useEffect,useRef,useState} from 'react'
import {usePreferences} from './preferences.jsx'
import {folderModels} from './trackingWorker.js'
import bundledModels from './trackingAssets.js'
import {likenessRecord} from './likeness.js'

const labels={jaw:['Jaw width'],cheeks:['Cheek width'],
 chinWidth:['Chin width'],nose:['Nose projection'],
 chin:['Chin projection'],forehead:['Forehead slope']}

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
    status(side?s('Front and side fitted.'):s('Front fitted. Adjust depth below.'))
   }else status(error==='front'?s('Use one clear, front-facing face.'):
    error==='side'?s('Use a clear three-quarter profile, or remove the side photo.'):
    s('Check the local face model in Settings.'))
  }
  if(!path)return finish({})
  try{
   const w=worker.current=new Worker(new URL('./likenessWorker.js',import.meta.url),{type:'module'})
   w.onmessage=e=>finish(e.data)
   w.onerror=()=>finish({})
   w.postMessage({front,side,path,previous:values})
  }catch{finish({})}
 }
 return <details className="designControls">
  <summary>{s('Photo likeness')}</summary>
  <small>{s('Use a neutral expression and a clear view. Only the estimated proportions are saved. Photos stay on this device.')}</small>
  {[[s('Front photo'),setFront],[s('Side photo (optional)'),setSide]].map(([label,set],i)=>
   <label key={i}>{label}<input ref={i?sideInput:null} type="file" accept="image/png,image/jpeg,image/webp" disabled={busy}
    onChange={e=>{set(e.target.files?.[0]);status('')}}/></label>)}
  {side&&<button className="textButton" disabled={busy} onClick={()=>{sideInput.current.value='';setSide(null);status('')}}>{s('Remove side photo')}</button>}
  <button className="outline full" onClick={fit} disabled={!front||busy}>{busy?s('Fitting…'):s('Fit from photos')}</button>
  {message&&<small role="status">{message}</small>}
  {Object.entries(labels).map(([key,title])=><label className="bodySlider" key={key}>
   <span className="row">{s(...title)}<output>{Math.round(values[key]*100)}</output></span>
   <input type="range" min="-100" max="100" disabled={busy} aria-label={s(...title)} value={Math.round(values[key]*100)}
    onChange={e=>onChange({...values,[key]:+e.target.value/100})}/>
  </label>)}
  <button className="textButton" disabled={busy||!value} onClick={()=>{onChange(undefined);status('')}}>{s('Reset proportions')}</button>
 </details>
}
