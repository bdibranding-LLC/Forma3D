import React,{useEffect,useMemo,useRef,useState} from 'react'
import {speechAudio} from './speechAudio.js'
import {cueLabels,dialogueDefaults} from './dialogueSettings.js'
import {dialogueCapture,dialogueFps} from './dialogueCapture.js'
import {TakeReview} from './PerformanceDialog.jsx'

const styles={hands:['Hands and nods','Manos y cabeza'],nod:['Nods only','Solo cabeza'],none:['No automatic gestures','Sin gestos automáticos']}
const moods={neutral:['Neutral','Neutra'],warm:['Warm','Cálida'],serious:['Serious','Seria'],surprised:['Surprised','Sorpresa']}
function cueSupported(type,rig){
 if(['open','round','closed'].includes(type))return rig.lipSync
 if(['smile','brow'].includes(type))return rig.face
 return rig.body
}
function CueEditor({settings,rig,time,seek,duration,patch,s}){
 const {cues}=settings
 const choices=Object.entries(cueLabels).filter(([key])=>cueSupported(key,rig))
 const [type,choose]=useState(choices[0]?.[0])
 const options=choices.map(([key,label])=><option key={key} value={key}>{s(...label)}</option>)
 function edit(i,change){patch({cues:cues.map((v,k)=>i===k?{...v,...change}:v)})}
 const add=()=>patch({cues:[...cues,{time:+time.toFixed(3),duration:type==='nod'||type==='Left'||type==='Right'?.68:.24,type,strength:100}]})
 return <div className="dialogueCues">
  <strong>{s('Performance cues','Indicaciones')} · {cues.length}</strong>
  <div className="row">
   <select aria-label={s('New cue','Nueva indicación')} value={type} onChange={e=>choose(e.target.value)}>{options}</select>
   <button className="outline" disabled={!type||cues.length===48} onClick={add}>
    {s('Add at ','Añadir en ')}{time.toFixed(2)} s</button>
  </div>
  {cues.map((cue,i)=><details key={i}>
   <summary>{cue.time.toFixed(2)} s · {s(...cueLabels[cue.type])}
    {cue.time>duration&&s(' · Outside trim',' · Fuera del intervalo')}</summary>
   <div className="row">
    <select aria-label={s('Cue type','Tipo de indicación')} value={cue.type} onChange={e=>edit(i,{type:e.target.value})}>{options}</select>
    <button className="textButton" onClick={()=>seek(Math.min(duration,cue.time))}>{s('Go to cue','Ver aquí')}</button>
    <button className="textButton" onClick={()=>patch({cues:cues.filter((_,k)=>k!==i)})}>{s('Remove','Quitar')}</button>
   </div>
   {[[s('Cue time','Instante'),'time',0,duration,.01,' s'],[s('Duration','Duración'),'duration',.05,2,.01,' s'],
    [s('Strength','Intensidad'),'strength',0,100,1,'%']].map(([name,key,min,max,step,unit])=>
     <label key={key}>{name} · {cue[key]}{unit}
      <input aria-label={name} type="range" min={min} max={max} step={step} value={cue[key]} onChange={e=>{
       edit(i,{[key]:+e.target.value})
       if(key==='time')seek(+e.target.value)
      }}/>
     </label>)}
  </details>)}
 </div>
}

