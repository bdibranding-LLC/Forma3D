import React,{useState,useEffect,useRef} from 'react'
import {ArrowUp,ArrowDown,ChevronDown,Clapperboard,Wind,Film,Trash2,Plus,Download} from 'lucide-react'
import {Modal} from './Panels.jsx'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {download} from './storage.js'
import {exportStem} from './exportName.js'
import TransformInput from './TransformInput.jsx'
import {cameraCuts,directorFPS,defaultDirector,defaultDynamics,filmRates,shotFor,shotLimit} from './director.js'
import './director.css'

const sizes=[[320,180],[1280,720],[1920,1080],[1080,1920],[1080,1080],[3840,2160]]
function Numeric({label,value,change,min=0,max=10000,step=.1}){
 return <label>{label}<TransformInput aria-label={label} {...{value,change,min,max,step}}/></label>
}
function Rate({fps,change,t}){
 return <label>{t('Frame rate')}<select value={fps} onChange={e=>change(+e.target.value)}>
  {filmRates.map(n=><option key={n} value={n}>{n} fps</option>)}
 </select></label>
}

function Movie({p,duration,sequence,audio,controls,close}){
 const prefs=usePreferences(),t=translator(prefs.language)
 const [format,setFormat]=useState('webm'),[size,setSize]=useState(1),[fps,setFPS]=useState(directorFPS(p))
 const [start,from]=useState(0),[end,to]=useState(duration||3)
 const [samples,setSamples]=useState(p.director?.shots.some(s=>s.aperture)?8:1)
 const [shutter,expose]=useState(.5),[background,color]=useState('#191c23')
 const [directed,direct]=useState(!!sequence),[dialogue,mix]=useState(false),[cache,resume]=useState(true)
 const [progress,show]=useState(null),[message,report]=useState(''),[busy,lock]=useState(false)
 const [boost,enhance]=useState(false),[strength,setStrength]=useState(.3),[seed,setSeed]=useState(107)
 const [prompt,describe]=useState('Photorealistic cinematic footage, natural skin and fabric texture, soft light, consistent identity and camera movement.')
 const s=(a,b)=>prefs.language==='es'?b:a
 const job=useRef()
 useEffect(()=>()=>job.current?.abort(),[])
 const [width,height]=sizes[size],frames=Math.ceil((end-start)*fps-1e-7)
 const wan=format==='wan',ai=boost&&!wan
 const valid=wan?frames>=2&&frames<=81&&prompt.trim().length>0:
  frames>0&&frames<=36000&&(!ai||Math.max(width,height)<=2048)
 async function render(){
  const controller=job.current=new AbortController()
  const {signal}=controller
  lock(true);report('');show({done:0,frames,restored:0})
  try{
   const options={width,height,fps,format,start,frames,samples,shutter:samples>1?shutter:0,background,directed,cache,ai,prompt,strength,seed,
    cues:dialogue&&format==='webm'?audio.movieCues():[]}
   const {renderMovie}=await import('./movieRender.js')
   const blob=await renderMovie(p,controls.current,options,show,signal)
   if(!signal.aborted){
    download(blob,exportStem(p.name,prefs)+(ai?'-AI-2x':'')+(wan?'-Wan.zip':format==='webm'?'.webm':'-frames.zip'))
    report(t('Render complete. Download started.'))
   }
  }catch(e){
   report(signal.aborted?t(cache?'Stopped. Render again with the same settings to resume.':'Render stopped.'):e.message)
  }finally{job.current=null;lock(false)}
 }
 async function clear(){
  lock(true);show(null)
  try{
   const {clearMovieCache}=await import('./movieRender.js')
   await clearMovieCache(p.id)
   report(t('Saved frames cleared for this scene.'))
  }catch(e){report(e.message)}
  finally{lock(false)}
 }
 return <Modal title="Render movie" open={()=>{job.current?.abort();close()}}>
  <div className="movieRender">
   <fieldset disabled={busy}>
    <div className="filmFields">
     <label>{t('Format')}<select value={format} onChange={e=>setFormat(e.target.value)}>
      <option value="webm">{t('WebM video')}</option><option value="png">{t('PNG sequence (ZIP)')}</option>
      <option value="wan">{s('Wan video-to-video kit','Kit de vídeo a vídeo Wan')}</option>
     </select></label>
     <label>{t('Size')}<select value={size} onChange={e=>setSize(+e.target.value)}>
      {sizes.map(([w,h],i)=><option key={i} value={i}>{w} × {h}</option>)}
     </select></label>
     <Numeric label={t('Start (s)')} value={start} max={57600} change={from}/>
     <Numeric label={t('End (s)')} value={end} max={57600} change={to}/>
     <Rate {...{fps,t}} change={setFPS}/>
     <label>{t('Samples per frame')}<select value={samples} onChange={e=>setSamples(+e.target.value)}>
      {[1,4,8,16].map(n=><option key={n} value={n}>{n===1?t('1 · Sharp'):n}</option>)}
     </select></label>
     <label>{t('Background')}<input type="color" value={background} onChange={e=>color(e.target.value)}/></label>
     {samples>1&&<Numeric label={t('Shutter (°)')} value={Math.round(shutter*360)} change={n=>expose(n/360)} max={360} step={15}/>}
    </div>
    <small>{samples===1?t('Use 4 or more samples for depth of field and motion blur.'):t('Set the shutter to 0° for depth of field alone.')}</small>
    {!!sequence&&<label><input type="checkbox" checked={directed} onChange={e=>direct(e.target.checked)}/>{t('Follow camera sequence')}</label>}
    {wan?<div className="aiGuide">
     <label>{s('Visual direction','Estilo visual')}<textarea rows={3} maxLength={640} value={prompt} onChange={e=>describe(e.target.value)}/></label>
     <div className="filmFields">
      <Numeric label={s('Strength','Intensidad')} value={strength} change={setStrength} min={.1} max={.9} step={.05}/>
      <Numeric label={s('Seed','Semilla')} value={seed} change={v=>setSeed(Math.round(v))} max={2147483647} step={1}/>
     </div>
     <small>{s('Includes original PNGs, settings and a Python runner. Requires local Wan 2.1 weights and CUDA for a separate generative pass. No upload.','Incluye PNG originales, ajustes y un script Python. La generación requiere pesos locales de Wan 2.1 y CUDA. Sin subir datos.')}</small>
    </div>:<>
     <label><input type="checkbox" checked={boost} onChange={e=>enhance(e.target.checked)}/>{s('Local AI enhancement · 2×','Mejora con IA local · 2×')}</label>
     {ai&&<small>{width*2} × {height*2} · {s('Neural super-resolution runs locally on each frame. Try a short range first.','Superresolución neuronal local en cada fotograma. Prueba primero un intervalo breve.')}</small>}
    </>}
    {format==='webm'&&audio.toggleSound&&<label><input type="checkbox" checked={dialogue} onChange={e=>mix(e.target.checked)}/>
     {audio.solo?t('Include solo dialogue'):t('Include linked dialogue')}</label>}
    <label><input type="checkbox" checked={cache} onChange={e=>resume(e.target.checked)}/>{t('Keep unfinished frames in this browser for resume')}</label>
    <button className="textButton" onClick={clear}>{t('Clear saved frames')}</button>
   </fieldset>
   {progress&&<div className="movieStatus"><progress max={progress.frames} value={progress.done}/>
    <small>{progress.done} / {progress.frames} · {progress.restored} {t('reused')}</small></div>}
   {message&&<p role="status">{message}</p>}
   {!valid&&<small>{wan?s('Add visual direction and choose 2–81 frames.','Añade una descripción y elige de 2 a 81 fotogramas.'):
    ai&&Math.max(width,height)>2048?s('Choose an input up to 2048 px.','Elige una entrada de hasta 2048 px.'):t('Choose a range of 1 to 36,000 frames.')}</small>}
   {busy?<button className="outline full" onClick={()=>job.current?.abort()} disabled={!job.current}>{t('Stop render')}</button>:
    <button className="primary full" onClick={render} disabled={!valid}><Download/>{t('Render and download')}{valid?' · '+frames+' '+t('frames'):''}</button>}
  </div>
 </Modal>
}

