import React,{useEffect,useRef,useState} from 'react'
import {Download,LoaderCircle,Play} from 'lucide-react'
import {api,asset} from './storage.js'
import {activeScope} from './workspaceSession.js'
import {usePreferences} from './preferences.jsx'
import {armSettings} from './slatePoses.js'
import {armTarget,localWalker,nativeWalker,updateArms} from './armProjects.js'
import {previewArms,scanPlayer} from './scanPreview.js'
import ArmControls from './SlateArms.jsx'
import './scanMotion.css'

export default function ArmEditor(props){
 const file=armTarget(props.p)
 if(!file)return null
 return <Performance key={(props.itemId??props.p.id)+file.key} {...props} file={file}/>
}

function Performance({p,file,itemId,clock,getModels,modelRef,loading,mode,modeTo,update,addPerformance,recorded}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const current=armSettings(file.armMotion)
 const walk=localWalker(file),native=nativeWalker(file)
 const [value,change]=useState(()=>current??{body:native?'native':walk&&file.walkCycle?'walk':'idle'})
 const [busy,setBusy]=useState(false),[error,warn]=useState('')
 const pending=useRef(null)
 const dirty=JSON.stringify(current)!==JSON.stringify(armSettings(value))
 const needModel=file.studio&&!itemId&&mode!=='3D model'
 const playhead=current&&(clock??(mode==='Motion'?{
  time:()=>scanPlayer(file.key)?.time()??0,seek:t=>scanPlayer(file.key)?.seek(t)
 }:null))
 useEffect(()=>()=>pending.current?.abort(),[])
 useEffect(()=>{
  if(dirty)return previewArms(file,itemId,value,recorded)
 },[dirty,file,itemId,value,recorded])
 async function apply(){
  if(pending.current)return
  const controller=pending.current=new AbortController(),scope=activeScope
  const signal=controller.signal
  function check(){
   signal.throwIfAborted()
   if(scope!==activeScope)throw Error(s('Reopen this workspace.','Vuelve a abrir este espacio.'))
  }
  setBusy(true);warn('')
  try{
   const {armAsset}=await import('./armAssets.js')
   check()
   let bytes
   if(!file.studio){
    const response=await fetch(asset(file),{signal,redirect:'error'})
    if(!response.ok)throw Error(s('Could not load the body.','No se pudo cargar el cuerpo.'))
    bytes=await response.arrayBuffer()
   }
   check()
   const data=await armAsset({bytes,project:p,file,value,signal,models:getModels??(()=>modelRef.current?.())})
   check()
   const {key}=await api('assets/glb','POST',new Blob([data],{type:'model/gltf-binary'}))
   check()
   const next={key,size:data.byteLength}
   if(!itemId&&!current)addPerformance(file,next,value)
   else{
    update(old=>updateArms(old,itemId,file.key,next,value))
    if(!itemId)modeTo('Motion')
   }
  }catch(e){
   if(!signal.aborted)warn(e.message)
  }finally{
   if(!signal.aborted){pending.current=null;setBusy(false)}
  }
 }
 const actions={
  idle:s('At ease','En reposo'),still:s('Still body','Cuerpo quieto'),
  ...(native?{native:s('Brandon walk','Caminata de Brandon')}:{}),
  ...(walk?{walk:s('Walk in place','Caminar en el sitio')}:{})
 }
 const header=<>
  {recorded?<small>{s('The recording drives the body. Hand keys follow the playhead.',
   'La grabación controla el cuerpo. Las manos siguen el cursor.')}</small>:
   <label>{s('Body motion','Movimiento corporal')}
    <select value={value.body} onChange={e=>change({...value,body:e.target.value})}>
     {Object.entries(actions).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
   </label>}
  {!current&&<small>{file.studio?
   s('Includes the visible Studio outfit.','Incluye el vestuario visible del estudio.'):
   native?s('Fits two cycles of the saved walk to the 8 s performance.','Ajusta dos ciclos de la caminata guardada a la actuación de 8 s.'):
   walk?s('Includes this body and its built-in outfit.','Incluye este cuerpo y su vestuario integrado.'):
   s('Use a rigged humanoid or an upright A or T pose with separate fingers. For a closer fit, use Auto-rig body first.',
   'Usa un humanoide con rig o una pose A o T de pie con dedos separados. Para ajustar el esqueleto, usa primero Rig automático.')}</small>}
 </>
 return <div className="scanEditor armPanel">
  {current&&<div className="row"><strong>{s('Performance','Actuación')}</strong><small>{s('8 s loop','Ciclo de 8 s')}</small></div>}
  <fieldset className="scanInputs" disabled={busy}>
   <ArmControls {...{value,header,s}} clock={playhead} change={v=>{change(v);warn('')}}>
    {!current&&<div className="armBuild">
     <small>{itemId?s('Changes only this scene copy.','Solo cambia esta copia de la escena.'):
      s('Creates a separate 8 s performance and keeps the original.','Crea una actuación de 8 s aparte y conserva el original.')}</small>
     {needModel?<button type="button" className="outline full" onClick={()=>modeTo('3D model')}>
      {s('Show character in 3D','Mostrar personaje en 3D')}</button>:
      <button type="button" className="primary full" disabled={loading||busy} onClick={apply}>
       {busy?<LoaderCircle className="spin"/>:<Play/>}
       {busy?s('Building…','Creando…'):itemId?s('Animate character','Animar personaje'):s('Create performance','Crear actuación')}
      </button>}
    </div>}
   </ArmControls>
  </fieldset>
  {current&&dirty&&<>
   <button className="textButton" disabled={busy} onClick={()=>{change(current);warn('')}}>{s('Discard changes','Descartar cambios')}</button>
   <button className="primary full" disabled={loading||busy} onClick={apply}>
    {busy?<LoaderCircle className="spin"/>:<Play/>}
    {busy?s('Building…','Creando…'):s('Apply performance','Aplicar actuación')}
   </button>
  </>}
  {current&&!itemId&&mode!=='Motion'&&<button className="outline full" onClick={()=>{
   update({stage:5,active:file.key});modeTo('Motion')
  }}><Play/>{s('Preview motion','Ver movimiento')}</button>}
  {current&&<a className="textButton" href={asset(file)} download={file.name}>
   <Download/>{s('Download animated GLB','Descargar GLB animado')}</a>}
  {error&&<small className="warning" role="alert">{error}</small>}
 </div>
}
