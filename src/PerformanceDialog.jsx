import React,{useEffect,useRef,useState} from 'react'
import {Modal} from './Panels.jsx'
import {usePreferences} from './preferences.jsx'
import {prepareMotion} from './sceneMotion.js'
import {scanLoop} from './scanPerformance.js'
import {translator} from './locale.js'
import WebcamControls from './WebcamControls.jsx'
import DialogueControls from './DialogueControls.jsx'
import './performanceDialog.css'

export default function PerformanceDialog({initialMode,item,getModels,onGenerate,close,hint,linkedAudio}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en,t=translator(language)
 const dialog=initialMode==='dialogue'
 const canvas=useRef(),job=useRef(),preview=useRef()
 const [prepared,ready]=useState(null),[attempt,retry]=useState(0)
 const [error,fail]=useState(''),[progress,report]=useState(null)
 const [head,focus]=useState(false)
 const title=dialog?s('Dialogue to animation','Animar diálogo'):s('Live webcam','Cámara en directo')
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  ready(null);fail('')
  async function load(){
   const [rig,module]=await Promise.all([prepareMotion(item,signal),import('./performancePreview.js')])
   signal.throwIfAborted()
   const viewer=await module.performancePreview(canvas.current,rig,getModels,signal)
   if(signal.aborted)return viewer.dispose()
   preview.current=viewer
   const scan=dialog&&scanLoop(rig.body)?.mouth
   if(scan)viewer.show({accent:{}})
   const zoom=dialog&&rig.support.lipSync&&!!(scan||rig.body?.bodySettings||!rig.body)
   focus(zoom);viewer.focus(zoom)
   ready(rig)
  }
  load().catch(e=>{if(!signal.aborted)fail(e.message)})
  return ()=>{
   controller.abort()
   job.current?.abort();preview.current?.dispose();preview.current=null
  }
 },[attempt,item])
 async function save(capture,file){
  if(job.current)return
  const controller=job.current=new AbortController()
  const {signal}=controller
  fail('');report({status:'Binding character…'})
  try{
   await onGenerate({capture,file,prepared,signal,body:capture.body,fingers:!!capture.hands,
    face:!!capture.coverage.face,lipSync:!!capture.coverage.lips,tongue:capture.sync?.tongue,
    onProgress:value=>{if(!signal.aborted)report(value)}})
  }catch(e){if(!signal.aborted)fail(e.message)}
  finally{job.current=null;if(!signal.aborted)report(null)}
 }
 function dismiss(){job.current?.abort();close()}
 const common={prepared,save,preview,s,t}
 return <Modal open={dismiss} title={title}>
  <div className="videoMotion performanceDialog">
   <small>{item.name} · {s('Only this scene copy changes.','Solo cambia esta copia de la escena.')}</small>
   <div className="performanceBody">
    <div className="performanceView">
     <canvas aria-label={s('Live character preview','Vista en directo del personaje')} ref={canvas}/>
     <button disabled={!prepared} onClick={()=>{preview.current?.focus(!head);focus(!head)}}>
      {head?s('Full body','Cuerpo entero'):s('Face close-up','Primer plano')}</button>
    </div>
    {prepared?<fieldset disabled={!!progress}>
     {dialog?<DialogueControls {...common} linkedAudio={linkedAudio}/>:<WebcamControls {...common}/>}
    </fieldset>:!error&&<small role="status">{s('Preparing the rig…','Preparando el rig…')}</small>}
   </div>
   {hint&&<small>{hint}</small>}
   {progress&&<small role="status">{t(progress.status)}</small>}
   {error&&<small role="alert" className="warning">{t(error)}</small>}
   {!prepared&&error&&<button className="outline" onClick={()=>retry(attempt+1)}>{s('Try again','Reintentar')}</button>}
  </div>
 </Modal>
}

export function TakeReview({capture,preview,time,seek,audio,s}){
 const [playing,play]=useState(false),[error,fail]=useState('')
 const {duration,fps,frames,trim}=capture
 const start=trim?.start??0
 useEffect(()=>{
  const index=Math.min(frames.length-1,Math.round(time*fps))
  preview.current?.show({body:frames[index],face:capture.face?.[index],time:index/fps,accent:capture.accents?.[index],
   Left:capture.hands?.Left?.[index],Right:capture.hands?.Right?.[index]})
 },[time,capture])
 useEffect(()=>{
  if(!playing)return
  const player=audio?.current
  const origin=performance.now()-time*1000
  let frame,active=true,last=-1
  if(player){
   player.addEventListener('pause',pause)
   player.currentTime=start+time
   player.play().catch(()=>{if(active){fail(s('Cannot play this audio.','No se pudo reproducir el audio.'));play(false)}})
  }
  function pause(){if(active)play(false)}
  function tick(now){
   const position=player?player.currentTime-start:Math.max(0,(now-origin)/1000)
   if(position>=duration||player?.ended){seek(duration);play(false);return}
   const n=Math.floor(position*fps)
   if(n!==last){last=n;seek(Math.max(0,position))}
   frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
  return ()=>{active=false;cancelAnimationFrame(frame);player?.removeEventListener('pause',pause);player?.pause()}
 },[playing,duration,start])
 return <div className="performanceReview">
  <div className="row">
   <button className="outline" onClick={()=>{if(time>=duration)seek(0);play(!playing)}}>
    {playing?s('Pause','Pausa'):audio?s('Preview with audio','Ver con audio'):s('Play take','Reproducir toma')}</button>
   <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
  </div>
  <input aria-label={s('Review take','Revisar toma')} type="range" min="0" max={duration} step=".01" value={time}
   onChange={e=>{play(false);seek(+e.target.value)}}/>
  {error&&<small className="warning" role="alert">{error}</small>}
 </div>
}
