import React,{useEffect,useRef,useState} from 'react'
import {defaultBehavior,defaultCleanup,defaultPair,defaultTransfer,defaultPhysics} from './choreography.js'

const round=n=>Number(n.toFixed(3))
const actor=i=>!['environment','object'].includes(i.project.mode)
function Hand({label,side,change,s}){
 return <label>{label}<select value={side} onChange={e=>change(e.target.value)}>
  <option value="Right">{s('Right','Derecha')}</option>
  <option value="Left">{s('Left','Izquierda')}</option>
 </select></label>
}
function Timing({value,patch,s,Field}){
 return <div className="stageGrid">
  <Field label={s('Start (s)','Inicio (s)')} value={value.start} max={value.end-.001} change={start=>patch({start})}/>
  <Field label={s('End (s)','Fin (s)')} value={value.end} min={value.start+.001} change={end=>patch({end})}/>
 </div>
}

export function CleanupPanel({item,controls,update,now,seek,s,Field,Vector}){
 const config=item.performance?.cleanup
 const [issue,warn]=useState(''),[report,show]=useState(null),[busy,setBusy]=useState(false)
 const [source,selectSource]=useState(''),[index,select]=useState(0)
 const task=useRef(null)
 const clips=item.performance?.clips??[]
 const track=clips.find(c=>c.id===source)
 const pins=config?.pins??[],active=Math.min(index,pins.length-1),pin=pins[active]
 const patch=values=>update({cleanup:{...(config??defaultCleanup()),...values}})
 const patchPin=values=>patch({pins:pins.map((p,i)=>i===active?{...p,...values}:p)})
 const noRig=s('Load a rigged actor first.','Primero carga un personaje con esqueleto.')
 useEffect(()=>()=>task.current?.abort(),[])
 async function scan(){
  const models=controls.current?.getModels(item.id)
  if(!models)return warn(noRig)
  const controller=task.current=new AbortController()
  warn('')
  setBusy(true)
  try{
   const {diagnoseMotion}=await import('./motionCleanup.js')
   const {loadTakeClip}=await import('./choreographyClips.js')
   const selected=track&&{...track,animation:await loadTakeClip(track.file,controller.signal)}
   controller.signal.throwIfAborted()
   show(diagnoseMotion(models,item,selected))
  }catch(error){
   if(!controller.signal.aborted)warn(error.message)
  }finally{if(!controller.signal.aborted)setBusy(false)}
 }
 function insertPin(next){
  select(pins.length)
  patch({enabled:true,pins:[...pins,next]})
 }
 async function plant(side){
  const {readRig,point}=await import('./choreographyRig.js')
  const models=controls.current?.getModels(item.id)
  const foot=models&&readRig(models).find(side+'Foot')
  if(!foot)return warn(noRig)
  warn('')
  const start=now()
  insertPin({side,start,end:round(start+.45),position:point(foot).toArray(),blend:.05})
 }
 return <details>
  <summary>{s('Motion cleanup','Corrección de movimiento')}</summary>
  <div className="stageFields">
   <small>{s('Scan the original motion. Corrections stay editable and apply before pose keys.',
    'Analiza el movimiento original. Las correcciones se pueden editar y se aplican antes de las claves de pose.')}</small>
   {!!clips.length&&<label>{s('Analyze','Analizar')}<select value={track?.id??''} disabled={busy}
    onChange={e=>{selectSource(e.target.value);show(null)}}>
    <option value="">{s('Base motion','Movimiento base')}</option>
    {clips.map((c,i)=><option value={c.id} key={c.id}>{i+1} · {c.name}</option>)}
   </select></label>}
   <button className="outline" disabled={busy} onClick={scan}>{s('Scan motion','Analizar movimiento')}</button>
   {issue&&<small role="alert">{issue}</small>}
   {report&&<div className="stageReport" aria-live="polite">
    {!report.clip&&<small>{s('No base take. Showing the current pose.','Sin toma base. Se muestra la pose actual.')}</small>}
    {['jitter','twist'].map(key=>{
     const event=report[key]
     return <button key={key} className="textButton" disabled={!event.count} onClick={()=>seek(event.time)}>
      {key==='jitter'?s('Jitter','Vibración'):s('Twist spikes','Giros extremos')} · {event.count}
      {!!event.count&&<> · {event.joint} · {round(event.time)} s</>}
     </button>
    })}
    <button className="textButton" disabled={!report.lean} onClick={()=>seek(report.leanTime)}>
     {s('Peak lean','Inclinación máxima')} · {Math.round(report.lean)}°
    </button>
    <small>{s('Possible foot slides','Posibles deslizamientos')} · {report.slides.length}</small>
    {!!report.slides.length&&<small>{s('Review each contact before pinning. In-place walks can look like slides.',
     'Revisa cada contacto antes de fijarlo. Una caminata sin desplazamiento puede parecer un deslizamiento.')}</small>}
    {report.slides.map(({distance,...slide},i)=><div key={i} className="stageActions">
     <button className="textButton" onClick={()=>seek((slide.start+slide.end)/2)}>
      {slide.side==='Right'?s('Right','Derecho'):s('Left','Izquierdo')} · {round(slide.start)} s · {Math.round(distance*100)} cm
     </button>
     <button className="textButton" onClick={()=>insertPin(slide)}>{s('Pin','Fijar')}</button>
    </div>)}
    <button className="outline" onClick={()=>patch({enabled:true,smooth:report.jitter.count ? .55 : 0,
     twist:report.twist.count?1:0,posture:report.lean>10 ? .45 : 0})}>
     {s('Apply suggested fixes','Aplicar correcciones sugeridas')}
    </button>
   </div>}
   <label className="stageCheck"><input type="checkbox" checked={!!config?.enabled}
    onChange={e=>patch({enabled:e.target.checked})}/>{s('Apply cleanup','Activar corrección')}</label>
   {config&&<div className="stageGrid">
    <Field label={s('Smooth','Suavizado')} value={config.smooth} max={1} change={smooth=>patch({smooth})}/>
    <Field label={s('Limit twist','Limitar giro')} value={config.twist} max={1} change={twist=>patch({twist})}/>
    <Field label={s('Straighten','Enderezar')} value={config.posture} max={1} change={posture=>patch({posture})}/>
   </div>}
   <div className="stageActions">
    <button className="outline" onClick={()=>plant('Left')}>{s('Pin left foot','Fijar pie izquierdo')}</button>
    <button className="outline" onClick={()=>plant('Right')}>{s('Pin right foot','Fijar pie derecho')}</button>
   </div>
   {pin&&<>
    <div className="stageActions">
     {pins.map((p,i)=><button className="stageKey" key={i} aria-pressed={i===active} onClick={()=>{select(i);seek((p.start+p.end)/2)}}>
      {p.side==='Left'?s('L','I'):s('R','D')} · {round(p.start)} s
     </button>)}
    </div>
    <Timing value={pin} patch={patchPin} {...{s,Field}}/>
    <Vector label={s('World ankle (m)','Tobillo en escena (m)')} values={pin.position} change={position=>patchPin({position})}/>
    <Field label={s('Pin blend (s)','Mezcla de fijación (s)')} value={pin.blend} change={blend=>patchPin({blend})}/>
    <button className="textButton" onClick={()=>patch({pins:pins.filter(p=>p!==pin)})}>{s('Remove pin','Quitar fijación')}</button>
   </>}
   {config&&<button className="textButton" onClick={()=>update({cleanup:null})}>{s('Reset cleanup','Restablecer corrección')}</button>}
  </div>
 </details>
}

