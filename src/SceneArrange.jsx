import React,{useEffect,useState} from 'react'
import {ChevronDown,Copy,Magnet,Ruler} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {duplicatePattern,originDistance,sceneLimit,visibleInstances} from './sceneModel.js'

function useLabel(){
 const {language}=usePreferences()
 return (en,es)=>language==='es'?es:en
}

export function SurfaceGuide({cancel}){
 const s=useLabel()
 return <div className="float surfaceGuide">
  <span role="status">{s('Click the top of another object. The green outline previews placement.','Haz clic sobre otro objeto. El contorno verde indica la posición.')}</span>
  <button onClick={cancel}>{s('Cancel','Cancelar')}</button>
 </div>
}

export function Snapping({canPlace,ready,snapping,setSnapping,surface,toggleSurface,group=false}){
 const s=useLabel()
 const steps=[
  ['position',s('Grid step','Paso de cuadrícula'),[.01,.05,.1,.25,.5,1],' m'],
  ['rotation',s('Rotation step','Paso de rotación'),[1,5,10,15,30,45,90],'°']
 ].filter(([key])=>!group||key==='position')
 return <details>
  <summary><Magnet/>{s('Snapping','Ajuste')}
   <small>{steps.filter(([key])=>snapping[key]).map(([key,,,unit])=>snapping[key]+unit).join(' · ')}</small>
   <ChevronDown/>
  </summary>
  <div className="arrangeFields">
   {steps.map(([key,label,values,unit])=><label key={key}>{label}
    <select value={snapping[key]} onChange={e=>setSnapping({...snapping,[key]:Number(e.target.value)})}>
     <option value={0}>{s('Off','Desactivado')}</option>
     {values.map(step=><option key={step} value={step}>{step}{unit}</option>)}
    </select>
   </label>)}
   {!group&&<button className="outline" disabled={!ready||!canPlace} aria-pressed={surface} onClick={toggleSurface}>
    {s('Snap to surface','Ajustar a superficie')}
   </button>}
   {!group&&!canPlace&&<small>{s('Show the selected item and another object to snap to it.','Muestra el elemento seleccionado y otro objeto para usar el ajuste.')}</small>}
  </div>
 </details>
}

const anchors={
 x:[['Left','Izquierda'],['Center','Centro'],['Right','Derecha']],
 y:[['Bottom','Base'],['Center','Centro'],['Top','Arriba']],
 z:[['Back','Fondo'],['Center','Centro'],['Front','Frente']]
}

function Align({item,others,controls,notify,ready}){
 const s=useLabel()
 const [axis,setAxis]=useState('x'),[target,setTarget]=useState('')
 const [open,setOpen]=useState(false)
 const reference=others.find(i=>i.id===target)??others[0]
 const measureId=open&&ready&&item.enabled&&reference?.id
 useEffect(()=>{
  const editor=controls.current
  if(!measureId||!editor)return
  editor.measure(measureId)
  return ()=>editor.measure(null)
 },[controls,measureId])
 function align(edge){
  if(!controls.current?.align(item.id,reference.id,axis,edge))
   notify(s('Unable to align these items. Check the geometry and scene limits.','Comprueba la geometría y los límites de la escena.'))
 }
 return <details onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><Ruler/>{s('Align & measure','Alinear y medir')}<ChevronDown/></summary>
  {reference&&item.enabled?<div className="arrangeFields">
   <label>{s('Reference','Referencia')}
    <select value={reference.id} onChange={e=>setTarget(e.target.value)}>
     {others.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </select>
   </label>
   <label>{s('Align axis','Eje de alineación')}
    <select value={axis} onChange={e=>setAxis(e.target.value)}>
     {Object.keys(anchors).map(key=><option key={key} value={key}>{key.toUpperCase()}</option>)}
    </select>
   </label>
   <div className="alignActions">{['min','center','max'].map((edge,i)=>
    <button key={edge} disabled={!ready} onClick={()=>align(edge)}>{s(...anchors[axis][i])}</button>)}
   </div>
   <output>{s('Origin distance','Distancia entre orígenes')} <strong>{originDistance(item,reference).toFixed(3)} m</strong></output>
  </div>:<small>{s('Show two items to align or measure.','Muestra dos elementos para alinear o medir.')}</small>}
 </details>
}

function Pattern({p,item,update,disabled,notify}){
 const s=useLabel()
 const room=sceneLimit-p.instances.length
 const [kind,setKind]=useState('row'),[axis,setAxis]=useState('x')
 const [count,setCount]=useState(String(Math.min(3,room)||1)),[spacing,setSpacing]=useState('1')
 const row=kind==='row'
 const valid=Number.isInteger(+count)&&+count>0&&+count<=room&&Math.abs(+spacing)>=.001&&
  Math.abs(+spacing)<=20000&&(row||+spacing>0)
 function create(){
  try{update(duplicatePattern(p,item.id,{kind,axis,count:+count,spacing:+spacing}))}
  catch{notify(s('Copies would exceed the scene limits. Reduce the count or spacing.','Las copias superarían los límites. Reduce la cantidad o la distancia.'))}
 }
 return <details>
  <summary><Copy/>{s('Duplicate pattern','Duplicar en patrón')}<ChevronDown/></summary>
  <div className="arrangeFields">
   <label>{s('Pattern','Patrón')}
    <select value={kind} onChange={e=>setKind(e.target.value)}>
     <option value="row">{s('Row','Fila')}</option>
     <option value="circle">{s('Circle','Círculo')}</option>
    </select>
   </label>
   {row?<label>{s('Row axis','Eje de fila')}
    <select value={axis} onChange={e=>setAxis(e.target.value)}>
     {Object.keys(anchors).map(key=><option key={key} value={key}>{key.toUpperCase()}</option>)}
    </select>
   </label>:<small className="circleNote">{s('Around the selection on XZ','Alrededor de la selección en XZ')}</small>}
   <label>{s('Copies','Copias')}<input type="number" min="1" max={room} value={count} onChange={e=>setCount(e.target.value)}/></label>
   <label>{row?s('Spacing (m)','Separación (m)'):s('Radius (m)','Radio (m)')}
    <input type="number" min={row?-20000:.001} max="20000" step="any" value={spacing} onChange={e=>setSpacing(e.target.value)}/>
   </label>
   {!valid&&<small>{+count>room?s('Available spaces','Espacios disponibles')+' '+room:
    s('Enter whole copies and a nonzero distance of at least 0.001 m.','Usa copias enteras y una distancia de al menos 0,001 m.')}</small>}
   <button className="outline" disabled={disabled||!valid} onClick={create}>{s('Create copies','Crear copias')}</button>
  </div>
 </details>
}

export default function SceneArrange({p,item,controls,update,disabled,notify,arrange}){
 const others=visibleInstances(p).filter(i=>i.id!==item.id)
 const canPlace=item.enabled&&others.some(i=>i.project.mode==='object')
 return <div className="sceneArrange">
  <Snapping {...arrange} canPlace={canPlace}/>
  <Align {...{item,others,controls,notify}} ready={arrange.ready}/>
  <Pattern {...{p,item,update,disabled,notify}}/>
 </div>
}
