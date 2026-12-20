import React,{useEffect,useRef,useState} from 'react'
import {ArrowRightLeft,Box,ImagePlus,KeyRound,LoaderCircle,RefreshCw,Sparkles,Trash2,X} from 'lucide-react'
import {asset} from './storage.js'
import {isPhoto} from './model.js'
import {OBJECT_STAGE} from './objectModel.js'
import {usePreferences} from './preferences.jsx'
import CleanupReport from './CleanupReport.jsx'
import {profileNames} from './gameProfiles.js'
import {generation,services} from './ProviderKeys.jsx'
import {translator} from './locale.js'
import {angles,emptyViews,putPhotos,swapViews,viewPayload,viewSlots} from './photoViews.js'

// Send only the pixels shown in the confirmation preview. This strips EXIF,
// filenames and other metadata, and avoids exposing local asset URLs.
async function reference(file){
 if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>20*1024*1024)
  throw Error('Choose a PNG, JPEG or WebP image up to 20 MB.')
 const bitmap=await createImageBitmap(file).catch(()=>{throw Error('Could not read this photo. Choose another image.')})
 try{
  const scale=Math.min(1,2048/Math.max(bitmap.width,bitmap.height))
  const canvas=document.createElement('canvas')
  canvas.width=Math.round(bitmap.width*scale)
  canvas.height=Math.round(bitmap.height*scale)
  if(Math.min(canvas.width,canvas.height)<32)throw Error('Choose a larger reference image.')
  canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height)
  const data=canvas.toDataURL('image/png')
  if(data.length>16*1024*1024)throw Error('Choose a smaller reference image.')
  return data
 }finally{bitmap.close()}
}

async function projectReference(photo){
 if(!photo||!/^[-a-f0-9]{36}\.(png|jpe?g|webp)$/.test(photo.key))throw Error('Reference unavailable.')
 const response=await fetch(asset(photo),{redirect:'error'})
 if(!response.ok)throw Error('Reference unavailable.')
 return {key:photo.key,name:photo.name,data:await reference(await response.blob())}
}

