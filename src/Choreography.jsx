import React,{useRef,useState} from 'react'
import {usePreferences} from './preferences.jsx'
import TransformInput from './TransformInput.jsx'
import {blendAfter,clipEnd,clipLength,layers,makeTakeClip,pathAt,retainTake,takeLibrary,upsertKey} from './choreography.js'
import {CleanupPanel,BehaviorPanel,PairPanel,TransferPanel,PhysicsPanel} from './ActionPanels.jsx'
import './choreography.css'

const zero=[0,0,0]
const round=value=>Number(value.toFixed(4))
function Field({label,value,change,min=0,max,step=.05}){
 return <label>{label}<TransformInput {...{value,change,min,max,step}} display={round(value)}/></label>
}
function Vector({label,values,change,step=.05}){
 return <div>{label}<div className="vector">
  {values.map((value,i)=><label key={i}>{'XYZ'[i]}
   <TransformInput aria-label={label+' '+'XYZ'[i]} min={-10000} max={10000} {...{value,step}} display={round(value)}
    change={v=>change(values.map((n,j)=>i===j?v:n))}/>
  </label>)}
 </div></div>
}

// A drag previews locally, then commits once so Undo restores the last edit.
function ClipBar({clip,end,selected,label,choose,move}){
 const drag=useRef(null),[draft,setDraft]=useState(null)
 const start=draft??clip.start
 function preview(event){
  const info=drag.current
  if(!info||info.pointer!==event.pointerId)return
  const delta=event.clientX-info.x
  if(Math.abs(delta)<3&&!info.moved)return
  info.moved=true
  info.value=round(Math.max(0,clip.start+delta*end/info.width))
  setDraft(info.value)
 }
 return <button aria-pressed={selected} title={clip.name}
  onPointerDown={event=>{
   if(event.button!==0)return
   event.currentTarget.setPointerCapture(event.pointerId)
   drag.current={x:event.clientX,pointer:event.pointerId,width:event.currentTarget.clientWidth}
  }}
  onPointerMove={preview}
  onPointerCancel={()=>{drag.current=null;setDraft(null)}}
  onPointerUp={event=>{
   if(drag.current?.pointer!==event.pointerId)return
   if(drag.current.moved)move(drag.current.value)
   drag.current.pointer=null
   setDraft(null)
  }}
  onKeyDown={e=>{
   if(!['ArrowLeft','ArrowRight'].includes(e.key))return
   e.preventDefault()
   move(round(Math.max(0,clip.start+(e.key==='ArrowLeft'?-.05:.05))))
  }}
  onClick={event=>{if(!event.detail||!drag.current?.moved)choose()}}>
  <i style={{left:start/end*100+'%',width:clipLength(clip)/end*100+'%'}}/>
  <span>{label} · {start}–{round(start+clipLength(clip))} s</span>
 </button>
}

