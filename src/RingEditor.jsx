import {useText} from './preferences.jsx'
import React from 'react'
import {Check,Focus,RotateCcw,Trash2} from 'lucide-react'
import {Palette,Slider,metals,stones} from './NecklaceEditor'
import {changeRingStyle,fingerName,fingers,ringDefaults,ringRanges,ringSides,ringStyles} from './rings'
import './ring.css'

const metalPalette=[...metals,['Black','#202126']]
const stonePalette=[['Ice','#f4fbff'],...stones]
const details={
 band:'Smooth metal band',signet:'Signet with an inset stone',solitaire:'Single raised stone',
 pave:'A row of small stones',inlay:'Contrasting center stripe'
}
// Lookup key for a style label kept in ./rings. A watch also has a band.
const styleKey=style=>style==='band'?'Band##ring':ringStyles[style]
const fingerText={thumb:'Thumb',index:'Index',middle:'Middle',ring:'Ring##finger',pinky:'Pinky'}

export function RingIcon({piece}){
 const {style,metal,stone,width}=piece
 const w=4+width
 return <svg className="ringIcon" viewBox="0 0 62 52" aria-hidden="true">
  <g transform="rotate(-13 31 26)">
   <ellipse cx="31" cy="21" rx="23" ry="12.5" stroke={metal} strokeWidth="4.5" fill="none"/>
   <path d="M8 21a23 12.5 0 0 1 46 0" stroke="#ffffff80" strokeWidth="1.4" fill="none"/>
   <path d={`M6 21a25 13.5 0 0 0 50 0v${w}a25 13.5 0 0 1-50 0Z`} fill={metal} stroke="#ffffff52"/>
   <path d="M6 21a25 13.5 0 0 0 50 0" stroke="#ffffff8c" strokeWidth="1.8" fill="none"/>
   <path d={`M6 ${20+w}a25 13.5 0 0 0 50 0`} stroke="#15131e69" strokeWidth="1.8" fill="none"/>
   {style==='inlay'&&<path d={`M6 ${21+w/2}a25 13.5 0 0 0 50 0`} stroke={stone} strokeWidth={w*.43} fill="none"/>}
   {style==='signet'&&<g transform="rotate(-6 37 34)">
    <rect x="24" y="23" width="26" height="22" rx="6" fill={metal} stroke="#fff8"/>
    <rect x="27" y="26" width="20" height="16" rx="4" fill={stone} stroke="#18182288"/>
    <path d="M28 39V30q0-3 3-3h13Z" fill="#ffffff28"/>
   </g>}
   {style==='solitaire'&&<g stroke={metal} strokeWidth="2">
    <path d="M31 41 25 28 33 34 41 28 38 41Z" fill={metal}/>
    <path d="M20 24 26 18H40L46 24 33 37Z" fill={stone} strokeLinejoin="round"/>
    <path d="M20 24H46M26 18 33 37 40 18M26 24 33 18 40 24" stroke="#2f37596e" fill="none" strokeWidth="1.4"/>
   </g>}
   {style==='pave'&&Array.from({length:9},(_,i)=>{
    const a=(i-4)*.315
    return <circle key={i} cx={31+24*Math.sin(a)} cy={21+w*.5+13.5*Math.cos(a)} r={3-.9*Math.abs(Math.sin(a))} fill={stone} stroke="#19192477"/>
   })}
  </g>
 </svg>
}

function FingerPicker({piece,pieces,change}){
 const t=useText()
 return <div className="ringPositions" role="group" aria-label={t('Finger placement')}>
  <span/>
  {fingers.map(finger=><span key={finger}>{t(fingerText[finger])}</span>)}
  {ringSides.map(side=><React.Fragment key={side}>
   <strong>{side==='left'?t('Left'):t('Right')}</strong>
   {fingers.map(finger=>{
    const place={side,finger}
    const name=t(fingerName(place))
    const selected=side===piece.side&&finger===piece.finger
    const taken=pieces.find(p=>p.id!==piece.id&&p.side===side&&p.finger===finger)
    const title=taken?name+' · '+t(styleKey(taken.style))+(taken.enabled?'':' · '+t('Hidden')):name
    return <button key={finger} disabled={!!taken} aria-pressed={selected} title={title} aria-label={name}
      aria-description={taken?t('Occupied by {style}',{style:t(styleKey(taken.style))}):undefined}
      onClick={()=>{if(!selected)change(place)}}>
     {selected?<Check/>:taken?<RingIcon piece={taken}/>:<i/>}
    </button>
   })}
  </React.Fragment>)}
 </div>
}

export default function RingEditor({piece,pieces,change,focus,remove}){
 const t=useText()
 const {style}=piece
 const controls={n:piece,change}
 return <div className="ringEditor">
  <div className="row">
   <h1>{t('Ring')}</h1>
   <div className="row">
    <button className="icon" title={t('Frame ring')} aria-label={t('Frame ring')} onClick={focus}><Focus/></button>
    <button className="icon" title={t('Reset ring design')} aria-label={t('Reset ring design')} onClick={()=>change(ringDefaults[style])}><RotateCcw/></button>
   </div>
  </div>
  {!piece.enabled&&<div className="wardNotice">{t('Ring hidden')}<button className="textButton" onClick={()=>change({enabled:true})}>{t('Show ring')}</button></div>}
  <FingerPicker {...{piece,pieces,change}}/>
  {pieces.length>1&&<small>{t('Choose a free finger to move this ring. Edit other rings in Worn.')}</small>}
  <div className="ringStyles" role="group" aria-label={t('Ring style')}>
   {Object.keys(ringStyles).map(key=>{
    const option=changeRingStyle(piece,key)
    return <button key={key} title={t(details[key])} aria-pressed={key===style} onClick={()=>change(option)}>
     <RingIcon piece={option}/>{t(styleKey(key))}
    </button>
   })}
  </div>
  <div className="chainForm">
   <Slider {...controls} title={t('Width')} name="width" limits={ringRanges.width}/>
   <Palette {...controls} title={t('Metal')} palette={metalPalette} field="metal"/>
   {style!=='band'&&<Palette {...controls} title={style==='inlay'?t('Inlay'):t('Stone')} palette={stonePalette} field="stone"/>}
   <Slider {...controls} title={t('Roughness')} name="roughness" unit="" limits={ringRanges.roughness}/>
   <div className="row wristActions"><button className="textButton" onClick={remove}><Trash2/>{t('Remove ring')}</button></div>
  </div>
 </div>
}
