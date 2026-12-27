import {useText} from './preferences.jsx'
import React from 'react'
import {Focus,RotateCcw,Trash2} from 'lucide-react'
import {Palette,Slider,metals,stones} from './NecklaceEditor'
import {changeWristStyle,roughnessRange,wristFinishes,wristSides,wristStyles} from './wristwear'
import './wrist.css'

const details={
 classic:'Analog face with a leather strap',digital:'LCD face with a resin strap',diver:'Sport bezel with steel links',
 chain:'Interlocking links with contrasting accents',beads:'Stone beads with metal spacers',cuff:'Open cuff with a ribbed inset'
}
const straps=[['Black','#17191d'],['Cognac','#aa633a'],['Navy','#26374d'],['Forest','#2e5244'],['Ivory','#f5efdf']]
const dials=[['Black','#17191d'],['Porcelain','#f9fafb'],['Navy','#182b43'],['Emerald','#167463'],['Burgundy','#822d40']]
const accents={chain:'Accent links',beads:'Stones',cuff:'Inset'}
const originals={
 classic:{metal:'Warm gold',band:'Espresso',dial:'Ivory'},
 digital:{metal:'Graphite',band:'Charcoal',dial:'Mint'},
 diver:{metal:'Ice silver',band:'Steel',dial:'Deep blue'},
 chain:{metal:'Steel',band:'Warm gold'},
 beads:{metal:'Warm gold',band:'Obsidian'},
 cuff:{metal:'Warm gold',band:'Slate'}
}
// Trim also names a part of a room, so the lookup key carries a note.
const metalKeys={chain:'Links',beads:'Spacers',cuff:'Trim##bracelet'}

// Small front views share the same color channels as the fitted parts.
export function WristIcon({piece}){
 const {style,metal,band,dial,kind}=piece
 const diver=style==='diver',digital=style==='digital'
 const ink=parseInt(dial.slice(1,3),16)*.3+parseInt(dial.slice(3,5),16)*.6+parseInt(dial.slice(5),16)*.1>138?'#192027':'#f6f3eb'
 return <svg className="wristIcon" viewBox="-32 -24 64 48" aria-hidden="true" fill="none" stroke="none">
  {kind==='watch'?<>
   <rect x="-31" y="-10" width="62" height="20" rx="3" fill={band} stroke="#ffffff33"/>
   {diver||digital?[-26,-21,-16,16,21,26].map(x=><path key={x} d={'M'+x+' -9v18'} stroke="#16151d80" strokeWidth="1.5"/>):
    <path d="M-29 -7h58 M-29 7h58" stroke="#fff6" strokeDasharray="2 2"/>}
   {digital?<>
    <rect x="-20" y="-17" width="40" height="34" rx="6" fill={metal} stroke="#ffffff55"/>
    <rect x="-16" y="-13" width="32" height="26" rx="3" fill={dial} stroke="#192027" strokeWidth="3"/>
    <path d="M-12 -7h9 M-12 7h24 M7 -7h5" stroke={ink}/>
    <text x="0" y="3.3" textAnchor="middle" fill={ink} fontSize="9.7" fontFamily="monospace" fontWeight="700">10:08</text>
   </>:<>
    <circle r="20" fill={metal} stroke="#fff7"/>
    {diver&&<circle r="18.4" fill="#192027" stroke={metal} strokeWidth="1.8" strokeDasharray="1 3.8"/>}
    <circle r={diver?14:17} fill={dial}/>
    {Array.from({length:12},(_,i)=><path key={i} d={diver?'M0 -11v1':'M0 -15v2'} transform={'rotate('+(i*30)+')'}
     stroke={ink} strokeWidth="1.5" strokeLinecap="round"/>)}
    <path d="M-6 -4L0 0 7 -6" stroke={ink} strokeWidth="2" strokeLinecap="round"/>
    <path d="M0 0 7 8" stroke="#cd5642" strokeWidth="1.1"/><circle r="1.6" fill={metal}/>
   </>}
  </>:style==='cuff'?<>
   <ellipse cy="-5" rx="25" ry="11" stroke={metal} strokeWidth="5" strokeDasharray="80 12 30"/>
   <path d="M-27 -6C-27 9 27 9 27 -6V7C27 23 -27 23 -27 7Z" fill={band} stroke={metal} strokeWidth="2.3"/>
   <path d="M0 7v10 M-11 6v9 M11 6v9 M-21 3v8 M21 3v8" stroke={metal} strokeWidth="1.5"/>
  </>:Array.from({length:style==='chain'?16:20},(_,i)=>{
   const a=i*Math.PI*2/(style==='chain'?16:20)
   const x=Math.cos(a)*24,y=Math.sin(a)*15
   return style==='beads'?<g key={i}>
    <circle cx={x} cy={y} r={i%5?4:3} fill={i%5?band:metal} stroke="#ffffff55"/>
    <circle cx={x-1} cy={y-1} r="1.1" fill="#ffffff77"/>
   </g>:<ellipse key={i} cx={x} cy={y} rx={i%2?4.2:5.7} ry="2.7" strokeWidth="2.3"
    stroke={i%4?metal:band} transform={'rotate('+(a*180/Math.PI+90+(i%2?22:-22))+' '+x+' '+y+')'}/>
  })}
 </svg>
}

