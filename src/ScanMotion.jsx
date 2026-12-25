import React,{useEffect,useRef,useState} from 'react'
import {Download,LoaderCircle,Play} from 'lucide-react'
import {api,asset} from './storage.js'
import {activeScope} from './workspaceSession.js'
import {usePreferences} from './preferences.jsx'
import {replacePerformance} from './scanPeople.js'
import {scanDefaults,scanLoop,scanName,scanHasHands,scanActions,scanExpressions,scanMouths,scanSettings} from './scanPerformance.js'
import ArmControls from './SlateArms.jsx'
import {previewScan,scanPlayer} from './scanPreview.js'
import './scanMotion.css'

export function ScanInputs({name,value,change,busy,s,clock,trail=false,recorded=false}){
 const actions={idle:s('At ease','En reposo'),walk:trail==='path'?s('Walk along path','Caminar por la ruta'):
  trail?s('Walk on trail','Caminar por el sendero'):s('Walk in place','Caminar en el sitio'),
  still:s('Still body','Cuerpo quieto'),static:s('Original scan','Escaneo original')}
 const expressions={natural:s('Natural changes','Cambios naturales'),smile:s('Warm smile','Sonrisa cálida'),
  attentive:s('Attentive','Atención'),concern:s('Concerned','Preocupación'),neutral:s('Neutral','Neutral')}
 const mouths={natural:s('Natural','Natural'),talk:s('Talking','Hablar'),
  conversation:s('Conversation','Conversación'),laugh:s('Laughing','Reír'),closed:s('Closed','Cerrada')}
 return <fieldset className="scanInputs" disabled={busy}>
  <label>{recorded?s('Body motion after clearing','Movimiento al borrar la grabación'):s('Body motion','Movimiento corporal')}
   <select value={value?.body??'static'} onChange={event=>{
    const body=event.target.value
    change(body==='static'?null:{...(value??scanDefaults),body})
   }}>
    {[...scanActions,'static'].map(key=><option key={key} value={key}>{actions[key]}</option>)}
   </select>
  </label>
  {value&&<>
   <label>{s('Expression','Expresión')}
    <select value={value.expression} onChange={e=>change({...value,expression:e.target.value})}>
     {scanExpressions.map(key=><option key={key} value={key}>{expressions[key]}</option>)}
    </select>
   </label>
   <label>{s('Mouth motion','Movimiento de la boca')}
    <select value={value.mouth??'natural'} onChange={e=>change({...value,mouth:e.target.value})}>
     {scanMouths.map(key=><option key={key} value={key}>{mouths[key]}</option>)}
    </select>
   </label>
   <div className="scanLayers">
    <label><input type="checkbox" checked={value.blink} onChange={e=>change({...value,blink:e.target.checked})}/>{s('Blinking','Parpadeo')}</label>
    <label><input type="checkbox" checked={value.breathe} onChange={e=>change({...value,breathe:e.target.checked})}/>{s('Breathing','Respiración')}</label>
   </div>
   {(value.mouth==='talk'||value.mouth==='conversation')&&<small className="scanSpeech">{
    value.mouth==='conversation'?s('Silent exchange. Juniper speaks first and Slate replies.','Intercambio sin sonido. Juniper habla primero y Slate responde.'):
     s('Silent loop. Use Dialogue to animation in a scene for a voice recording.',
      'Ciclo sin sonido. Usa Animar diálogo en una escena para una grabación de voz.')
   }</small>}
   <ArmControls {...{value,s,change,clock}}/>
  </>}
 </fieldset>
}