export default function DirectorPanel({p,update,cameras,available,directed,chooseView,seek,controls,audio,duration,sequence}){
 const t=translator(usePreferences().language)
 const [show,open]=useState(false),[selected,select]=useState('')
 const d=p.director??defaultDirector,settings=d.dynamics??defaultDynamics
 const {shots}=d,cuts=cameraCuts(p)
 const cameraId=cameras.some(c=>c.id===selected)?selected:cameras[0]?.id
 const change=patch=>update({director:{...d,...patch}})
 const physics=patch=>change({dynamics:{...settings,...patch}})
 const edit=(index,patch)=>change({shots:shots.map((s,i)=>i===index?{...s,...patch}:s)})
 function move(i,j){
  const list=shots.slice()
  list.splice(j,0,...list.splice(i,1))
  change({shots:list})
 }
 const viewAt=time=>{seek(time);chooseView('Director')}
 return <div className="director">
  <details className="sceneCameras">
   <summary><Clapperboard/>{t('Camera sequence')} · {sequence.toFixed(1)} s<ChevronDown/></summary>
   {cameras.length?<div className="filmLine">
    <select aria-label={t('Shot camera')} value={cameraId} onChange={e=>select(e.target.value)}>
     {cameras.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
    </select>
    <button className="outline" disabled={shots.length>=shotLimit} onClick={()=>change({shots:[...shots,shotFor(cameraId)]})}><Plus/>{t('Add shot')}</button>
   </div>:<small>{t('Save a camera above to add your first shot.')}</small>}
   {!!shots.length&&<>
    <div className="filmFields">
     <Rate t={t} fps={d.fps} change={fps=>change({fps})}/>
     <button className="outline" aria-pressed={directed} onClick={()=>directed?chooseView('Fit'):viewAt(0)}>{t(directed?'Exit director':'Preview cuts')}</button>
    </div>
    {shots.map((s,i)=>{
     const c=cameras.find(c=>c.id===s.cameraId),time=cuts[i]?.startSeconds??0
     return <div className="filmShot" key={i+'-'+s.cameraId}>
      <div className="filmLine">
       <button className="textButton" onClick={()=>viewAt(time)}><span>{time.toFixed(2)} · {c?.name}</span></button>
       <button className="icon" aria-label={t('Earlier shot')} disabled={!i} onClick={()=>move(i,i-1)}><ArrowUp/></button>
       <button className="icon" aria-label={t('Later shot')} disabled={i===shots.length-1} onClick={()=>move(i,i+1)}><ArrowDown/></button>
       <button className="icon" aria-label={t('Remove shot')} onClick={()=>change({shots:shots.filter((_,j)=>i!==j)})}><Trash2/></button>
      </div>
      <div className="filmFields">
       <Numeric label={t('Length (s)')} value={s.seconds} min={.1} max={600} change={seconds=>edit(i,{seconds})}/>
       <label>{t('To next shot')}<select disabled={i===shots.length-1} value={s.move} onChange={e=>edit(i,{move:e.target.value})}>
        <option value="cut">{t('Cut')}</option><option value="linear">{t('Linear')}</option><option value="smooth">{t('Smooth')}</option>
       </select></label>
       <Numeric label={t('Focus (m)')} value={s.focus} change={focus=>edit(i,{focus})}/>
       <Numeric label={t('Aperture (mm)')} value={s.aperture} max={100} step={1} change={aperture=>edit(i,{aperture})}/>
      </div>
      <label>{t('Track')}<select value={s.trackId||''} onChange={e=>edit(i,{trackId:e.target.value||null})}>
       <option value="">{t('Saved aim')}</option>
       {p.instances.filter(a=>a.enabled).map(a=><option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
     </div>
    })}
    <small>{t('Focus 0 follows the target. Aperture 0 keeps everything sharp. Smooth and linear moves also shift focus during the shot. Lens blur appears in the movie.')}</small>
   </>}
  </details>
  <details className="sceneCameras">
   <summary><Wind/>{t('Hair and cloth')}<ChevronDown/></summary>
   <label><input type="checkbox" checked={settings.enabled} onChange={e=>physics({enabled:e.target.checked})}/>{t('Simulate motion')}</label>
   {settings.enabled&&<>
    <div className="filmFields">
     <Numeric label={t('Wind (m/s)')} value={settings.wind} max={20} change={wind=>physics({wind})}/>
     <Numeric label={t('Direction (°)')} min={-180} max={180} value={settings.direction} step={5} change={direction=>physics({direction})}/>
     <Numeric label={t('Gravity (m/s²)')} max={20} value={settings.gravity} step={.01} change={gravity=>physics({gravity})}/>
     <Numeric label={t('Damping')} value={settings.damping} min={.01} max={1} step={.01} change={damping=>physics({damping})}/>
    </div>
    {['hair','cloth','collisions'].map((k,i)=><label key={k}><input type="checkbox" checked={settings[k]} onChange={e=>physics({[k]:e.target.checked})}/>
     {t(['Hair movement','Cloth movement','Approximate body collisions'][i])}</label>)}
    <small>{t('Play to see motion on hair and garment meshes. Seeking resets the springs.')}</small>
   </>}
  </details>
  <button className="outline full" disabled={!available} onClick={()=>{seek(controls.current?.time()??0);open(true)}}><Film/>{t('Render movie')}</button>
  {show&&<Movie {...{p,duration,sequence,audio,controls}} close={()=>open(false)}/>}
 </div>
}
