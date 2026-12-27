import {translator} from './locale.js'
import React,{useEffect,useState} from 'react'
import {ChevronDown,Copy,Magnet,Ruler} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {duplicatePattern,originDistance,sceneLimit,visibleInstances} from './sceneModel.js'

function useLabel(){
 return translator(usePreferences().language)
}

export function SurfaceGuide({cancel}){
 const s=useLabel()
 return <div className="float surfaceGuide">
  <span role="status">{s('Click the top of another object. The green outline previews placement.')}</span>
  <button onClick={cancel}>{s('Cancel')}</button>
 </div>
}

export function Snapping({canPlace,ready,snapping,setSnapping,surface,toggleSurface,group=false}){
 const s=useLabel()
 const steps=[
  ['position',s('Grid step'),[.01,.05,.1,.25,.5,1],' m'],
  ['rotation',s('Rotation step'),[1,5,10,15,30,45,90],'°']
 ].filter(([key])=>!group||key==='position')
 return <details>
  <summary><Magnet/>{s('Snapping')}
   <small>{steps.filter(([key])=>snapping[key]).map(([key,,,unit])=>snapping[key]+unit).join(' · ')}</small>
   <ChevronDown/>
  </summary>
  <div className="arrangeFields">
   {steps.map(([key,label,values,unit])=><label key={key}>{label}
    <select value={snapping[key]} onChange={e=>setSnapping({...snapping,[key]:Number(e.target.value)})}>
     <option value={0}>{s('Off##masculine')}</option>
     {values.map(step=><option key={step} value={step}>{step}{unit}</option>)}
    </select>
   </label>)}
   {!group&&<button className="outline" disabled={!ready||!canPlace} aria-pressed={surface} onClick={toggleSurface}>
    {s('Snap to surface')}
   </button>}
   {!group&&!canPlace&&<small>{s('Show the selected item and another object to snap to it.')}</small>}
  </div>
 </details>
}

const anchors={
 x:[['Left'],['Center'],['Right']],
 y:[['Bottom'],['Center'],['Top##edge']],
 z:[['Back##edge'],['Center'],['Front']]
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
   notify(s('Unable to align these items. Check the geometry and scene limits.'))
 }
 return <details onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary><Ruler/>{s('Align & measure')}<ChevronDown/></summary>
  {reference&&item.enabled?<div className="arrangeFields">
   <label>{s('Reference')}
    <select value={reference.id} onChange={e=>setTarget(e.target.value)}>
     {others.map(i=><option key={i.id} value={i.id}>{i.name}</option>)}
    </select>
   </label>
   <label>{s('Align axis')}
    <select value={axis} onChange={e=>setAxis(e.target.value)}>
     {Object.keys(anchors).map(key=><option key={key} value={key}>{key.toUpperCase()}</option>)}
    </select>
   </label>
   <div className="alignActions">{['min','center','max'].map((edge,i)=>
    <button key={edge} disabled={!ready} onClick={()=>align(edge)}>{s(...anchors[axis][i])}</button>)}
   </div>
   <output>{s('Origin distance')} <strong>{originDistance(item,reference).toFixed(3)} m</strong></output>
  </div>:<small>{s('Show two items to align or measure.')}</small>}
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
  catch{notify(s('Copies would exceed the scene limits. Reduce the count or spacing.'))}
 }
 return <details>
  <summary><Copy/>{s('Duplicate pattern')}<ChevronDown/></summary>
  <div className="arrangeFields">
   <label>{s('Pattern')}
    <select value={kind} onChange={e=>setKind(e.target.value)}>
     <option value="row">{s('Row')}</option>
     <option value="circle">{s('Circle')}</option>
    </select>
   </label>
   {row?<label>{s('Row axis')}
    <select value={axis} onChange={e=>setAxis(e.target.value)}>
     {Object.keys(anchors).map(key=><option key={key} value={key}>{key.toUpperCase()}</option>)}
    </select>
   </label>:<small className="circleNote">{s('Around the selection on XZ')}</small>}
   <label>{s('Copies')}<input type="number" min="1" max={room} value={count} onChange={e=>setCount(e.target.value)}/></label>
   <label>{row?s('Spacing (m)'):s('Radius (m)')}
    <input type="number" min={row?-20000:.001} max="20000" step="any" value={spacing} onChange={e=>setSpacing(e.target.value)}/>
   </label>
   {!valid&&<small>{+count>room?s('Available spaces')+' '+room:
    s('Enter whole copies and a nonzero distance of at least 0.001 m.')}</small>}
   <button className="outline" disabled={disabled||!valid} onClick={create}>{s('Create copies')}</button>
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