function Clips({item,instances,projects,update,now,seek,s}){
 const [source,setSource]=useState(''),[selected,select]=useState('')
 const library=takeLibrary(item,instances,projects)
 const take=library.find(t=>t.file.key===source)??library[0]
 const clips=item.performance?.clips??[]
 const end=Math.max(0,...clips.map(clipEnd))
 const labels=[s('Full rig','Todo'),s('Body','Cuerpo'),s('Face','Cara'),s('Hands','Manos')]
 const index=Math.max(0,clips.findIndex(c=>c.id===selected)),clip=clips[index]
 const patch=values=>update({clips:clips.map((c,i)=>index===i?{...c,...values}:c)})
 function add(start){
  const next=makeTakeClip(take.file,take.duration,start)
  update({clips:[...clips,next]})
  select(next.id)
 }
 function reorder(){
  const next=[...clips]
  next.splice(index-1,2,clip,clips[index-1])
  update({clips:next})
 }
 return <details>
  <summary>{s('Animation layers','Capas de animación')} · {clips.length}</summary>
  <div className="stageFields">
   {take?<><label>{s('Saved take','Toma guardada')}
    <select value={take.file.key} onChange={e=>setSource(e.target.value)}>
     {library.map((t,i)=><option key={t.file.key} value={t.file.key}>{i+1} · {t.name} · {round(t.duration)} s</option>)}
    </select>
   </label>
   <div className="stageActions">
    <button className="outline" onClick={()=>add(now())}>{s('Layer here','Añadir aquí')}</button>
    <button className="outline" onClick={()=>add(Math.max(end,(item.motion?.startSeconds??0)+(item.motion?.duration??0)))}>{s('Append','Al final')}</button>
   </div>
   {item.motion&&!clips.some(c=>c.file.key===item.project.files[0]?.key)&&
    <button className="textButton" onClick={()=>update(retainTake(item))}>{s('Keep this take before replacing','Guardar antes de reemplazar')}</button>}
   <small>{s('Use takes from the same rig. Later layers override earlier ones. Audio stays with the base take.',
    'Usa tomas del mismo esqueleto. Las últimas capas tienen prioridad. El audio sigue a la toma base.')}</small></>:
    <small>{s('Capture a take or add a rigged walk to begin.','Graba una toma o añade una caminata con esqueleto para empezar.')}</small>}
   {clip&&<>
    <div className="stageTracks" role="group" aria-label={s('Clip timeline','Línea de tiempo')}>
     <div><span>0 s</span><span>{round(end)} s</span></div>
     {clips.map((c,i)=><ClipBar key={c.id} clip={c} end={end} selected={i===index}
      label={i+1+' · '+labels[layers.indexOf(c.layer)]} choose={()=>{select(c.id);seek(c.start)}}
      move={start=>{select(c.id);update({clips:clips.map(k=>k===c?{...k,start}:k)});seek(start)}}/>)}
    </div>
    <small>{s('Drag a clip or use ← → to move it.','Arrastra un clip o usa ← → para moverlo.')}</small>
    <strong>{clip.name}</strong>
    <div className="stageGrid">
     <label>{s('Layer','Capa')}<select value={clip.layer} onChange={e=>patch({layer:e.target.value})}>
      {layers.map((layer,i)=><option key={layer} value={layer}>{labels[i]}</option>)}
     </select></label>
     <Field label={s('Weight','Peso')} value={clip.weight} max={1} change={weight=>patch({weight})}/>
     <Field label={s('Start (s)','Inicio (s)')} value={clip.start} change={start=>patch({start})}/>
     <Field label={s('Speed ×','Velocidad ×')} value={clip.rate} min={.05} max={8} change={rate=>patch({rate})}/>
     <Field label={s('Trim in (s)','Entrada (s)')} value={clip.in} max={Math.max(0,clip.out-.001)} change={v=>patch({in:v})}/>
     <Field label={s('Trim out (s)','Salida (s)')} value={clip.out} min={Math.min(clip.duration,clip.in+.001)} max={clip.duration} change={v=>patch({out:v})}/>
     <Field label={s('Fade in (s)','Fundido inicial (s)')} value={clip.fadeIn} change={fadeIn=>patch({fadeIn})}/>
     <Field label={s('Fade out (s)','Fundido final (s)')} value={clip.fadeOut} change={fadeOut=>patch({fadeOut})}/>
    </div>
    <div className="stageActions">
     {index>0&&<>
      <button className="textButton" onClick={()=>patch(blendAfter(clips[index-1],clip))}>{s('Blend with previous','Mezclar con anterior')}</button>
      <button className="textButton" onClick={reorder}>{s('Move up','Subir')}</button>
     </>}
     <button className="textButton" onClick={()=>patch({start:now()})}>{s('Start here','Iniciar aquí')}</button>
     <button className="textButton" onClick={()=>update({clips:clips.filter(c=>c!==clip)})}>{s('Remove clip','Quitar clip')}</button>
    </div>
   </>}
  </div>
 </details>
}