export function PhysicsPanel({item,controls,update,s,Field}){
 const p=item.performance?.physics??defaultPhysics()
 const [support,setSupport]=useState(null)
 const patch=values=>update({physics:{...p,...values}})
 async function inspect(){
  const models=controls.current?.getModels(item.id)
  if(!models)return
  const [{physicsSupport},{readRig}]=await Promise.all([import('./actorPhysics.js'),import('./choreographyRig.js')])
  setSupport(physicsSupport(readRig(models)))
 }
 return <details onToggle={e=>{if(e.currentTarget.open)inspect()}}>
  <summary>{s('Actor physics','Física del personaje')}</summary>
  <div className="stageFields">
   <label className="stageCheck"><input type="checkbox" checked={!!item.performance?.physics?.enabled}
    onChange={e=>patch({enabled:e.target.checked})}/>{s('Enable actor physics','Activar física del personaje')}</label>
   {support&&!support.balance&&<small>{s('Foot controls need hips, knees and ankles on both legs.','Los pies requieren caderas, rodillas y tobillos en ambas piernas.')}</small>}
   {support&&!support.muscles&&<small>{s('Muscle flex needs rigged arms or legs.','La flexión muscular requiere brazos o piernas articulados.')}</small>}
   {item.performance?.physics?.enabled&&<>
    <div className="stageGrid">
     {Object.entries({plant:s('Foot planting','Apoyo de pies'),slope:s('Slope response','Pendiente'),
       weight:s('Weight transfer','Transferencia de peso'),landing:s('Landing bend','Flexión al caer'),
       muscle:s('Muscle flex','Flexión muscular')}).map(([key,label])=>
       <Field key={key} label={label} max={1} value={p[key]} change={v=>patch({[key]:v})}/>)}
    </div>
    <small>{s('Use a walk with a path or Play as character for planted strides. Landing bend responds to recorded jumps.',
     'Usa una caminata con trayectoria o Jugar como personaje para fijar las pisadas. La flexión responde a saltos grabados.')}</small>
    <small>{s('To check clothing contact, turn on Simulate motion and Approximate body collisions in Hair and cloth.',
     'Para comprobar el contacto de la ropa, activa la simulación y las colisiones en Pelo y ropa.')}</small>
    <button className="textButton" onClick={()=>update({physics:defaultPhysics()})}>{s('Reset physics','Restablecer física')}</button>
   </>}
  </div>
 </details>
}