// Rebuild only the selected body in the current project. Keep the prior
// immutable asset for undo and for every other placement of the actor.
export default function ScanMotion({file,update,itemId,mode,modeTo,loading,trail,path,recorded,clock}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const name=scanName(file),current=scanLoop(file)||null
 const legacy=current&&!scanHasHands(file)
 const [value,change]=useState(legacy?{...current,mouth:current.mouth??'natural'}:current??scanDefaults)
 const [busy,setBusy]=useState(false),[error,warn]=useState('')
 const pending=useRef()
 const dirty=legacy||JSON.stringify(current)!==JSON.stringify(scanSettings(value))
 useEffect(()=>()=>pending.current?.abort(),[])
 useEffect(()=>{
  if(dirty&&!legacy)return previewScan(file,itemId,value,recorded)
 },[dirty,legacy,file,itemId,value,recorded])
 async function apply(){
  if(pending.current)return
  const controller=pending.current=new AbortController(),scope=activeScope
  const check=()=>{
   controller.signal.throwIfAborted()
   if(scope!==activeScope)throw Error(s('The workspace changed. Try again.','El espacio ha cambiado. Inténtalo de nuevo.'))
  }
  setBusy(true);warn('')
  try{
   const {scanAsset}=await import('./scanLoader.js')
   check()
   const bytes=await scanAsset(name,value,s,controller.signal)
   check()
   const {key}=await api('assets/glb','POST',new Blob([bytes],{type:'model/gltf-binary'}))
   check()
   update(old=>replacePerformance(old,itemId,file.key,{key,size:bytes.byteLength},value))
   if(!itemId)modeTo(value?'Motion':'3D model')
  }catch(e){if(!controller.signal.aborted)warn(e.message)}
  finally{if(!controller.signal.aborted){setBusy(false);pending.current=null}}
 }
 return <div className="scanEditor">
  <div className="row"><strong>{s('Performance','Actuación')}</strong>
   {recorded?<small className="scanRecorded">{s('Recorded movement','Movimiento grabado')}</small>:current&&<small>{s('8 s loop','Ciclo de 8 s')}</small>}
  </div>
  {recorded&&<small>{current?
   s('The recording drives the body. Choose Clear movement below to use the body motion you select here.',
    'La grabación controla el cuerpo. Elige Quitar movimiento más abajo para usar el movimiento que elijas aquí.'):
   s('The scan follows the recorded route. Animate it to add steps and expressions.',
    'El escaneo sigue el recorrido grabado. Anímalo para añadir pasos y expresiones.')}</small>}
  {legacy&&value&&<small>{current.mouth?
   s('Apply to add independent arms, hands and fingers.','Aplica para añadir brazos, manos y dedos independientes.'):
   name==='Slate'?
   s('Apply to update the mouth and release both hands.','Aplica para actualizar la boca y liberar ambas manos.'):
   s('Apply to add mouth motion and independent fingers.','Aplica para añadir movimiento de la boca y dedos independientes.')}</small>}
  <ScanInputs {...{name,value,busy,s,recorded}} clock={clock??(mode==='Motion'?{
   time:()=>scanPlayer(file.key)?.time()??0,seek:t=>scanPlayer(file.key)?.seek(t),
  }:null)} trail={!trail&&path?'path':trail} change={m=>{change(m);warn('')}}/>
  {dirty&&current&&!legacy&&<button type="button" className="textButton" disabled={busy}
   onClick={()=>{change(current);warn('')}}>{s('Discard changes','Descartar cambios')}</button>}
  {dirty?<button className="primary full" disabled={loading||busy} onClick={apply}>
   {busy?<LoaderCircle className="spin"/>:<Play/>}
   {busy?s('Building…','Creando…'):!value?s('Restore original','Restaurar original'):current?
    s('Apply performance','Aplicar actuación'):s('Animate ','Animar a ')+name}
  </button>:current&&!itemId&&mode!=='Motion'&&<button className="primary full" onClick={()=>{
   update({stage:5,active:file.key});modeTo('Motion')
  }}><Play/>{s('Preview motion','Ver movimiento')}</button>}
  {dirty&&<small>{trail&&current?.body!==value?.body?
   s('Updates the portrait cameras and trail for this scene copy.','Ajusta las cámaras y el sendero de esta copia de la escena.'):
   path&&!trail?s('Keeps your existing path and cameras.','Conserva tu ruta y tus cámaras.'):
   itemId?s('Changes only this scene copy.','Solo cambia esta copia de la escena.'):
   s('Rebuilds this body from the original scan.','Reconstruye el cuerpo a partir del escaneo original.')}</small>}
  {current&&<a className="textButton" href={asset(file)} download={name+'-'+current.body+'.glb'}
   title={itemId?s('The character loop plays in place. Export the scene to include paths and recordings.',
    'El ciclo se reproduce en el sitio. Exporta la escena para incluir recorridos y grabaciones.'):undefined}>
   <Download/>{itemId?s('Download character loop (.glb)','Descargar ciclo (.glb)'):s('Download animated GLB','Descargar GLB animado')}</a>}
  {error&&<small className="warning" role="alert">{error}</small>}
 </div>
}
