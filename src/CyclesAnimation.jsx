import React,{useEffect,useRef,useState} from 'react'
import {Clapperboard,Download,LoaderCircle} from 'lucide-react'
import {api,download} from './storage.js'
import {activeScope,renderKey} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import {defaultMovie,movieCamera,movieFrames,movieSettings,movieEdges,qualitySamples} from './cyclesMovie.js'
import {directorFPS} from './director.js'
import {exportStem} from './exportName.js'
import {usePreferences} from './preferences.jsx'

async function getFrame(id,frame,signal){
 const response=await fetch('/api/cycles-movie/'+id+'/'+frame+'.png',{signal,redirect:'error',mode:'same-origin',
  headers:{...editorHeaders(),'X-Forma-Scope':activeScope}})
 if(!response.ok)throw Error('Could not open frame '+frame+'. Check the exports folder.')
 return response.blob()
}

export default function CyclesAnimation({s,project,connected,busy,blocked,save,progress}){
 const prefs=usePreferences()
 const key='cycles-'+renderKey(project.id)
 const [options,set]=useState(defaultMovie)
 const [prompt,describe]=useState('Live-action film, natural lighting, detailed textures, preserve identity and camera movement.')
 const [finishing,setFinishing]=useState(false)
 const [job,update]=useState(()=>{
  const id=sessionStorage.getItem(key)
  return id?{id,status:'queued'}:null
 })
 const [error,warn]=useState(''),[preview,show]=useState(''),[encoding,report]=useState(null)
 const abort=useRef(null)
 const camera=movieCamera(project),frames=movieFrames(project),fps=directorFPS(project)
 const pending=job?.status==='queued'||job?.status==='running'
 const locked=busy||pending||encoding!==null
 let render
 try{render=movieSettings(options,camera,frames)}catch{/* Inline guidance below. */}
 function change(values){warn('');set(prev=>({...prev,...values}))}
 useEffect(()=>()=>abort.current?.abort(),[])
 useEffect(()=>{
  if(!pending)return
  let active=true
  const timer=setTimeout(async()=>{
   try{
    const next=await api('build/'+job.id)
    if(active){update(next);warn('')}
   }catch(e){
    if(!active)return
    if(e.status===404){sessionStorage.removeItem(key);update(null)}
    else update({...job})
    warn(e.message)
   }
  },job.frames?1100:150)
  return ()=>{active=false;clearTimeout(timer)}
 },[job,pending,key])
 const last=job?.completed?job.render.first+job.completed-1:null
 useEffect(()=>{
  show('')
  if(last==null)return
  const request=new AbortController()
  let url
  getFrame(job.id,last,request.signal).then(blob=>{
   if(!request.signal.aborted){url=URL.createObjectURL(blob);show(url)}
  }).catch(()=>{})
  return ()=>{request.abort();if(url)URL.revokeObjectURL(url)}
 },[job?.id,last])
 async function start(){
  warn('')
  const next=await save(options)
  if(!next?.id)return
  sessionStorage.setItem(key,next.id)
  update(next)
 }
 async function cancel(){
  try{update(await api('build/'+job.id+'/cancel','POST',{}))}
  catch(e){warn(e.message)}
 }
 async function webm(mode='original'){
  const request=abort.current=new AbortController(),{signal}=request
  warn('');report(0)
  let encoder,ai,canvas
  try{
   const {width,height}=job.render
   const wan=mode==='wan'
   if(mode==='ai'){
    ai=await (await import('./filmAI.js')).createFilmAI(width,height,signal)
    canvas=document.createElement('canvas')
    canvas.width=width;canvas.height=height
   }
   const {movieEncoder}=await import('./movieWebm.js')
   if(wan){
    encoder=(await import('./movieRender.js')).sequence()
    await (await import('./wanGuide.js')).packageGuide(encoder,{...job.render,frames:job.frames,prompt,strength:.3,seed:107})
   }else{
    encoder=await movieEncoder({...job.render,width:ai?width*2:width,height:ai?height*2:height,
     frames:job.frames,cues:[],start:0,signal})
   }
   for(let i=0;i<job.frames;i++){
    const image=await getFrame(job.id,job.render.first+i,signal)
    if(wan)await encoder.push(image,i)
    else{
     const frame=await createImageBitmap(image)
     try{
      if(ai)canvas.getContext('2d',{alpha:false}).drawImage(frame,0,0)
      await encoder.push(ai?await ai.enhance(canvas):frame,i)
     }finally{frame.close()}
    }
    report(i+1)
   }
   const blob=await encoder.finish()
   signal.throwIfAborted()
   download(blob,exportStem(project.name,prefs)+'-Cycles'+(wan?'-Wan.zip':ai?'-AI-2x.webm':'.webm'))
  }catch(e){if(!signal.aborted)warn(e.message)}
  finally{ai?.dispose();encoder?.close();abort.current=null;report(null)}
 }
 const frameInput=(field,label)=><label className="field" style={{flex:1}}>{label}
  <input type="number" min="0" max={frames-1} disabled={locked}
   value={options[field]??frames-1} onChange={e=>change({[field]:e.target.value===''?'':Number(e.target.value)})}/>
 </label>
 return <>
  <div className="row"><h2>{s('Cycles animation','Animación de Cycles')}</h2><span className="renderEngine">Blender 5.2</span></div>
  {pending?<div className="exportSpace" role="status">
   <div><strong>{job.status==='queued'?s('Queued','En cola'):s('Rendering in Cycles','Renderizando en Cycles')}</strong>
    <span>{job.completed??0} / {job.frames??'…'}</span></div>
   <progress style={{width:'100%'}} max={job.frames||1} value={job.completed||0}/>
   <small>{s('You can close this panel. Reopen Cycles animation here to check progress.','Puedes cerrar el panel. Abre Animación de Cycles para ver el progreso.')}</small>
   <button className="outline full" disabled={!!job.cancelling} onClick={cancel}>{s('Cancel render','Cancelar renderizado')}</button>
  </div>:<>
   <small>{s('Render numbered PNGs to a new local exports folder. Download a silent WebM afterward.','Guarda PNG numerados en una carpeta local nueva. Después descarga un WebM sin sonido.')}</small>
   <div className="row">
    <label className="field" style={{flex:1}}>{s('Long edge','Lado largo')}
     <select value={options.edge} disabled={locked} onChange={e=>change({edge:+e.target.value})}>
      {movieEdges.map(n=><option key={n} value={n}>{n} px</option>)}
     </select>
    </label>
    <label className="field" style={{flex:1}}>{s('Samples','Muestras')}
     <select value={options.quality} disabled={locked} onChange={e=>change({quality:e.target.value})}>
      {Object.entries(qualitySamples).map(([id,n],i)=><option key={id} value={id}>{[s('Draft','Borrador'),s('Standard','Normal'),'Final'][i]} · {n}</option>)}
     </select>
    </label>
   </div>
   <label className="field">{s('Shutter angle','Ángulo del obturador')} · {options.shutter}°
    <input type="range" min="0" max="360" step="5" value={options.shutter} disabled={locked} onChange={e=>change({shutter:+e.target.value})}/>
   </label>
   <div className="row">{frameInput('first',s('First frame','Inicio'))}{frameInput('last',s('Last frame','Fin'))}</div>
   <div className="row">
    <button className="textButton" disabled={locked} onClick={()=>change({first:0,last:null})}>{s('All frames','Todo')} · {frames}</button>
    <button className="textButton" disabled={locked} onClick={()=>change({first:0,last:0})}>{s('First frame only','Solo el primer fotograma')}</button>
   </div>
   {!camera?<small className="warning">{s('Save a camera view in the scene first.','Guarda una vista de cámara en la escena.')}</small>:
    !render?<small className="warning">{s('Check the frame range.','Revisa el intervalo.')}</small>:
    <small className="stageHint">{project.director?.shots?.length?s('Director sequence','Secuencia'):camera.name} · {render.width} × {render.height} · {fps} fps · {render.last-render.first+1} PNG</small>}
   <small>{s('Includes camera cuts, motion, scene lights, weather and supported hair and clothing movement. Preview HDR links and audio are excluded.',
    'Incluye cortes de cámara, movimiento, luces, clima y movimiento de pelo y tela compatibles. Se omiten HDR vinculados y audio.')}</small>
   {connected===false&&<small className="warning">{s('Check the Blender path in Settings.','Revisa la ruta de Blender en Ajustes.')}</small>}
   <button className="primary full" disabled={locked||blocked||!render||!connected} onClick={start}>
    {busy?<><LoaderCircle className="spin"/>{progress}</>:<><Clapperboard/>{s('Render with Cycles','Renderizar con Cycles')}</>}
   </button>
  </>}
  {preview&&<img style={{width:'100%',maxHeight:240,objectFit:'contain'}} src={preview} alt={s('Rendered frame ','Fotograma renderizado ')+last}/>}
  {job?.path&&<div className="result">
   {!pending&&<strong>{job.completed} PNG · {job.render.width} × {job.render.height} · {job.render.fps} fps</strong>}
   <code>{job.path}</code>
   {job.status==='done'&&(encoding===null?
    <><button className="outline full" disabled={busy} onClick={()=>webm()}><Download/>{s('Download WebM','Descargar WebM')}</button>
    <details className="aiFinish" open={finishing} onToggle={e=>setFinishing(e.currentTarget.open)}>
     <summary>{s('AI finishing','Acabado con IA')}</summary>
     {Math.max(job.render.width,job.render.height)<=2048?
      <button className="outline full" disabled={busy} onClick={()=>webm('ai')}>{s('Local AI · 2× WebM','IA local · WebM 2×')}</button>:
      <small>{s('Choose up to 1920 px for 2×.','Usa hasta 1920 px para 2×.')}</small>}
     {job.frames>=2&&job.frames<=81?<>
      <label className="field">{s('Visual direction','Estilo visual')}<input value={prompt} onChange={e=>describe(e.target.value)} maxLength={640}/></label>
      <button className="outline full" disabled={!prompt.trim()||busy} onClick={()=>webm('wan')}>{s('Wan video-to-video kit','Kit de vídeo a vídeo Wan')}</button>
      <small>{s('Includes the PNGs and a local runner. Requires CUDA and separate Wan 2.1 weights.','Incluye PNG y un script local. Requiere CUDA y pesos de Wan 2.1.')}</small>
     </>:<small>{s('Render 2–81 frames for a Wan kit.','Renderiza de 2 a 81 fotogramas para Wan.')}</small>}
    </details></>:
    <button className="outline full" onClick={()=>abort.current?.abort()}>{s('Cancel encoding','Cancelar codificación')} · {encoding} / {job.frames}</button>)}
  </div>}
  {job?.status==='cancelled'&&<small role="status">{s('Render cancelled. Completed frames were kept.','Renderizado cancelado. Se conservaron los fotogramas completos.')}</small>}
  {(error||job?.error)&&<p role="alert" className="warning long">{error||job?.error}</p>}
 </>
}