function PhotoPicker({photos,views,multi,slot,focus,pick,change,busy,t,s}){
 const picker=useRef(),dragged=useRef(null)
 const current=views[slot],angle=t(angles[slot])
 const available=viewSlots(views,slot)
 function move(from,to){
  if(busy||from===to||!views[from])return
  change(swapViews(views,from,to))
  focus(to)
 }
 function drop(e,index){
  e.preventDefault()
  if(busy)return
  if(e.dataTransfer.files.length)pick(index,[...e.dataTransfer.files])
  else if(dragged.current!==null)move(dragged.current,index)
  dragged.current=null
 }
 const projectSelect=photos.length>0&&<label className="field">{s('Project image','Imagen del proyecto')}
  <select value={current?.key??''} disabled={busy} onChange={e=>{
   const key=e.target.value
   if(key)pick(slot,[photos.find(f=>f.key===key)])
   else change(putPhotos(views,slot,[null]))
  }}>
   <option value="">{s('Choose a reference…','Elegir referencia…')}</option>
   {photos.map(f=><option key={f.key} value={f.key} disabled={views.some((v,i)=>i!==slot&&v?.key===f.key)}>{f.name}</option>)}
  </select>
 </label>
 const upload=<button className="genPick" disabled={busy} onClick={()=>picker.current.click()}
  onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,slot)}>
  {current?<img draggable={false} src={current.data} alt={multi?t('{angle} photo',{angle}):s('Image to send','Imagen para enviar')}/>:<ImagePlus/>}
  <span>{current?s('Change image','Cambiar imagen'):multi&&available.length>1?t('Choose photos'):s('Choose an image','Elegir una imagen')}</span>
  {!current&&!multi&&<small>PNG, JPEG, WebP · 20 MB</small>}
 </button>
 return <>
  <input ref={picker} type="file" multiple={multi&&available.length>1} accept="image/png,image/jpeg,image/webp"
   hidden disabled={busy} onChange={e=>{pick(slot,[...e.target.files]);e.target.value=''}}/>
  {multi?<div className="genViews">
   <div className="row"><strong>{t('Photo angles')}</strong><small role="status">{views.filter(Boolean).length} / {angles.length}</small></div>
   <div className="genAngles">
    {angles.map((label,i)=><button key={label} aria-pressed={i===slot} aria-description={views[i]?.name??t('Empty view')}
     disabled={busy} onClick={()=>focus(i)}
     title={views[i]?.name} draggable={!!views[i]&&!busy} onDragStart={e=>{
      dragged.current=i
      e.dataTransfer.effectAllowed='move'
      e.dataTransfer.setData('application/x-forma-angle',label)
     }} onDragEnd={()=>{dragged.current=null}} onDragOver={e=>e.preventDefault()} onDrop={e=>drop(e,i)}>
     {views[i]?<img src={views[i].data} draggable={false} alt=""/>:<ImagePlus/>}
     {t(label)}
    </button>)}
   </div>
   <div className="genViewDetail">
    {upload}
    <div className="genViewSettings">
     <div className="row"><strong>{t('{angle} photo',{angle})}</strong>
      {current&&<button className="icon" aria-label={t('Remove {angle} photo',{angle})} disabled={busy}
       title={t('Remove')} onClick={()=>change(putPhotos(views,slot,[null]))}><Trash2/></button>}
     </div>
     {current?<small className="genFileName" title={current.name}>{current.name}</small>:
      <small>{t(available.length>1?'Select several files to fill the empty views in order.':
       slot===0?'The front view is required.':'Add the last angle or leave it empty.')}</small>}
     {projectSelect}
     {current&&<label className="genMove">
      <ArrowRightLeft/><select aria-label={t('Move {angle} photo',{angle})} disabled={busy}
       value="" onChange={e=>move(slot,Number(e.target.value))}>
       <option value="" disabled>{t('Move or swap…')}</option>
       {angles.map((name,i)=>i!==slot&&<option key={name} value={i}>{t(views[i]?'Swap with {angle}':'Move to {angle}',{angle:t(name)})}</option>)}
      </select>
     </label>}
    </div>
   </div>
   <small>{t('PNG, JPEG or WebP · Up to 20 MB each')}</small>
  </div>:<>{projectSelect}{upload}</>}
 </>
}

