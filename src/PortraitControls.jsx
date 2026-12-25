import React,{useState} from 'react'
import {Dices,ScanFace,Undo2} from 'lucide-react'
import {complexionDefaults,noseShapes,noseDefaults,newPattern,variedNose,featureDefaults,variedFeatures} from './portraitOptions.js'

const nasalControls={
 bridge:['Bridge height','Altura del puente'],width:['Bridge width','Ancho del puente'],
 curve:['Profile curve','Curvatura del perfil'],projection:['Projection','Proyección'],
 tip:['Tip fullness','Volumen de la punta'],rotation:['Tip tilt','Inclinación de la punta'],
 wings:['Nose width at base','Ancho de la base'],nostrils:['Nostril size','Tamaño de las fosas'],
 flare:['Nostril flare','Apertura de las aletas'],septum:['Columella length','Longitud de la columela']
}
const proportions={
 opening:['Eye opening','Apertura ocular'],tilt:['Eye tilt','Inclinación de ojos'],
 fold:['Lid crease','Pliegue del párpado'],arch:['Brow arch','Arco de las cejas'],
 upper:['Upper lip','Labio superior'],lower:['Lower lip','Labio inferior'],
 bow:['Cupid’s bow','Arco de Cupido'],volume:['Lip projection','Proyección labial']
}
const shapes={balanced:['Balanced','Equilibrada'],soft:['Soft','Suave'],arched:['Arched','Aguileña'],
 broad:['Broad','Ancha'],narrow:['Narrow','Estrecha']}
const complexionControls={
 undertone:['Undertone','Subtono'],variation:['Color variation','Variación de color'],
 flush:['Cheek and nose flush','Rubor en mejillas y nariz'],pores:['Pore depth','Profundidad de los poros'],
 poreSize:['Pore size','Tamaño de los poros'],sheen:['Surface shine','Brillo de la piel']
}
const surfaces={
 soft:[['Smooth','Lisa'],.34,.33,.34,.34],
 natural:[['Natural','Natural'],.56,.63,.5,.42],
 textured:[['Textured','Con textura'],.69,.86,.73,.46]
}
const presets=Object.fromEntries(Object.entries(surfaces).map(([key,[,variation,pores,poreSize,sheen]])=>
 [key,{variation,pores,poreSize,sheen}]))
function slider(s,labels,key,data,onChange,nasal){
 const signed=nasal||key==='undertone',label=s(...labels[key])
 const value=Math.round(100*data[key])
 const text=key==='undertone'?(value===0?s('Neutral','Neutro'):
  (value<0?s('Rose','Rosado'):s('Golden','Dorado'))+' '+Math.abs(value)+'%'):
  (value>0&&signed?'+':'')+value+'%'
 return <label className="bodySlider" key={key}>
  <span className="row">{label}<output>{text}</output></span>
  <input type="range" aria-label={label} aria-valuetext={text} min={signed?-100:0} max="100" step="1"
   value={value} onChange={e=>onChange({...data,[key]:Number(e.target.value)/100})}/>
 </label>
}

export function FaceProportions({s,value,onChange,focus}){
 const [undo,remember]=useState(null)
 return <details className="designControls faceProportions">
  <summary>{s('Eye and lip shape','Forma de ojos y labios')}</summary>
  {!value?<button className="outline" onClick={()=>onChange({...featureDefaults})}>
   {s('Enable eye and lip shaping','Activar forma de ojos y labios')}</button>:<>
   <div className="portraitFields">
    <div className="portraitAdjust">
     {Object.keys(proportions).map(key=>slider(s,proportions,key,value,onChange,true))}
    </div>
   </div>
   <div className="proportionViews">
    <button className="outline" onClick={()=>focus('eyes')}>{s('View eyes','Ver ojos')}</button>
    <button className="outline" onClick={()=>focus('lips')}>{s('View lips','Ver labios')}</button>
    <button className="outline" onClick={()=>{remember(value);onChange(variedFeatures())}}>
     <Dices/>{s('Vary','Variar')}</button>
   </div>
   {undo&&<button className="textButton" onClick={()=>{onChange(undo);remember(null)}}>
    <Undo2/>{s('Restore eye and lip shape','Recuperar forma de ojos y labios')}
   </button>}
  </>}
 </details>
}

