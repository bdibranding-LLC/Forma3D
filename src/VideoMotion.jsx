import React,{useEffect,useRef,useState} from 'react'
import {FileVideo,LoaderCircle,LockKeyhole,Pause,PersonStanding,Play,Volume2,VolumeX} from 'lucide-react'
import {captureFps,facialFps} from './videoCapture.js'
import {Modal} from './Panels.jsx'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import './videoMotion.css'

const minSeconds=.5,maxSeconds=30
const unreadable='Could not read this video. Try an MP4 or WebM that plays in your browser.'
const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v))
const edges=[[7,0],[0,8],[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],
 [23,24],[23,25],[25,27],[27,31],[24,26],[26,28],[28,32]]
const channels=[['body','Body movement'],['face','Facial expressions'],['fingers','Finger tracking'],
 ['lipSync','Lip sync'],['tongue','Tongue motion'],['useAudio','Audio assist']]
// A few contours keep the eyes, brows and mouth readable at preview size.
const faceLines=[
 [70,63,105,66,107],[300,293,334,296,336],
 [33,160,159,158,133,153,145,144,33],[263,387,386,385,362,380,374,373,263],
 [61,40,37,0,267,270,291,321,314,17,84,91,61],[78,81,13,311,308,402,14,178,78]
]
const handLines=[[0,1,2,3,4],[0,5,9,13,17,0],[5,6,7,8],[9,10,11,12],[13,14,15,16],[17,18,19,20]]

// The SVG and the video share the same letterboxing, including for phone footage.
function TrackingOverlay({landmarks=[],facePoints,handPoints=[],aspect}){
 const w=1000*Math.min(1,aspect),h=1000*Math.min(1,1/aspect)
 const points=landmarks.map(p=>p&&(p.visibility??1)>=.4?{x:p.x*w,y:p.y*h}:null)
 function contours(lines,detected){
  return lines.map((line,i)=>line.every(n=>detected?.[n])&&<polyline key={i}
   points={line.map(n=>detected[n].x*w+','+detected[n].y*h).join(' ')}/>)
 }
 const bodyEdges=facePoints?.length?edges.slice(2):edges
 return <svg aria-hidden="true" viewBox={'0 0 '+w+' '+h}>
  {bodyEdges.map(([a,b])=>points[a]&&points[b]&&<line key={a+'-'+b} x1={points[a].x} y1={points[a].y}
   x2={points[b].x} y2={points[b].y}/>)}
  {points.map((p,i)=>p&&bodyEdges.some(pair=>pair.includes(i))&&<circle key={i} cx={p.x} cy={p.y} r={9}/>)}
  {facePoints?.length>0&&<g stroke="#ffcf80">{contours(faceLines,facePoints)}</g>}
  {handPoints.map((hand,i)=><g key={i} stroke="#cdb4ff">{contours(handLines,hand)}</g>)}
 </svg>
}