function Generator({p,open,close,addGenerated,s}){
 const {language,gameProfile,cleanupProfiles}=usePreferences()
 const t=translator(language)
 const auto=cleanupProfiles?.[gameProfile]?.enabled
 const [review,showReview]=useState(null),[cleaning,setCleaning]=useState('')
 const dialog=useRef(),waiting=useRef(false)
 const [status,setStatus]=useState(null),[jobs,setJobs]=useState([])
 const [provider,choose]=useState('meshy'),[multi,setMulti]=useState(false),[slot,focus]=useState(0)
 const [single,setSingle]=useState(emptyViews),[multiple,setMultiple]=useState(emptyViews)
 const [busy,setBusy]=useState(true),[error,warn]=useState(''),[confirmed,confirm]=useState(false)
 const [tracking,track]=useState(null)
 const [unreadable,setUnreadable]=useState(false)
 const object=p.mode==='object'
 const projectId=p.id,stage=object?OBJECT_STAGE:p.stage,body=stage===3
 const photos=p.files.filter(isPhoto)
 const initialPhoto=object&&photos.find(f=>f.key===p.active)
 const service=services[provider]
 const connected=status?.keys[provider]&&!status.localOnly
 const views=multi?multiple:single
 const payload=viewPayload(views,multi)
 const count=views.filter(Boolean).length
 useEffect(()=>{
  const element=dialog.current
  element.showModal()
  let live=true
  Promise.all([generation('providers'),generation('recent',{projectId,stage})]).then(async ([info,list])=>{
   if(!live)return
   setStatus(info);setJobs(list.jobs);setUnreadable(!!list.unreadable)
   if(!info.keys.meshy&&info.keys.tripo)choose('tripo')
   if(initialPhoto&&!info.localOnly&&(info.keys.meshy||info.keys.tripo)){
    const preview=await projectReference(initialPhoto)
    if(live)setSingle(putPhotos(emptyViews(),0,[preview]))
   }
  }).catch(e=>{if(live)warn(e.message)}).finally(()=>{if(live)setBusy(false)})
  return ()=>{live=false;element.close()}
 },[projectId,stage])
 useEffect(()=>{
  if(!tracking)return
  let live=true,timer,rounds=0
  async function poll(){
   try{
    const next=await generation('poll',{projectId,stage,id:tracking})
    if(!live)return
    setJobs(old=>old.map(job=>job.id===tracking?next:job))
    if(next.status==='pending'&&++rounds<180)timer=setTimeout(poll,5000)
    else track(null)
   }catch(e){if(live){warn(e.message);track(null)}}
  }
  timer=setTimeout(poll,1000)
  return ()=>{live=false;clearTimeout(timer)}
 },[tracking,projectId,stage])
 function mode(next){
  if(next===multi||busy)return
  confirm(false);warn('');setMulti(next)
  // Preserve both drafts, seeding an empty one from the current front view.
  const target=next?multiple:single
  const seeded=!target.some(Boolean)&&views[0]?putPhotos(target,0,[views[0]]):target
  if(next)setMultiple(seeded)
  else setSingle(seeded)
  focus(next?Math.max(0,seeded.indexOf(null)):0)
 }
 function change(next){
  confirm(false);warn('')
  if(multi)setMultiple(next)
  else setSingle(next)
 }
 async function pick(index,files){
  if(busy||!files.length)return
  warn('');confirm(false);setBusy(true)
  try{
   if(!multi&&files.length>1)throw Error('Choose Multiple views to use more than one photo.')
   if(files.length>viewSlots(views,index).length)throw Error('Choose only enough photos to fill the empty views.')
   // Decode one image at a time. Leave the prior selection intact if any fail.
   const prepared=[]
   for(const file of files)prepared.push(file.key?await projectReference(file):{name:file.name,data:await reference(file)})
   change(putPhotos(views,index,prepared))
   focus(index)
  }catch(e){warn(e.message)}finally{setBusy(false)}
 }
 async function start(){
  if(!confirmed||!payload||!connected||busy||waiting.current||tracking)return
  waiting.current=true;setBusy(true);warn('');confirm(false)
  try{
   const job=await generation('start',{projectId,stage,id:crypto.randomUUID(),provider,...payload,confirmed:true})
   setJobs(old=>[job,...old])
   if(job.status==='pending'){track(job.id);setSingle(emptyViews());setMultiple(emptyViews());focus(0)}
  }catch(e){
   warn(e.message+' '+s('Check recent tasks before submitting again.','Revisa las tareas antes de volver a enviar.'))
  }finally{setBusy(false);waiting.current=false}
 }
 function settings(){close();open('apiKeys')}
 async function useCopy(job,result){
  if(busy||waiting.current)return
  waiting.current=true;setBusy(true)
  try{
   const copy=result.asset?result:await generation('accept',{projectId,stage,id:job.id,preview:result.preview})
   if(!copy.asset)throw Error(s('Run cleanup again.','Repite la limpieza.'))
   addGenerated({...job,asset:copy.asset,original:job.asset,cleanup:copy.cleanup})
   close()
  }catch(e){showReview({id:job.id,error:e.message})}
  finally{waiting.current=false;setBusy(false)}
 }
 async function prepare(job){
  if(busy||waiting.current)return
  if(!auto){addGenerated(job);close();return}
  waiting.current=true;setBusy(true);setCleaning(job.id);warn('');showReview(null)
  try{
   const result=await generation('clean',{projectId,stage,id:job.id})
   showReview({...result,id:job.id})
  }catch(e){showReview({id:job.id,error:e.message})}
  finally{waiting.current=false;setBusy(false);setCleaning('')}
 }
 return <dialog ref={dialog} className={'genDialog'+(multi?' genMulti':'')} aria-label={s('Image to 3D','Imagen a 3D')}
  onCancel={e=>{e.preventDefault();if(!waiting.current)close()}}>
  <div className="modalInner">
   <div className="row"><h1>{object?multi?t('Generate object from photos'):s('Generate object from photo','Generar objeto desde una foto'):body?s('Generate body','Generar cuerpo'):s('Generate head','Generar cabeza')}</h1>
    <button className="icon" disabled={waiting.current} aria-label={s('Close','Cerrar')} onClick={close}><X/></button></div>
   {status?.multiView&&<div className="genProviders genModes" role="group" aria-label={t('Photo input')}>
    <button aria-pressed={!multi} disabled={busy} onClick={()=>mode(false)}>{t('Single photo')}</button>
    <button aria-pressed={multi} disabled={busy} onClick={()=>mode(true)}>{t('Multiple views')}</button>
   </div>}
   <p>{multi?t('Use a front photo and one to three other angles.')+' '+t(object?'Keep the entire object visible against a plain background.':
    body?'Show the full figure in the same A-pose in every photo.':'Keep the expression and head position consistent.'):
    object?s('Use a clear photo of one object against a plain background. Show the whole object from a slight angle so the front and one side are visible.',
    'Usa una foto nítida de un solo objeto sobre un fondo sencillo. Muestra el objeto entero en un ángulo que permita ver el frente y un lado.'):
    body?s('Use one front view with the full figure visible, including hands and feet. A neutral A-pose works best.',
    'Usa una vista frontal de cuerpo entero con manos y pies visibles. Se recomienda una pose A neutra.'):
    s('Use a clear, front-facing head image with an uncluttered background.','Usa una imagen frontal de la cabeza con un fondo sencillo.')}</p>
   <div className="genProviders">{Object.entries(services).map(([key,item])=>
    <button key={key} aria-pressed={provider===key} disabled={busy} onClick={()=>{choose(key);confirm(false);warn('')}}>{item.name}</button>)}</div>
   {status&&!connected&&<div className="genSetup">
    <small>{status.localOnly?s('Local-only mode is on. Turn it off and save changes to allow image uploads.',
     'El modo local está activo. Desactívalo y guarda los cambios para enviar imágenes.'):s('Add an API key for ','Añade una clave API para ')+service.name+'.'}</small>
    <button className="textButton" disabled={busy} onClick={settings}><KeyRound/>{s('Manage API keys','Gestionar claves API')}</button>
   </div>}
   {connected&&<PhotoPicker {...{photos,views,multi,slot,focus,pick,change,busy,t,s}}/>}
   {error&&<small className="warning" role="alert">{t(error)}</small>}
   {connected&&<>
    {multi&&!payload&&<small className="genRequired" role="status">{t(!views[0]?'Add the front photo to continue.':'Add at least one other angle to continue.')}</small>}
    <label className="genCheck"><input type="checkbox" checked={confirmed} disabled={!payload||busy} onChange={e=>confirm(e.target.checked)}/>
     {multi?t(payload?'Send {count} photos to {provider} and use my account credits.':'Send the selected views to {provider} and use my account credits.',{count,provider:service.name}):
      s('Send this image to ','Enviar esta imagen a ')+service.name+s(' and use my account credits.',' y usar los créditos de mi cuenta.')}</label>
    <button className="primary full" disabled={!confirmed||!payload||busy||!!tracking} onClick={start}>
     {busy&&!cleaning&&!review?<LoaderCircle className="spin"/>:<Sparkles/>}{s('Generate with ','Generar con ')}{service.name}</button>
   </>}
   {unreadable&&<small className="warning" role="alert">{s('Some task records could not be read. Check your provider dashboard before retrying a generation.',
    'No se pudieron leer algunas tareas. Consulta el panel del proveedor antes de reintentar una generación.')}</small>}
   {jobs.length>0&&<div className="genJobs">
    <strong>{s('Recent tasks','Tareas recientes')}</strong>
    {jobs.some(job=>job.asset)&&<button className="textButton" disabled={busy} onClick={()=>{close();open('gameSettings')}}>
     {auto?s('Automatic cleanup','Limpieza automática')+' · '+profileNames[gameProfile]:s('Cleanup off · Game settings','Limpieza desactivada · Ajustes de juego')}</button>}
    {jobs.map(job=>{
     const attached=job.asset&&p.files.some(f=>f.key===job.asset.key)
     const result=review?.id===job.id?review:null
     const used=result?.asset&&p.files.some(f=>f.key===result.asset.key)
     const current=job.id===tracking
     return <div className="genJob" key={job.id}>
      <div className="row"><b>{services[job.provider]?.name}{job.imageCount>1&&' · '+t('{count} views',{count:job.imageCount})}</b><small>{new Date(job.created).toLocaleString()}</small></div>
      {job.status==='pending'&&<div className="row" role="status">
       <progress max="100" value={job.progress}/><span>{job.progress}%</span>
       {current?<LoaderCircle className="spin"/>:<button className="textButton" disabled={!!tracking||busy||status.localOnly||!status.keys[job.provider]} onClick={()=>{warn('');track(job.id)}}>
        <RefreshCw/>{s('Resume','Reanudar')}</button>}
      </div>}
      {job.status==='submitting'&&<small>{s('Submission unconfirmed. Reopen to refresh and check the provider before retrying.',
       'Envío sin confirmar. Vuelve a abrir y consulta al proveedor antes de reintentar.')}</small>}
      {job.error&&<small className="warning">{job.error}</small>}
      {result?<>{result.error&&<small className="warning" role="alert">{result.error}</small>}
       {result.protected&&<small>{s('Rig, animation or shape keys detected. The original will be kept intact.','Se detectaron huesos, animación o formas faciales. Se conservará el original.')}</small>}
       {result.cleanup&&<CleanupReport value={result.cleanup} expanded/>}
       {(result.asset||result.preview)&&<>
        <small>{s('The original stays in your file list. Select either version to switch.','Se conserva el original en la lista de archivos. Selecciona una versión para cambiar.')}</small>
        <button className="primary full" disabled={busy||!!used} onClick={()=>useCopy(job,result)}>
         {used?s('Copy already added','Copia ya añadida'):s('Add cleaned copy','Añadir copia limpia')}</button>
       </>}
       {result.error&&<button className="textButton" disabled={busy} onClick={()=>prepare(job)}>{s('Retry cleanup','Reintentar limpieza')}</button>}
      </>:job.asset&&(!attached||!auto)&&<button className="outline full" disabled={!!attached||busy} onClick={()=>prepare(job)}>
       {cleaning===job.id?<><LoaderCircle className="spin"/>{s('Cleaning locally…','Limpiando localmente…')}</>:<>
       <Box/>{object?(attached?s('Added to project','Añadido al proyecto'):s('Add to project','Añadir al proyecto')):
        attached?s('Added to character','Añadido al personaje'):p.source==='brandon'?s('Open as new character','Abrir como personaje nuevo'):s('Add to character','Añadir al personaje')}</>}</button>}
      {auto&&attached&&!result&&<button className="outline full" disabled={busy} onClick={()=>prepare(job)}>
       {cleaning===job.id?<LoaderCircle className="spin"/>:<RefreshCw/>}{s('Review cleanup','Revisar limpieza')}</button>}
      {auto&&job.asset&&!attached&&<button className="textButton" disabled={busy} onClick={()=>{addGenerated(job);close()}}>
       {s('Use original','Usar original')}</button>}
     </div>
    })}
   </div>}
   <small>{object?s('Each object is added as a separate GLB. You can close this window and resume a task here.',
    'Cada objeto se añade como un GLB independiente. Puedes cerrar esta ventana y reanudar la tarea aquí.'):
    s('Generated models are separate meshes. They do not inherit a rig. You can close this window and resume a task here.',
    'Los modelos son mallas independientes sin rig. Puedes cerrar esta ventana y reanudar una tarea aquí.')}</small>
  </div>
 </dialog>
}

export default function GenerateModel(props){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [show,display]=useState(false)
 const label=props.p.mode==='object'?s('Generate object from photo','Generar objeto desde una foto'):
  props.p.stage===3?s('Generate body from image','Generar cuerpo desde imagen'):s('Generate head from image','Generar cabeza desde imagen')
 return <>
  <button className={(props.primary?'primary':'outline')+' full genLaunch'} disabled={props.loading} onClick={()=>display(true)}><Sparkles/>{props.label??label}</button>
  {show&&<Generator {...props} s={s} close={()=>display(false)}/>}
 </>
}
