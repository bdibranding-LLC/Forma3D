import React,{useEffect,useRef,useState} from 'react'
import {api} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {trackerSupport,availableModels} from './trackingChannels.js'
import {folderModels} from './trackingWorker.js'
import bundledModels from './trackingAssets.js'
import {supportedTracking} from './sceneMotion.js'
import {followCamera,liveDetails,webcamTake} from './webcamCapture.js'
import {TakeReview} from './PerformanceDialog.jsx'

export default function WebcamControls({prepared,preview,s,t,save}){
 const {trackingPath}=usePreferences()
 const [models,setModels]=useState(trackingPath?null:bundledModels)
 const [selected,select]=useState({body:true,face:true,fingers:true})
 const [state,change]=useState('idle'),[take,review]=useState(null)
 const [elapsed,show]=useState(0),[time,seek]=useState(0)
 const [error,fail]=useState(''),[seen,detect]=useState({})
 const camera=useRef(),session=useRef(),recording=useRef(),fallback=useRef()
 const support=trackerSupport(prepared.support,models)
 const enabled=supportedTracking({...selected,lipSync:selected.face,tongue:selected.face,useAudio:false},support)
 const choices=[['body',s('Body','Cuerpo'),support.body],['face',s('Face','Rostro'),support.face||support.lipSync],
  ['fingers',s('Hands','Manos'),support.fingers]]
 const running=state!=='idle'
 function release(){
  clearInterval(recording.current?.timer)
  recording.current=null
  session.current?.abort()
  session.current=null
 }
 useEffect(()=>{
  let live=true
  if(trackingPath)api('settings/tracking','POST',{path:trackingPath})
   .then(r=>{if(live)setModels(availableModels(r,folderModels))},()=>{if(live)setModels({})})
  function hidden(){
   if(document.hidden&&session.current){
    stop()
    fail(s('Camera stopped while this tab was hidden.','Se detuvo la cámara al ocultar la pestaña.'))
   }
  }
  document.addEventListener('visibilitychange',hidden)
  return ()=>{live=false;release();document.removeEventListener('visibilitychange',hidden)}
 },[trackingPath])
 function stop(){release();change('idle');detect({})}
 async function start(){
  if(session.current)return
  const {signal}=session.current=new AbortController()
  fail('');change('starting');review(null);fallback.current=null
  try{
   await followCamera({video:camera.current,options:enabled,models,signal,onStart:()=>change('live'),
    receive(sample,stamp){
     const current=recording.current
     if(current&&stamp>=current.start&&stamp-current.start<30000)
      current.samples.push({...sample,time:(stamp-current.start)/1000})
     const pose=liveDetails(sample,enabled)
     preview.current.show(pose)
     detect({body:!!pose.body,face:!!pose.face,fingers:!!(pose.Left||pose.Right)})
    }})
  }catch(e){
   if(signal.aborted)return
   stop()
   fail(e.name==='NotAllowedError'?s('Camera access was blocked. Allow video in browser settings and try again.',
    'Se bloqueó la cámara. Permite el vídeo en el navegador y vuelve a intentarlo.'):
    e.name==='NotFoundError'?s('Connect a webcam and try again.','Conecta una cámara e inténtalo otra vez.'):t(e.message))
  }
 }
 function record(){
  const start=performance.now()
  show(0);change('recording')
  const timer=setInterval(()=>{
   const seconds=(performance.now()-start)/1000
   if(seconds>=30)finish()
   else show(seconds)
  },100)
  recording.current={start,samples:[],timer}
 }
 function build({samples,duration,options}){
  try{
   review(webcamTake(samples,duration,options));seek(0);fail('');fallback.current=null
  }catch(e){
   if(e.tracking&&(options.face||options.lipSync||options.fingers))
    fallback.current={duration,samples,options:{...options,body:false}}
   else fallback.current=null
   fail(e.tracking?s('Body tracking was lost. Keep hips and shoulders visible, or turn Body off.',
    'Se perdió el cuerpo. Mantén visibles las caderas y los hombros o desactiva Cuerpo.'):t(e.message))
  }
 }
 function finish(){
  if(!recording.current)return
  const {samples,start}=recording.current
  stop()
  build({samples,duration:Math.min(30,(performance.now()-start)/1000),options:enabled})
 }
 return <>
  <small>{s('Video only. Tracking runs locally. Your camera stops when recording ends. Only the animation is saved.',
   'Solo vídeo. Seguimiento local. La cámara se apaga al terminar. Solo se guarda la animación.')}</small>
  <video ref={camera} muted playsInline disablePictureInPicture hidden={!running} aria-label={s('Camera preview','Vista de cámara')}/>
  {!take&&<>
   <div className="motionChannels">{choices.map(([k,label,available])=>
    <label key={k} data-seen={!!seen[k]}><input type="checkbox" disabled={!available||running} checked={!!(available&&selected[k])}
     onChange={()=>select({...selected,[k]:!selected[k]})}/>{label}</label>)}</div>
   {models&&!choices.some(([, ,ok])=>ok)&&<small role="alert">{s('Check the rig and the tracking models in Settings.',
    'Comprueba el rig y los modelos de seguimiento en Ajustes.')}</small>}
   {running?<div className="row motionPreview">
    {state==='starting'?<small role="status">{s('Starting camera…','Iniciando cámara…')}</small>:
     state==='recording'?<output>{elapsed.toFixed(1)} / 30 s</output>:
     <button className="primary" onClick={record} disabled={!Object.values(seen).some(Boolean)}>{s('Record movement','Grabar movimiento')}</button>}
    {state==='recording'?<button className="primary" onClick={finish}>{s('Stop recording','Detener grabación')}</button>:
     <button className="outline" onClick={stop}>{s('Stop camera','Apagar cámara')}</button>}
   </div>:<button className="primary" disabled={!models||!choices.some(([key,,ok])=>ok&&selected[key])}
    onClick={start}>{s('Start camera','Encender cámara')}</button>}
   {running&&<small>{s('Green means detected. Keep shoulders and hips in frame for body tracking.',
    'El verde indica detección. Mantén los hombros y las caderas visibles para seguir el cuerpo.')}</small>}
  </>}
  {error&&<small className="warning" role="alert">{error}</small>}
  {fallback.current&&<button className="outline" onClick={()=>build(fallback.current)}>{s('Keep face and hand data only','Conservar solo rostro y manos')}</button>}
  {take&&<>
   <TakeReview {...{s,preview,time,seek}} capture={take}/>
   <small>{Object.entries({...take.body&&{body:take.tracked},...take.coverage}).map(([k,n])=>
    ({body:s('Body','Cuerpo'),face:s('Face','Rostro'),lips:s('Lips','Labios'),Left:s('Left hand','Mano izq.'),Right:s('Right hand','Mano der.')})[k]+
     ' '+Math.round(n/take.frames.length*100)+'%').join(' · ')}</small>
   <div className="row motionPreview">
    <button className="outline" onClick={()=>{review(null);preview.current.show()}}>{s('Retake','Repetir')}</button>
    <button className="primary" onClick={()=>save(take)}>{s('Save webcam take','Guardar toma')}</button>
   </div>
  </>}
 </>
}