export default function WristEditor({piece,pieces,change,focus,remove}){
 const t=useText()
 const {kind,style,side}=piece
 const watch=kind==='watch',title=watch?t('Watch'):t('Bracelet')
 const resetLabel=watch?t('Reset watch finishes'):t('Reset bracelet finishes')
 const defaults=wristFinishes[style]
 const bandPalette=style==='beads'?stones:watch&&style!=='diver'?straps:metals
 const controls={n:piece,change}
 const finishes=(key,choices)=>[[originals[style][key],defaults[key]],...choices]
 const both=pieces.some(p=>p.kind===kind&&p.side!==side)
 return <div className="wristEditor">
  <div className="row"><h1>{title}</h1>
   <div className="row">
    <button className="icon" title={t('Frame wrist')} aria-label={t('Frame wrist')} onClick={focus}><Focus/></button>
    <button className="icon" title={resetLabel} aria-label={resetLabel} onClick={()=>change(defaults)}><RotateCcw/></button>
   </div>
  </div>
  {!piece.enabled&&<div className="wardNotice">{watch?t('Watch hidden'):t('Bracelet hidden')}<button className="textButton" onClick={()=>change({enabled:true})}>{watch?t('Show watch'):t('Show bracelet')}</button></div>}
  <div className="row">
   <strong>{t('Wrist')}</strong>
   <div className="wardTabs" role="group" aria-label={t('Character wrist')}>
    {wristSides.map(key=><button key={key} aria-pressed={key===side} disabled={both&&key!==side}
     onClick={()=>change({side:key})}>{key==='left'?t('Left'):t('Right')}</button>)}
   </div>
  </div>
  {both&&<small>{watch?t('Both wrists have a watch. Select the other one in Worn to edit it.'):t('Both wrists have a bracelet. Select the other one in Worn to edit it.')}</small>}
  <div className="wristStyles" role="group" aria-label={watch?t('Watch style'):t('Bracelet style')}>
   {Object.keys(wristStyles[kind]).map(key=>{
    const option=changeWristStyle(piece,key)
    return <button key={key} title={t(details[key])} aria-pressed={key===style} onClick={()=>change(option)}>
     <WristIcon piece={option}/>{t(wristStyles[kind][key])}
    </button>
   })}
  </div>
  <div className="chainForm">
   <Palette {...controls} title={watch?t('Case'):t(metalKeys[style])} palette={finishes('metal',metals)} field="metal"/>
   <Palette {...controls} title={watch?t('Band'):t(accents[style])} palette={finishes('band',bandPalette)} field="band"/>
   {watch&&<Palette {...controls} title={t('Dial')} palette={finishes('dial',dials)} field="dial"/>}
   <Slider {...controls} title={t('Roughness')} name="roughness" unit="" limits={roughnessRange}/>
   <div className="row wristActions">
    <button className="textButton" onClick={remove}><Trash2/>{watch?t('Remove watch'):t('Remove bracelet')}</button>
   </div>
  </div>
 </div>
}
