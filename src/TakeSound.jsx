import {say} from './locale.js'
import React,{useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Volume2} from 'lucide-react'
import {checkAudioSource,sceneAudio} from './takeAudio.js'
import {takeStart} from './takeTiming.js'
import TransformInput from './TransformInput.jsx'

export function useSceneAudio({instances,playing,play,setCursor,timeline,t,notify}){
 const [sources]=useState(sceneAudio),[links,refreshLinks]=useState(0)
 const [sound,setSound]=useState(false)
 const [soloId,isolate]=useState(null)
 const linked=i=>i.enabled&&i.motion?.sync?.audio&&sources.has(i.project.files[0].key)
 const hasAudio=instances.some(linked)
 const solo=soloId&&instances.find(i=>i.id===soloId&&linked(i))
 useEffect(()=>()=>sources.dispose(),[sources])
 useLayoutEffect(()=>{
  sources.update(instances,sound&&playing,solo?.id)
  if(soloId&&!solo)isolate(null)
  if(sound&&!hasAudio)setSound(false)
 },[instances,playing,sound,sources,links,hasAudio,soloId,solo])
 function register(item,file,trim){
  sources.connect(item.project.files[0].key,file,trim,()=>{
   setSound(false)
   notify(t('Could not play the source audio.'))
  })
 }
 return {
  has:sources.has,file:sources.file,register,sound,solo,movieCues:sources.movieCues,toggleSound:hasAudio?()=>setSound(!sound):null,
  soloVoice(id){
   isolate(id)
   setSound(true)
  },
  restoreMix(){isolate(null)},
  connect(item,file,trim){
   play(false)
   setCursor(takeStart(item.motion))
   register(item,file,trim)
   refreshLinks(n=>n+1)
  },
  audition(item){
   setCursor(takeStart(item.motion))
   if(solo)isolate(item.id)
   setSound(true)
   play(true)
  },
  syncClock(time,running){
   const reference=sound?sources.sync(time,running):undefined
   timeline.current?.(reference??time)
   return reference
  }
 }
}

export default function TakeSound({item,audio,t}){
 const picker=useRef(),request=useRef()
 const [error,warn]=useState(''),[busy,check]=useState(false),[legacyStart,adjust]=useState(0)
 const key=item.project.files[0].key,take=item.motion
 const trim=take.trim??{start:legacyStart,end:legacyStart+take.duration}
 const linked=audio.has(key)
 const soloed=audio.solo?.id===item.id
 useEffect(()=>()=>request.current?.abort(),[])
 async function connect(file){
  if(!file||busy)return
  const controller=new AbortController()
  request.current=controller
  warn('')
  check(true)
  try{
   await checkAudioSource(file,trim.end,controller.signal)
   if(!controller.signal.aborted)audio.connect(item,file,trim)
  }catch(e){if(!controller.signal.aborted)warn(say(e.message))}
  finally{if(!controller.signal.aborted)check(false)}
 }
 return <div className="takeSound">
  {!take.trim&&!linked&&<label className="row">{t('Source start (s)')}
   <TransformInput value={legacyStart} min={0} step={.01} disabled={busy} change={adjust}/>
  </label>}
  <small>{t('Source clip')} · {trim.start.toFixed(2)} – {trim.end.toFixed(2)} s</small>
  <input type="file" hidden ref={picker} accept="video/*,audio/*" onChange={e=>{
   connect(e.target.files[0]);e.target.value=''
  }}/>
  <div className="row">
   <button className="textButton" disabled={busy} onClick={()=>picker.current.click()}>
    {t(busy?'Checking clip…':linked?'Change audio':'Reconnect audio')}
   </button>
   {linked&&<button className="textButton" disabled={!item.enabled||busy} onClick={()=>audio.audition(item)}>
    <Volume2/>{t('Play with audio')}
   </button>}
   {linked&&<button className="outline soloVoice" aria-pressed={soloed} disabled={!item.enabled||busy}
    onClick={soloed?audio.restoreMix:()=>audio.soloVoice(item.id)}>{t(soloed?'Restore mix':'Solo')}</button>}
  </div>
  {!linked&&<small>{t('Choose the original clip. Audio stays in this browser until you leave the scene.')}</small>}
  {error&&<small role="alert" className="warning">{t(error)}</small>}
 </div>
}
