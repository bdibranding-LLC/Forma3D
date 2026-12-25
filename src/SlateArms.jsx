import React,{useRef,useState} from 'react'
import {armLimits,armPresets,handGestures,armFields,wristFields,fingerFields,samplePose,setPose,poseFrames} from './slatePoses.js'

function PoseKeys({hand,pose,save,pick,clock,s,gestures}){
 const [time,type]=useState('2')
 const active=pose.frame??0
 const keys=hand.keys??[]
 const at=seconds=>Math.round(seconds*60)%poseFrames
 function add(frame){
  if(frame>0&&!keys.some(k=>k.frame===frame))save(setPose(hand,frame,samplePose(hand,frame)))
  pick(frame)
 }
 return <details className="slateKeys">
  <summary>{s('Pose keys','Claves de pose')} · {1+keys.length}</summary>
  <small>{s('The first pose returns at 8 s. Select a key to change it.','La primera pose se repite a los 8 s. Elige una clave para editarla.')}</small>
  <div className="poseTimes">
   {[0,...keys.map(p=>p.frame)].map(frame=><button type="button" key={frame} aria-pressed={active===frame}
    onClick={()=>pick(frame)}>{(frame/60).toFixed(2)} s</button>)}
  </div>
  {clock&&<button type="button" className="outline full" onClick={()=>add(at(clock.time()))}>
   {s('Add at playhead','Añadir en el cursor')}</button>}
  <div className="poseTime">
   <label>{s('Time (s)','Tiempo (s)')}
    <input type="number" min="0" max="7.98" step=".01" value={time} onChange={e=>type(e.target.value)}/>
   </label>
   <button type="button" className="outline" disabled={time===''||!(Number(time)>=0&&Number(time)<=7.98)}
    onClick={()=>add(at(Number(time)))}>{s('Add key','Añadir clave')}</button>
  </div>
  <label>{s('Fill selected key','Rellenar clave')}
   <select value="" onChange={e=>{
    save(setPose(hand,active,armPresets[e.target.value]))
    pick(active)
   }}>
    <option value="" disabled>{s('Copy a pose…','Copiar una pose…')}</option>
    {Object.keys(armPresets).map(key=><option key={key} value={key}>{gestures[key]}</option>)}
   </select>
  </label>
  {active>0&&<button type="button" className="textButton" onClick={()=>{
   const prev=keys.filter(k=>k.frame<active).at(-1)
   save(setPose(hand,active,null))
   pick(prev?.frame??0)
  }}>{s('Delete key','Eliminar clave')}</button>}
 </details>
}

export default function ArmControls({value,change,s,clock,header,children}){
 const [side,select]=useState('Right')
 const custom=useRef({})
 const [frames,edit]=useState({})
 const hand=value.hands?.[side]??{gesture:'auto'}
 const pose=hand.keys?.find(k=>k.frame===frames[side])??hand
 const frame=pose.frame??0
 function pick(t){
  edit(prev=>({...prev,[side]:t}))
  clock?.seek(t/60)
 }
 const sides={Right:s('Right','Derecha'),Left:s('Left','Izquierda')}
 const gestures={auto:s('Automatic','Automático'),rest:s('Relaxed','En reposo'),wave:s('Wave','Saludar'),
  palm:s('Palm up','Palma arriba'),point:s('Point','Señalar'),fist:s('Fist','Puño'),custom:s('Custom pose','Pose manual')}
 const controls={reach:s('Forward','Hacia delante'),lift:s('Out to side','Hacia el lado'),
  swivel:s('Shoulder turn','Giro de hombro'),bend:s('Elbow bend','Flexión del codo'),
  turn:s('Palm turn','Giro de la palma'),wrist:s('Wrist bend','Flexión de muñeca'),tilt:s('Wrist tilt','Inclinación de muñeca'),
  spread:s('Spread','Separación'),thumb:s('Thumb','Pulgar'),index:s('Index','Índice'),
  middle:s('Middle','Medio'),ring:s('Ring','Anular'),pinky:s('Little','Meñique')}
 function set(next){
  if(hand.gesture==='custom')custom.current[side]=hand
  const {hands,...rest}=value
  const pair={...hands,[side]:next}
  if(next.gesture==='auto')delete pair[side]
  change(Object.keys(pair).length?{...rest,hands:pair}:rest)
 }
 function choose(gesture){
  if(gesture!=='custom')return set({gesture})
  const pose=custom.current[side]??armPresets[hand.gesture]??armPresets.rest
  set({...pose,gesture})
 }
 function adjust(values){
  set(setPose(hand,frame,{...pose,...values}))
  if(hand.keys?.length)clock?.seek(frame/60)
 }
 function slider(key){
  const [min,max]=armLimits[key],angle=pose[key]??0
  return <label key={key}>
   <span>{controls[key]}</span><output>{Math.round(angle)}{max===100&&min===0?'%':'°'}</output>
   <input type="range" min={min} max={max} value={angle} step="any"
    aria-label={sides[side]+' · '+controls[key]} onChange={e=>adjust({[key]:Math.round(Number(e.target.value))})}/>
  </label>
 }
 return <details className="slateArms">
  <summary>{s('Arms and fingers','Brazos y dedos')}</summary>
  {header}
  <div className="slateSide" role="group" aria-label={s('Arm to edit','Brazo para editar')}>
   {Object.entries(sides).map(([key,label])=><button type="button" key={key}
    aria-pressed={side===key} onClick={()=>select(key)}>
    <span>{label}</span><small>{gestures[value.hands?.[key]?.gesture??'auto']}</small>
   </button>)}
  </div>
  <label>{s('Gesture','Gesto')}
   <select value={hand.gesture} onChange={e=>choose(e.target.value)}>
    {handGestures.map(g=><option key={g} value={g}>{gestures[g]}</option>)}
   </select>
  </label>
  {hand.gesture==='custom'?<>
   <label>{s('Control','Control')}
    <select value={hand.part??'both'} onChange={e=>{
     const next={...hand,part:e.target.value}
     if(next.part==='both')delete next.part
     set(next)
    }}>
     <option value="both">{s('Arm and fingers','Brazo y dedos')}</option>
     <option value="hand">{s('Wrist and fingers','Muñeca y dedos')}</option>
     <option value="wrist">{s('Wrist only','Solo muñeca')}</option>
     <option value="fingers">{s('Fingers only','Solo dedos')}</option>
     <option value="arm">{s('Arm only','Solo brazo')}</option>
    </select>
   </label>
   <PoseKeys key={side} {...{hand,pose,clock,pick,s,gestures}} save={set}/>
   {hand.keys?.length>0&&<small>{s('Editing pose at ','Editando pose en ')}{(frame/60).toFixed(2)} s</small>}
   {hand.part!=='fingers'&&<div className="slateAdjust">{(hand.part==='hand'||hand.part==='wrist'?wristFields:armFields).map(slider)}</div>}
   {hand.part!=='arm'&&hand.part!=='wrist'&&<>
    <strong>{s('Finger curl','Flexión de los dedos')}</strong>
    <div className="slateAdjust">{fingerFields.map(slider)}</div>
   </>}
   <button type="button" className="textButton" onClick={()=>adjust(armPresets.rest)}>
    {s('Reset this pose','Restablecer esta pose')}</button>
  </>:<small>{s('Choose Custom pose to adjust the arm, wrist and each finger.',
   'Elige Pose manual para ajustar el brazo, la muñeca y cada dedo.')}</small>}
  {children}
 </details>
}