export function BehaviorPanel({item,instances,controls,update,now,s,seek,Field}){
 const b=item.performance?.behavior
 const [support,setSupport]=useState(null)
 const patch=values=>update({behavior:{...b,...values}})
 async function inspect(){
  const models=controls.current?.getModels(item.id)
  if(!models)return
  const [{behaviorSupported},{readRig}]=await Promise.all([import('./actorBehavior.js'),import('./choreographyRig.js')])
  setSupport(behaviorSupported(readRig(models)))
 }
 return <details onToggle={e=>{if(e.currentTarget.open)inspect()}}>
  <summary>{s('Actor behavior','Conducta del personaje')}</summary>
  <div className="stageFields">
   {!b?<button className="outline" onClick={()=>{inspect();update({behavior:defaultBehavior(now())})}}>
    {s('Add idle behavior','Añadir conducta en reposo')}
   </button>:<>
    <Timing value={b} {...{patch,s,Field}}/>
    <div className="stageGrid">
     {Object.entries({breath:s('Breath','Respiración'),shift:s('Weight shift','Cambio de apoyo'),
      blink:s('Blink','Parpadeo'),gaze:s('Gaze','Mirada')}).map(([key,label])=>
      <Field key={key} label={label} max={1} value={b[key]} change={value=>patch({[key]:value})}/>)}
    </div>
    {support&&!support.blink&&<small>{s('This rig has no blink shapes.','Este esqueleto no incluye formas de parpadeo.')}</small>}
    {support?.head&&!support.eyes&&<small>{s('Gaze uses the head on this rig.','La mirada usa la cabeza en este esqueleto.')}</small>}
    {support&&!support.head&&<small>{s('This rig has no head joint for tracking.','Este esqueleto no incluye articulación de cabeza para el seguimiento.')}</small>}
    <label>{s('Look at','Mirar a')}<select value={b.targetId} onChange={e=>patch({targetId:e.target.value})}>
     <option value="">{s('No target','Sin objetivo')}</option>
     {instances.filter(i=>i.id!==item.id).map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </select></label>
    <label>{s('Reaction','Reacción')}<select value={b.reaction} onChange={e=>patch({reaction:e.target.value})}>
     <option value="none">{s('None','Ninguna')}</option>
     <option value="nod">{s('Nod','Asentir')}</option>
     <option value="shake">{s('Shake head','Negar')}</option>
     <option value="surprise">{s('Surprise','Sorpresa')}</option>
    </select></label>
    <div className="stageGrid">
     <Field label={s('Delay (s)','Retraso (s)')} value={b.delay} max={10} change={delay=>patch({delay})}/>
     <Field label={s('Tempo ×','Ritmo ×')} value={b.tempo} min={.25} max={4} change={tempo=>patch({tempo})}/>
    </div>
    <div className="stageActions">
     <button className="textButton" onClick={()=>seek(Math.min(b.end,b.start+b.delay+.55/b.tempo))}>{s('Preview reaction','Ver reacción')}</button>
     <button className="textButton" onClick={()=>update({behavior:null})}>{s('Remove behavior','Quitar conducta')}</button>
    </div>
   </>}
  </div>
 </details>
}

export function PairPanel({item,instances,update,now,s,seek,Field}){
 const partners=instances.filter(i=>i.id!==item.id&&actor(i))
 const pairs=item.performance?.pairs??[]
 const [index,select]=useState(0)
 const active=Math.min(index,pairs.length-1),p=pairs[active]
 const patch=values=>update({pairs:pairs.map((pair,i)=>i===active?{...p,...values}:pair)})
 const incoming=partners.filter(i=>i.performance?.pairs?.some(pair=>pair.partnerId===item.id))
 function add(){
  const start=Math.max(now(),...pairs.map(pair=>pair.end))
  select(pairs.length)
  update({pairs:[...pairs,defaultPair(partners[0].id,start)]})
 }
 return <details>
  <summary>{s('Paired actions','Acciones en pareja')} · {pairs.length}</summary>
  <div className="stageFields">
   {incoming.map(i=><small key={i.id}>{s('Linked to actions on','Vinculado a acciones de')} {i.name}</small>)}
   {partners.length?<button className="outline" onClick={add}>{s('Add paired action','Añadir acción en pareja')}</button>:
    <small>{s('Place a second rigged actor.','Coloca un segundo personaje con esqueleto.')}</small>}
   {p&&<>
    <div className="stageActions">{pairs.map((v,i)=><button key={i} className="stageKey" aria-pressed={i===active}
     onClick={()=>{select(i);seek((v.end+v.start)/2)}}>{i+1} · {round(v.start)} s</button>)}</div>
    <label>{s('Partner','Pareja')}<select value={p.partnerId} onChange={e=>patch({partnerId:e.target.value})}>
     {partners.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </select></label>
    <label>{s('Gesture','Gesto')}<select value={p.mode} onChange={e=>patch({mode:e.target.value})}>
     <option value="handshake">{s('Handshake','Apretón de manos')}</option>
     <option value="hug">{s('Hug','Abrazo')}</option>
    </select></label>
    {p.mode==='handshake'&&<div className="stageGrid">
     <Hand label={s('Lead hand','Mano inicial')} side={p.side} change={side=>patch({side})} s={s}/>
     <Hand label={s('Partner hand','Mano de la pareja')} side={p.otherSide} change={otherSide=>patch({otherSide})} s={s}/>
    </div>}
    <Timing value={p} {...{patch,s,Field}}/>
    <Field label={s('Approach (s)','Acercamiento (s)')} value={p.blend} change={blend=>patch({blend})}/>
    <label className="stageCheck"><input type="checkbox" checked={p.align} onChange={e=>patch({align:e.target.checked})}/>
     {s('Move both actors into reach','Acercar a ambos personajes')}
    </label>
    <div className="stageActions">
     <button className="textButton" onClick={()=>seek((p.start+p.end)/2)}>{s('Preview contact','Ver contacto')}</button>
     <button className="textButton" onClick={()=>update({pairs:pairs.filter(v=>v!==p)})}>{s('Remove action','Quitar acción')}</button>
    </div>
   </>}
  </div>
 </details>
}

export function TransferPanel({actors,action:a,patch,s,seek,Field,Vector}){
 const t=a.transfer,receivers=actors.filter(i=>i.id!==a.actorId)
 const change=values=>patch({transfer:{...t,...values}})
 const duration=a.end-a.start
 return <div className="stageFields">
  <label>{s('Second carrier','Segundo portador')}<select value={t?.actorId??''}
   onChange={e=>patch({transfer:e.target.value?defaultTransfer(e.target.value):null})}>
   <option value="">{s('One carrier','Un portador')}</option>
   {receivers.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
  </select></label>
  {t&&<>
   <small>{s('Place both actors within arm’s reach at contact.','Coloca a los personajes al alcance de los brazos durante el contacto.')}</small>
   <label>{s('Shared grip','Agarre compartido')}<select value={t.mode} onChange={e=>change({mode:e.target.value})}>
    <option value="pass">{s('Pass to partner','Entregar a la pareja')}</option>
    <option value="carry">{s('Carry together','Llevar juntos')}</option>
   </select></label>
   <Hand label={s('Receiving hand','Mano receptora')} side={t.side} change={side=>change({side})} s={s}/>
   {t.mode==='pass'&&<div className="stageGrid">
    <Field label={s('Pass at (s)','Entrega (s)')} value={a.start+duration*t.at} min={a.start+duration*.05}
     max={a.start+duration*.95} change={v=>change({at:Math.min(.95,Math.max(.05,(v-a.start)/duration))})}/>
    <Field label={s('Blend (s)','Mezcla (s)')} value={t.blend} min={.01} max={10} change={blend=>change({blend})}/>
   </div>}
   <Field label={s('Grip spacing (m)','Separación (m)')} value={t.span} max={4} change={span=>change({span})}/>
   <Vector label={s('Receiver offset (m)','Ajuste del receptor (m)')} values={t.offset} change={offset=>change({offset})}/>
   <Vector label={s('Receiver rotation (°)','Giro del receptor (°)')} values={t.rotation} step={5} change={rotation=>change({rotation})}/>
   <button className="outline" onClick={()=>seek(a.start+duration*t.at)}>{s('Preview handoff','Ver entrega')}</button>
  </>}
 </div>
}