export default function VideoMotion({item,close,onGenerate,hint}){
 const t=translator(usePreferences().language)
 const picker=useRef(),video=useRef(),job=useRef()
 const [file,select]=useState(null),[clip,setClip]=useState(null),[trim,setTrim]=useState({})
 const [playing,play]=useState(false),[time,seek]=useState(0)
 const [progress,report]=useState(null),[error,fail]=useState('')
 const [muted,setMuted]=useState(true)
 const [tracking,setTracking]=useState({body:true,face:true,fingers:true,lipSync:true,tongue:true,useAudio:true})
 const {body,face,fingers,lipSync,tongue,useAudio}=tracking
 const selected=body||face||fingers||lipSync
 const fps=face||lipSync?facialFps:captureFps
 const original=item.motion?.original??item.project
 const imported=original?.source==='import'&&!original.files?.some(f=>f.kind==='Body'&&f.generatedBy==='local')
 const start=Number(trim.start),end=Number(trim.end),length=end-start
 const validTrim=clip&&trim.start!==''&&trim.end!==''&&start>=0&&end<=clip.duration&&
  length>=minSeconds-1e-8&&length<=maxSeconds+1e-8

 useEffect(()=>()=>job.current?.abort(),[])
 useEffect(()=>{
  if(!file)return
  const el=video.current,url=URL.createObjectURL(file)
  let settled=false
  function reject(message){
   settled=true
   play(false)
   fail(message)
   select(null)
   setClip(null)
  }
  function check(){
   if(settled||el.readyState<1)return
   if(!el.videoWidth)return reject(unreadable)
   // WebM from MediaRecorder sometimes omits duration until the first seek.
   if(el.duration===Infinity){
    if(!el.seeking)el.currentTime=1e10
    return
   }
   if(!Number.isFinite(el.duration))return
   if(el.duration<minSeconds)return reject('Choose a video at least half a second long.')
   settled=true
   el.currentTime=0
   const duration=Math.floor(el.duration*100+1e-8)/100
   setClip({duration,aspect:el.videoWidth/el.videoHeight})
   setTrim({start:0,end:Math.min(duration,maxSeconds)})
  }
  const invalid=()=>reject(unreadable)
  const timeout=setTimeout(()=>{if(!settled)invalid()},20000)
  el.addEventListener('error',invalid)
  el.addEventListener('loadedmetadata',check)
  el.addEventListener('durationchange',check)
  el.src=url
  return ()=>{
   clearTimeout(timeout)
   el.removeEventListener('error',invalid)
   el.removeEventListener('loadedmetadata',check)
   el.removeEventListener('durationchange',check)
   el.pause()
   el.removeAttribute('src')
   el.load()
   URL.revokeObjectURL(url)
  }
 },[file])

 useEffect(()=>{
  if(!playing)return
  const el=video.current
  let frame
  function tick(){
   seek(el.currentTime)
   if(el.currentTime>=end)el.pause()
   else frame=requestAnimationFrame(tick)
  }
  tick()
  return ()=>cancelAnimationFrame(frame)
 },[playing,end])

 function choose(e){
  const next=e.target.files[0]
  if(!next)return
  e.target.value=''
  play(false)
  setClip(null)
  fail('')
  seek(0)
  select(next)
 }
 function change(key,value){
  const el=video.current
  el.pause()
  setTrim({...trim,[key]:value})
  fail('')
  if(value==='')return
  el.currentTime=clamp(Number(value),0,clip.duration)
  seek(el.currentTime)
 }
 async function preview(){
  const el=video.current
  if(playing)return el.pause()
  el.currentTime=start
  try{await el.play()}
  catch(e){if(e.name!=='AbortError')fail(unreadable)}
 }
 async function generate(){
  if(!validTrim||!selected||job.current)return
  const el=video.current
  el.pause()
  const controller=new AbortController()
  job.current=controller
  const {signal}=controller
  fail('')
  report({progress:0})
  try{
   await onGenerate({video:el,file,start,end,...tracking,signal,onProgress:data=>{
    if(signal.aborted)return
    if(Number.isFinite(data.time))seek(data.time)
    report(data)
   }})
  }catch(e){
   if(!signal.aborted)fail(e.message||'Could not generate animation.')
  }finally{
   job.current=null
   report(null)
   seek(el.currentTime)
  }
 }
 function dismiss(){
  job.current?.abort()
  close()
 }
 function cancel(){
  if(!job.current)return dismiss()
  report({progress:progress.progress,status:'Cancelling…',cancelling:true})
  job.current.abort()
 }
 const percent=Math.round(clamp(progress?.progress||0,0,1)*100)
 return <Modal title="Video to animation" open={dismiss}>
  <div className="videoMotion">
   <p>{t('Animate {name} in place. Only this scene copy changes.',{name:item.name})}</p>
   <input type="file" ref={picker} hidden accept="video/*" onChange={choose} disabled={!!progress}/>
   {!file?<button className="motionPick" onClick={()=>picker.current.click()} aria-label={t('Choose video')}
    aria-describedby="motionTip motionLimit">
    <FileVideo/><strong>{t('Choose video')}</strong>
    <small id="motionLimit">{t('Up to 30 seconds · {fps} fps',{fps})}</small>
   </button>:<>
    <div className="row motionFile">
     <strong title={file.name}>{file.name}</strong>
     {!progress&&<button className="textButton" onClick={()=>picker.current.click()}>{t('Change video')}</button>}
    </div>
    <div className="motionFilm">
     <video ref={video} muted={muted} playsInline preload="auto" disablePictureInPicture aria-label={t('Video preview')}
      onPlay={()=>play(true)} onPause={()=>play(false)}/>
     {progress&&clip&&<TrackingOverlay aspect={clip.aspect} landmarks={body?progress.landmarks:undefined}
      facePoints={face||lipSync?progress.facePoints:undefined} handPoints={fingers?progress.handPoints:undefined}/>}
     {clip?<span>{time.toFixed(2)} / {clip.duration.toFixed(2)} s</span>:
      <LoaderCircle className="spin" aria-label={t('Reading video…')}/>}
    </div>
    {clip&&!progress&&<>
     <div className="row motionPreview">
      <button className="textButton" disabled={!validTrim} onClick={preview}>
       {playing?<Pause/>:<Play/>}{t(playing?'Pause preview':'Preview clip')}
      </button>
      <button className="icon" aria-label={t(muted?'Unmute preview':'Mute preview')} onClick={()=>setMuted(!muted)}>
       {muted?<VolumeX/>:<Volume2/>}
      </button>
      <small>{validTrim?t('{duration} s selected · {fps} fps',{duration:length.toFixed(2),fps}):t('Up to 30 seconds · {fps} fps',{fps})}</small>
     </div>
     {['start','end'].map(key=>{
      const label=t(key==='start'?'Start (s)':'End (s)')
      return <div key={key} className="motionTrim">
       <label htmlFor={'clip-'+key}>{label}</label>
       <input type="range" aria-label={t(key==='start'?'Adjust clip start':'Adjust clip end')} step=".01" min="0" max={clip.duration}
        value={trim[key]||0} onChange={e=>change(key,e.target.value)}/>
       <input type="number" id={'clip-'+key} step=".01" min="0" max={clip.duration} value={trim[key]} aria-invalid={!validTrim}
        onChange={e=>change(key,e.target.value)}/>
      </div>
     })}
     {!validTrim&&<small role="alert" className="warning">{t('Choose a range of 0.5 to 30 seconds within the video.')}</small>}
    </>}
   </>}
   {!progress&&<div className="motionOptions" role="group" aria-label={t('What to track')} aria-describedby="motionTip">
    <div className="motionChannels">
     {channels.map(([key,label])=>{
      const disabled=!lipSync&&(key==='tongue'||key==='useAudio')
      return <label key={key}>
      <input type="checkbox" disabled={disabled} checked={tracking[key]&&!disabled} onChange={e=>{
       setTracking({...tracking,[key]:e.target.checked})
       fail('')
      }}/>{t(label)}
     </label>})}
    </div>
    {!selected?<small id="motionTip" className="warning" role="alert">{t('Choose at least one type of movement.')}</small>:
     <small id="motionTip">{t(!body?'Use a clear, well-lit close-up of the face or hands. The body stays in its resting pose.':
      face||fingers||lipSync?'Show one well-lit person head to toe, with face and hands clear. Turn off Body movement for close-ups.':
       'Show one well-lit person from head to toe throughout the clip.')}</small>}
    {lipSync&&<small className="syncHint">
     {t(useAudio?'Lip sync follows the mouth and uses audio when available.':'Lip sync follows visible mouth movements.')}
     {tongue&&' '+t('Hidden tongue movement is estimated.')}
    </small>}
    {imported&&(face||lipSync||fingers)&&<small>{t('Imported GLBs need named facial blendshapes and finger bones.')}</small>}
   </div>}
   {progress&&<div className="motionCapture">
    <div className="row"><strong role="status">{t(progress.status||'Preparing video…')}</strong><span>{percent}%</span></div>
    <progress value={percent} max="100" aria-label={t('Animation progress')}/>
   </div>}
   <small className="motionPrivacy"><LockKeyhole/>{t('Your video stays in this browser.')}</small>
   {!progress&&hint&&<small className="warning">{hint}</small>}
   {error&&<p role="alert" className="warning">{t(error)}</p>}
   <div className="motionActions">
    <button className="outline" disabled={progress?.cancelling} onClick={cancel}>{t('Cancel')}</button>
    {!progress&&<button className="primary" disabled={!selected||!validTrim} onClick={generate}><PersonStanding/>{t('Generate animation')}</button>}
   </div>
  </div>
 </Modal>
}