function Keys({item,controls,update,now,seek,s,pose=false}){
 const field=pose?'poses':'path',keys=item.performance?.[field]??[]
 const [bones,read]=useState([]),[joint,setJoint]=useState(''),[index,select]=useState(0)
 const current=Math.min(index,keys.length-1),key=keys[current]
 function loadBones(){
  const names=new Set()
  controls.current?.getModels(item.id)?.traverse(node=>{if(node.isBone&&node.name)names.add(node.name)})
  read([...names].sort())
 }
 const bone=bones.includes(joint)?joint:bones.find(n=>/head$/i.test(n))??bones[0]
 function write(next,index){
  const list=upsertKey(keys,next,index)
  update({[field]:list})
  select(list.indexOf(next))
 }
 const patch=change=>write({...key,...change},current)
 function add(time,step=false){
  if(pose){
   const previous=keys.filter(k=>k.joint===bone&&k.time<=time).at(-1)
   write({joint:bone,time,rotation:previous?.rotation??zero})
  }else{
   const offset=pathAt(keys,time)
   if(step){
    const yaw=(offset.yaw+item.rotation[1])*Math.PI/180
    const body=item.project.files.find(f=>f.enabled&&f.kind==='Body')
    const stride=1.22*(body?.bodySettings?.height??1.78)/1.78*(body?.scale??1)*item.scale
    offset.position[0]+=stride*Math.sin(yaw)
    offset.position[2]+=stride*Math.cos(yaw)
   }
   write({...offset,time})
  }
 }
 return <details onToggle={e=>{if(pose&&e.currentTarget.open)loadBones()}}>
  <summary>{pose?s('Pose keys','Claves de pose'):s('Path & foot contact','Trayectoria y pisada')} · {keys.length}</summary>
  <div className="stageFields">
   {pose?<>{bone?<label>{s('Joint','Articulación')}<select value={bone} onChange={e=>setJoint(e.target.value)}>
    {bones.map(n=><option key={n}>{n}</option>)}
   </select></label>:<><small>{s('Load a rigged character or record a take first.','Carga un personaje con esqueleto o graba una toma.')}</small>
    <button className="textButton" onClick={loadBones}>{s('Find joints','Buscar articulaciones')}</button></>}
   </>:<small>{s('Offsets start at the placement. A full turn is 360°.','Los desplazamientos parten de la posición inicial. Una vuelta son 360°.')}</small>}
   <div className="stageActions">
    <button className="outline" disabled={pose&&!bone} onClick={()=>add(now())}>{s('Key here','Clave aquí')}</button>
    {pose?<button className="outline" disabled={!bone} onClick={()=>add(round(Math.max(now(),keys.at(-1)?.time??0)+1))}>+ 1 s</button>:
     <button className="outline" onClick={()=>add(round(Math.max(now(),keys.at(-1)?.time??0)+1.1),true)}>{s('Step forward','Avanzar')}</button>}
   </div>
   {!!keys.length&&<div className="stageActions">
    {keys.map((k,i)=><button className="stageKey" key={i} aria-pressed={current===i}
     onClick={()=>{select(i);seek(k.time);if(pose)setJoint(k.joint)}}>{k.joint} {round(k.time)} s</button>)}
   </div>}
   {key&&<>
    <div className="stageGrid">
     <Field label={s('Time (s)','Tiempo (s)')} value={key.time} change={time=>patch({time})}/>
     {pose?<strong>{key.joint}</strong>:<Field label={s('Turn (°)','Giro (°)')} step={5} min={-10000} max={10000} value={key.yaw} change={yaw=>patch({yaw})}/>}
    </div>
    {pose?<Vector label={s('Local rotation (°)','Rotación local (°)')} values={key.rotation} step={5} change={rotation=>patch({rotation})}/>:
     <Vector label={s('Offset (m)','Desplazamiento (m)')} values={key.position} change={position=>patch({position})}/>}
    <div className="stageActions">
     <button className="textButton" onClick={()=>seek(key.time)}>{s('Go to key','Ir a clave')}</button>
     <button className="textButton" onClick={()=>update({[field]:keys.filter(k=>k!==key)})}>{s('Delete key','Borrar clave')}</button>
    </div>
   </>}
   {!pose&&<>
    <label className="stageCheck"><input type="checkbox" checked={!!item.performance?.ground}
     onChange={e=>update({ground:e.target.checked})}/>{s('Follow terrain · Foot IK','Seguir terreno · IK de pies')}</label>
    {item.performance?.ground&&<Field label={s('Ankle clearance (m)','Altura del tobillo (m)')} step={.01}
     value={item.performance.ankleHeight??.09} max={10} change={ankleHeight=>update({ankleHeight})}/>}
   </>}
  </div>
 </details>
}

