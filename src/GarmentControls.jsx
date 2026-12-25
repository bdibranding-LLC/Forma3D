import React from 'react'
import {fabricChoices,layerChoices,designDefaults} from './garmentOptions.js'
import './bodyDetail.css'

export default function GarmentControls({value,onChange,s,local=false,children}){
 const design=value||designDefaults
 const patch=changes=>onChange({...design,...changes})
 function slider(key,label,min,max){
  const n=Math.round(design[key]*100)
  return <label className="bodySlider"><span className="row">{label}<output>{n}%</output></span>
   <input type="range" aria-label={label} value={n} min={min} max={max} onChange={e=>patch({[key]:+e.target.value/100})}/>
  </label>
 }
 return <details className="designControls">
  <summary>{s('Garment designer','Diseñador de prendas')}</summary>
  {slider('length',s('Garment length','Largo de prenda'),local?91:65,local?123:140)}
  {slider('fit',s('Fit width','Ancho de prenda'),local?98:80,130)}
  <label>{s('Layer','Capa')}
   <select aria-label={s('Layer','Capa')} value={design.layer} onChange={e=>patch({layer:e.target.value})}>
    {Object.entries(layerChoices).map(([k,[en,es]])=><option key={k} value={k}>{s(en,es)}</option>)}
   </select>
  </label>
  <small>{local?s('Middle and outer layers add a visible undershirt and extra room.',
   'Las capas intermedia y exterior añaden una camiseta interior y holgura.'):
   s('Outer layers leave more room for clothes underneath.','Las capas exteriores dejan espacio para otras prendas.')}</small>
  <label>{s('Fabric','Tejido')}
   <select aria-label={s('Fabric','Tejido')} value={design.fabric} onChange={e=>patch({fabric:e.target.value,roughness:fabricChoices[e.target.value][2]})}>
    {Object.entries(fabricChoices).map(([k,[en,es]])=><option key={k} value={k}>{s(en,es)}</option>)}
   </select>
  </label>
  {slider('roughness',s('Fabric roughness','Rugosidad del tejido'),5,100)}
  <button className="textButton" disabled={!value} onClick={()=>onChange(undefined)}>{s('Reset garment','Restablecer prenda')}</button>
  {children}
 </details>
}