export default function DialogueControls({prepared,preview,save,s,linkedAudio}){
 const {item,support:rig}=prepared
 const audio=useRef(),job=useRef(),picker=useRef()
 const [settings,change]=useState(item.motion?.dialogue??dialogueDefaults)
 const [file,choose]=useState(linkedAudio),[length,measure]=useState(0),[trim,cut]=useState(null)
 const [error,fail]=useState(''),[levels,setLevels]=useState(null),[busy,wait]=useState(false)
 const [time,seek]=useState(0)
 const supported=rig.body||rig.face||rig.lipSync
 function patch(fields){change(current=>({...current,...fields}))}
 function invalidate(){setLevels(null);seek(0);fail('');preview.current?.show()}
 useEffect(()=>{
  if(!file||!supported)return
  const player=audio.current,url=URL.createObjectURL(file)
  const invalid=()=>fail(s('Choose a playable local voice recording up to five minutes long.',
   'Elige una grabación local de voz de hasta cinco minutos.'))
  const timer=setTimeout(invalid,15000)
  player.onerror=invalid
  player.onloadedmetadata=()=>{
   clearTimeout(timer)
   const d=player.duration
   if(!Number.isFinite(d)||d<.5||d>300)return invalid()
   measure(d)
   const previous=item.motion?.dialogue&&item.motion.trim
   cut(previous&&previous.end<=d+.001?{...previous}:{start:0,end:Math.min(30,d)})
   fail('')
  }
  player.src=url
  return ()=>{
   clearTimeout(timer)
   job.current?.abort()
   player.onloadedmetadata=player.onerror=null
   player.pause();player.removeAttribute('src');player.load()
   URL.revokeObjectURL(url)
  }
 },[file])
 const start=Number(trim?.start),end=Number(trim?.end),duration=end-start
 const valid=trim&&trim.start!==''&&trim.end!==''&&start>=0&&end<=length+.001&&duration>=.49999&&duration<=30.00001
 const capture=useMemo(()=>levels?dialogueCapture(levels,{start,end},settings,rig):null,[levels,start,end,settings,rig])
 async function analyze(){
  if(!valid||busy)return
  const controller=job.current=new AbortController(),{signal}=controller
  wait(true);fail('')
  try{
   const result=await speechAudio(file,{start,end,signal,duration:length,fps:dialogueFps})
   signal.throwIfAborted()
   if(!result?.some(sample=>sample.energy>0)||result.length!==Math.ceil(duration*dialogueFps-1e-6))
    throw Error(s('No usable speech detected. Check the trim or use a WAV recording.',
     'No se detectó voz utilizable. Revisa el intervalo o usa una grabación WAV.'))
   setLevels(result)
  }catch(e){if(!signal.aborted)fail(e.message)}
  finally{if(!signal.aborted)wait(false)}
 }
 function slider(label,key,max,min=0){
  return <label className="bodySlider"><span className="row">{label}<output>{settings[key]}{key==='offset'?' ms':'%'}</output></span>
   <input type="range" aria-label={label} min={min} max={max} step={key==='offset'?5:1} value={settings[key]}
    onChange={e=>patch({[key]:+e.target.value})}/></label>
 }
 function menu(title,key,options){
  return <label className="field">{title}
   <select value={settings[key]} aria-label={title} onChange={e=>patch({[key]:e.target.value})}>
    {Object.entries(options).map(([value,label])=><option value={value} key={value}>{s(...label)}</option>)}
   </select></label>
 }
 if(!supported)return <small role="alert">{s('Choose a body rig or a model with facial controls.',
  'Elige un cuerpo con rig o un modelo con controles faciales.')}</small>
 return <>
  <small>{s('Choose a local voice recording. Speech timing and tone estimate movement. Only settings and animation are saved.',
   'Elige una grabación local de voz. El ritmo y tono estiman el movimiento. Solo se guardan ajustes y animación.')}</small>
  {!rig.lipSync&&<small className="warning">{s('This rig has no lip controls. Only compatible gestures and expressions will animate.',
   'Este rig no tiene controles labiales. Solo se animarán gestos y expresiones compatibles.')}</small>}
  <input ref={picker} type="file" hidden accept="audio/*,.wav,.m4a,.mp3,.ogg,.flac,.mp4,.webm" onChange={e=>{
   const f=e.target.files[0]
   e.target.value=''
   if(!f)return
   invalidate();measure(0);cut(null)
   if(f.size>128*1024**2){choose(null);fail(s('Choose an audio file under 128 MB.','Elige audio de menos de 128 MB.'))}
   else choose(f)
  }}/>
  <audio ref={audio} preload="metadata"/>
  <button className="outline" disabled={busy} onClick={()=>picker.current.click()}>
   {file?s('Change dialogue','Cambiar diálogo'):s('Choose dialogue audio','Elegir audio de diálogo')}</button>
  {file&&<small>{file.name}</small>}
  {trim&&<>
   <div className="dialogueTrim">{[['start',s('Start (s)','Inicio (s)')],['end',s('End (s)','Fin (s)')]].map(([key,name])=>
    <label key={key} className="field">{name}
     <input aria-label={name} type="number" min="0" max={length} step=".01" disabled={busy} value={trim[key]}
      onChange={e=>{invalidate();cut({...trim,[key]:e.target.value})}}/>
    </label>)}</div>
   {!levels&&<><small>{s('Choose 0.5 to 30 seconds · 24 fps','Elige de 0,5 a 30 segundos · 24 fps')}</small>
    <button className="primary" disabled={!valid||busy} onClick={analyze}>
     {busy?s('Analyzing speech…','Analizando voz…'):s('Analyze speech','Analizar voz')}</button></>}
  </>}
  {error&&<small className="warning" role="alert">{error}</small>}
  {capture&&<>
   <svg className="speechStrip" role="img" aria-label={s('Speech intensity','Intensidad de voz')} viewBox="0 0 300 38" preserveAspectRatio="none">
    <path d={'M0 38 '+levels.map(({energy},i)=>'L'+(i*300/levels.length)+' '+(37-34*energy)).join(' ')+' L300 38Z'}/>
    <line x1={300*time/duration} x2={300*time/duration} y1="0" y2="38"/>
   </svg>
   <TakeReview {...{capture,preview,time,seek,audio,s}}/>
   {rig.lipSync&&<>
    {slider(s('Lip movement','Movimiento labial'),'mouth',180)}
    {slider(s('Lip delay','Retardo labial'),'offset',250,-250)}
   </>}
   {rig.face&&<>
    {menu(s('Expression','Expresión'),'mood',moods)}
    {slider(s('Expression strength','Intensidad facial'),'expression',100)}
   </>}
   {rig.body&&<>
    {menu(s('Gestures','Gestos'),'style',styles)}
    {settings.style!=='none'&&slider(s('Gesture strength','Intensidad de gestos'),'gesture',100)}
   </>}
   <CueEditor {...{settings,rig,time,seek,duration,patch,s}}/>
   <small>{s('Reconnect the same source after reopening the scene to hear it or revise these controls.',
    'Vuelve a conectar la misma fuente al abrir la escena para escuchar o ajustar estos controles.')}</small>
   <button className="primary" disabled={!capture.face&&!capture.body}
    onClick={()=>{audio.current.pause();save(capture,file)}}>{s('Save dialogue take','Guardar toma de diálogo')}</button>
  </>}
 </>
}