function Interaction({item,instances,now,edit,seek,s,controls}){
 const actors=instances.filter(i=>!['object','environment'].includes(i.project.mode))
 const [problem,warn]=useState('')
 const a=item.attachment
 const patch=values=>{
  const next={...a,...values}
  if(next.transfer?.actorId===next.actorId||next.mode!=='hand')delete next.transfer
  edit({attachment:next})
 }
 async function grip(){
  const {captureGrip,readRig}=await import('./choreographyRig.js')
  const models=controls.current?.getModels(a.actorId)
  const hand=models&&readRig(models).find(a.side+'Hand')
  if(!hand)return warn(s('Load an actor with a rigged hand.','Carga un personaje con una mano articulada.'))
  warn('')
  const start=now()
  patch({...captureGrip(hand,item),start,end:round(start+a.end-a.start)})
 }
 function choose(mode){
  warn('')
  if(!mode)return edit({attachment:null})
  const start=now()
  patch({mode,start,end:round(start+2),actorId:mode==='door'?'':actors[0]?.id,
   side:'Right',offset:zero,rotation:zero,pivot:zero,angle:90,blend:.2})
 }
 return <details>
  <summary>{s('Prop interaction','Interacción con objeto')}</summary>
  <div className="stageFields">
   <label>{s('Action','Acción')}<select value={a?.mode??''} onChange={e=>choose(e.target.value)}>
    <option value="">{s('None','Ninguna')}</option>
    <option value="hand" disabled={!actors.length}>{s('Pick up & release','Recoger y soltar')}</option>
    <option value="reach" disabled={!actors.length}>{s('Reach · Hand IK','Alcanzar · IK de mano')}</option>
    <option value="door">{s('Open door','Abrir puerta')}</option>
   </select></label>
   {!actors.length&&<small>{s('Place a rigged actor for hand actions.','Coloca un personaje con esqueleto para acciones de mano.')}</small>}
   {a&&<>
    <label>{s('Actor','Personaje')}<select value={a.actorId} onChange={e=>patch({actorId:e.target.value})}>
     {a.mode==='door'&&<option value="">{s('Door only','Solo puerta')}</option>}
     {actors.map(actor=><option key={actor.id} value={actor.id}>{actor.name}</option>)}
    </select></label>
    {a.actorId&&<label>{s('Hand','Mano')}<select value={a.side} onChange={e=>patch({side:e.target.value})}>
     <option value="Left">{s('Left','Izquierda')}</option><option value="Right">{s('Right','Derecha')}</option>
    </select></label>}
    <div className="stageGrid">
     <Field label={s('Start (s)','Inicio (s)')} value={a.start} max={a.end-.001} change={start=>patch({start})}/>
     <Field label={a.mode==='hand'?s('Release (s)','Soltar (s)'):s('End (s)','Fin (s)')} min={a.start+.001} value={a.end} change={end=>patch({end})}/>
    </div>
    <div className="stageActions">
     <button className="textButton" onClick={()=>seek(a.start)}>{s('Go to start','Ir al inicio')}</button>
     <button className="textButton" onClick={()=>seek(a.end)}>{s('Go to end','Ir al final')}</button>
    </div>
    {a.mode==='door'&&<>
     <Vector label={s('Local hinge (m)','Bisagra local (m)')} values={a.pivot} change={pivot=>patch({pivot})}/>
     <Field label={s('Swing (°)','Apertura (°)')} min={-10000} max={10000} step={5} value={a.angle} change={angle=>patch({angle})}/>
    </>}
    {a.actorId&&<Vector label={a.mode==='hand'?s('Grip offset (m)','Agarre (m)'):s('Local target (m)','Objetivo local (m)')}
     values={a.offset} change={offset=>patch({offset})}/>}
    {a.mode==='hand'?<>
     <Vector label={s('Grip rotation (°)','Giro de agarre (°)')} values={a.rotation} step={5} change={rotation=>patch({rotation})}/>
     <button className="outline" onClick={grip}>{s('Match placed grip here','Ajustar agarre aquí')}</button>
     {problem&&<small role="alert">{problem}</small>}
     <small>{s('Match starts the grip at the playhead and keeps the placed position and angle.',
      'El ajuste inicia el agarre en el tiempo actual y conserva la posición y el ángulo originales.')}</small>
     <small>{s('The prop stays where the hand releases it.','El objeto queda donde se suelta.')}</small>
     <TransferPanel {...{actors,action:a,patch,s,seek,Field,Vector}}/>
    </>:a.actorId&&<Field label={s('Reach blend (s)','Transición (s)')} value={a.blend} change={blend=>patch({blend})}/>}
   </>}
  </div>
 </details>
}

export default function Choreography({item,instances,projects=[],controls,edit,seek}){
 const {language}=usePreferences()
 if(item.project.mode==='environment')return null
 const s=(en,es)=>language==='es'?es:en
 const update=patch=>edit({performance:{...item.performance,...patch}})
 const now=()=>round(controls.current?.time()??0)
 const props={item,instances,projects,controls,now,seek,s,update,Field,Vector}
 return <div className="choreography">
  {item.project.mode==='object'?<Interaction {...props} edit={edit}/>:<>
   <Clips {...props}/>
   <Keys {...props} pose/>
   <Keys {...props}/>
   <PhysicsPanel {...props}/>
   <CleanupPanel {...props}/>
   <BehaviorPanel {...props}/>
   <PairPanel {...props}/>
  </>}
 </div>
}
