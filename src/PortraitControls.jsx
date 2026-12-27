import React,{useState} from 'react'
import {Dices,ScanFace,Undo2} from 'lucide-react'
import {complexionDefaults,noseShapes,noseDefaults,newPattern,variedNose,featureDefaults,variedFeatures} from './portraitOptions.js'

const nasalControls={
 bridge:['Bridge height'],width:['Bridge width'],
 curve:['Profile curve'],projection:['Projection'],
 tip:['Tip fullness'],rotation:['Tip tilt'],
 wings:['Nose width at base'],nostrils:['Nostril size'],
 flare:['Nostril flare'],septum:['Columella length']
}
const proportions={
 opening:['Eye opening'],tilt:['Eye tilt'],
 fold:['Lid crease'],arch:['Brow arch'],
 upper:['Upper lip'],lower:['Lower lip'],
 bow:['Cupid’s bow'],volume:['Lip projection']
}
const shapes={balanced:['Balanced'],soft:['Soft'],arched:['Arched'],
 broad:['Broad'],narrow:['Narrow']}
const complexionControls={
 undertone:['Undertone'],variation:['Color variation'],
 flush:['Cheek and nose flush'],pores:['Pore depth'],
 poreSize:['Pore size'],sheen:['Surface shine']
}
const surfaces={
 soft:[['Smooth##skin'],.34,.33,.34,.34],
 natural:[['Natural'],.56,.63,.5,.42],
 textured:[['Textured'],.69,.86,.73,.46]
}
const presets=Object.fromEntries(Object.entries(surfaces).map(([key,[,variation,pores,poreSize,sheen]])=>
 [key,{variation,pores,poreSize,sheen}]))
function slider(s,labels,key,data,onChange,nasal){
 const signed=nasal||key==='undertone',label=s(...labels[key])
 const value=Math.round(100*data[key])
 const text=key==='undertone'?(value===0?s('Neutral'):
  (value<0?s('Rose'):s('Golden'))+' '+Math.abs(value)+'%'):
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
  <summary>{s('Eye and lip shape')}</summary>
  {!value?<button className="outline" onClick={()=>onChange({...featureDefaults})}>
   {s('Enable eye and lip shaping')}</button>:<>
   <div className="portraitFields">
    <div className="portraitAdjust">
     {Object.keys(proportions).map(key=>slider(s,proportions,key,value,onChange,true))}
    </div>
   </div>
   <div className="proportionViews">
    <button className="outline" onClick={()=>focus('eyes')}>{s('View eyes')}</button>
    <button className="outline" onClick={()=>focus('lips')}>{s('View lips')}</button>
    <button className="outline" onClick={()=>{remember(value);onChange(variedFeatures())}}>
     <Dices/>{s('Vary')}</button>
   </div>
   {undo&&<button className="textButton" onClick={()=>{onChange(undo);remember(null)}}>
    <Undo2/>{s('Restore eye and lip shape')}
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
  <small>{s('This design uses the original Portrait settings. The new controls will apply to the next body you create.')}</small>
  <button className="outline" onClick={()=>onChange(nasal?{...noseDefaults}:{...complexionDefaults,seed:newPattern()})}>
   <ScanFace/>{nasal?s('Enable nose shaping'):s('Enable skin detail')}</button>
 </div>
 return <div className="portraitFields">
  {!nasal&&palette}
  <div className="bodyChoices" role="group" aria-label={nasal?s('Nose shapes'):s('Skin finish')}>
   <strong>{nasal?s('Nose shape'):s('Skin finish')}</strong>
   {Object.entries(options).map(([key,patch])=>
    <button key={key} aria-pressed={Object.keys(patch).every(k=>value[k]===patch[k])}
     onClick={()=>update({...value,...patch})}>{s(...(nasal?shapes[key]:surfaces[key][0]))}</button>)}
   {nasal&&<button onClick={()=>update(variedNose())}><Dices/>{s('Vary')}</button>}
  </div>
  <div className="portraitAdjust">
   {Object.keys(keys).map(k=>slider(s,keys,k,value,onChange,nasal))}
  </div>
  {!nasal&&<div className="skinPattern">
   <label>{s('Pattern seed')}
    <input aria-label={s('Pattern seed')} type="number" min="0" max="999999" step="1" inputMode="numeric"
     value={value.seed} onFocus={e=>e.currentTarget.select()} onChange={e=>{
      const seed=Number(e.target.value)
      if(Number.isInteger(seed)&&seed>=0&&seed<=999999)onChange({...value,seed})
     }}/>
   </label>
   <button className="outline" onClick={()=>update({...value,seed:newPattern(value.seed)})}>
    <Dices/>{s('New pattern')}</button>
  </div>}
  {undo&&<button className="textButton" onClick={()=>{onChange(undo);remember(null)}}>
   <Undo2/>{nasal?s('Restore previous nose'):s('Restore previous skin')}
  </button>}
  <small>{nasal?s('Drag vertically to inspect the nostrils. Use Profile to judge the bridge and tip.'):
   s('The seed places pores and freckles. Changing the skin tone keeps them in place.')}</small>
 </div>
}

const views={
 face:['Face'],front:['Nose'],side:['Profile'],base:['From below'],
 cheek:['Cheek'],eyes:['Eyes'],lips:['Lips']
}
export function PortraitLens({s,view,inspect,status}){
 return <div className="portraitLens">
  <select value={view} aria-label={s('Close-up view')} onChange={e=>inspect(e.target.value)}>
   {Object.entries(views).map(([id,labels])=><option value={id} key={id}>{s(...labels)}</option>)}
  </select>
  <small role="status" data-resolution={status}>{status==='ready'?s('4K detail'):
   status==='fallback'?s('Draft preview'):s('Refining…')}</small>
 </div>
}