export function PortraitControls({s,nasal,value,onChange,palette}){
 const [undo,remember]=useState(null)
 const update=next=>{remember(value);onChange(next)}
 const options=nasal?noseShapes:presets
 const keys=nasal?nasalControls:complexionControls
 if(!value)return <div className="portraitLegacy">
  <small>{s('This design uses the original Portrait settings. The new controls will apply to the next body you create.',
   'Este diseño usa los ajustes originales de Retrato. Los nuevos controles se aplicarán al próximo cuerpo que crees.')}</small>
  <button className="outline" onClick={()=>onChange(nasal?{...noseDefaults}:{...complexionDefaults,seed:newPattern()})}>
   <ScanFace/>{nasal?s('Enable nose shaping','Activar forma de nariz'):s('Enable skin detail','Activar detalle de piel')}</button>
 </div>
 return <div className="portraitFields">
  {!nasal&&palette}
  <div className="bodyChoices" role="group" aria-label={nasal?s('Nose shapes','Formas de nariz'):s('Skin finish','Acabado de piel')}>
   <strong>{nasal?s('Nose shape','Forma de la nariz'):s('Skin finish','Acabado de piel')}</strong>
   {Object.entries(options).map(([key,patch])=>
    <button key={key} aria-pressed={Object.keys(patch).every(k=>value[k]===patch[k])}
     onClick={()=>update({...value,...patch})}>{s(...(nasal?shapes[key]:surfaces[key][0]))}</button>)}
   {nasal&&<button onClick={()=>update(variedNose())}><Dices/>{s('Vary','Variar')}</button>}
  </div>
  <div className="portraitAdjust">
   {Object.keys(keys).map(k=>slider(s,keys,k,value,onChange,nasal))}
  </div>
  {!nasal&&<div className="skinPattern">
   <label>{s('Pattern seed','Semilla de piel')}
    <input aria-label={s('Pattern seed','Semilla de piel')} type="number" min="0" max="999999" step="1" inputMode="numeric"
     value={value.seed} onFocus={e=>e.currentTarget.select()} onChange={e=>{
      const seed=Number(e.target.value)
      if(Number.isInteger(seed)&&seed>=0&&seed<=999999)onChange({...value,seed})
     }}/>
   </label>
   <button className="outline" onClick={()=>update({...value,seed:newPattern(value.seed)})}>
    <Dices/>{s('New pattern','Nuevo patrón')}</button>
  </div>}
  {undo&&<button className="textButton" onClick={()=>{onChange(undo);remember(null)}}>
   <Undo2/>{nasal?s('Restore previous nose','Recuperar nariz anterior'):s('Restore previous skin','Recuperar piel anterior')}
  </button>}
  <small>{nasal?s('Drag vertically to inspect the nostrils. Use Profile to judge the bridge and tip.',
   'Arrastra en vertical para ver las fosas nasales. Revisa el puente y la punta de perfil.'):
   s('The seed places pores and freckles. Changing the skin tone keeps them in place.',
    'La semilla fija los poros y las pecas. Cambiar el tono de piel conserva su posición.')}</small>
 </div>
}

const views={
 face:['Face','Cara'],front:['Nose','Nariz'],side:['Profile','Perfil'],base:['From below','Desde abajo'],
 cheek:['Cheek','Mejilla'],eyes:['Eyes','Ojos'],lips:['Lips','Labios']
}
export function PortraitLens({s,view,inspect,status}){
 return <div className="portraitLens">
  <select value={view} aria-label={s('Close-up view','Vista de detalle')} onChange={e=>inspect(e.target.value)}>
   {Object.entries(views).map(([id,labels])=><option value={id} key={id}>{s(...labels)}</option>)}
  </select>
  <small role="status" data-resolution={status}>{status==='ready'?s('4K detail','Detalle 4K'):
   status==='fallback'?s('Draft preview','Vista rápida'):s('Refining…','Afinando…')}</small>
 </div>
}
