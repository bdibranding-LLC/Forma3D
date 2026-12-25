import React,{useEffect,useRef,useState} from 'react'
import {RotateCcw} from 'lucide-react'
import {activeScope,assetURL} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import './inspection.css'

async function readModel(url,signal,request){
 const res=await fetch(url,{signal,redirect:'error',mode:'same-origin',
  headers:{...editorHeaders(),'X-Forma-Scope':activeScope,...(request?{'Content-Type':'application/json'}:{})},
  ...(request?{method:'POST',body:JSON.stringify(request)}:{})})
 if(!res.ok)throw Error('Preview unavailable')
 return res.arrayBuffer()
}

export default function CleanupCompare({input,preview,s}){
 const host=useRef(null)
 const [viewer,setViewer]=useState(null),[role,select]=useState('main'),[wire,setWire]=useState(false)
 const [failed,fail]=useState(false),[retry,reload]=useState(0)
 useEffect(()=>{
  const controller=new AbortController(),signal=controller.signal
  let view
  async function load(){
   const {inspectionViewer}=await import('./inspectionViewer.js')
   signal.throwIfAborted()
   view=await inspectionViewer(host.current,{levels:{
    main:signal=>readModel(assetURL(input.key),signal),
    clean:signal=>readModel('/api/cleanup/preview',signal,{...input,preview})
   }},signal)
   if(signal.aborted)view.dispose()
   else setViewer(view)
  }
  load().catch(()=>{if(!signal.aborted)fail(true)})
  return ()=>{controller.abort();view?.dispose()}
 },[input,preview,retry])
 useEffect(()=>{viewer?.update({role,style:wire?'wire':'solid'})},[viewer,role,wire])
 if(failed)return <div role="alert">
  <small>{s('Could not display both meshes. You can still use the original.','No se pudieron mostrar las dos mallas. Puedes usar el original.')}</small>
  <button className="textButton" onClick={()=>{fail(false);reload(n=>n+1)}}>{s('Retry preview','Reintentar vista previa')}</button>
 </div>
 return <section className="cleanupComparison" aria-label={s('Compare meshes','Comparar mallas')}>
  <div className="inspectionCanvas" ref={host}/>
  <div className="inspectionActions">
   <button className="outline" disabled={!viewer} aria-pressed={role==='main'} onClick={()=>select('main')}>{s('Before','Antes')}</button>
   <button className="outline" disabled={!viewer} aria-pressed={role==='clean'} onClick={()=>select('clean')}>{s('After','Después')}</button>
   <button className="outline" disabled={!viewer} aria-pressed={wire} onClick={()=>setWire(!wire)}>{s('Wireframe','Alambre')}</button>
   <button className="textButton" disabled={!viewer} onClick={()=>viewer.reset()} aria-label={s('Reset view','Restablecer vista')} title={s('Reset view','Restablecer vista')}><RotateCcw/></button>
  </div>
  <small role="status">{viewer?viewer.stats[role].triangles.toLocaleString()+' '+s('triangles · Drag to orbit, scroll to zoom','triángulos · Arrastra para girar, usa la rueda para acercar'):s('Loading both meshes…','Cargando ambas mallas…')}</small>
 </section>
}
