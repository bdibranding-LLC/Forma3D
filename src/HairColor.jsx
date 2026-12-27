import {useText} from './preferences.jsx'
import React,{useState} from 'react'
import {Check, Pipette, RotateCcw} from 'lucide-react'
import {hairPalette,parseHairColor,colorName} from './hairColor'
import {scanColor,skinName,skinPalette} from './skinTone.js'

const modes={
 skin:{heading:'Skin tone',reset:'Restore original skin tone',picker:'Custom skin tone',hex:'Skin tone hex',swatch:'{color} skin tone'},
 facial:{heading:'Facial hair color',reset:'Restore original facial hair color',picker:'Custom facial hair color',hex:'Facial hair color hex',swatch:'{color} facial hair'},
 hair:{heading:'Hair color',reset:'Restore original hair color',picker:'Custom hair color',hex:'Hair color hex'}
}
export default function HairColor({value,onChange,facial=false,linked=false,skin=false}){
 const t=useText()
 const color=parseHairColor(value)
 const mode=modes[skin?'skin':facial?'facial':'hair'],heading=t(mode.heading)
 const palette=skin?skinPalette:hairPalette
 const reset=t(mode.reset)
 const picker=t(mode.picker)
 const [draft,write]=useState(null)
 const label=skin?skinName(color):colorName(color),custom=label==='Custom'
 function choose(next){
  write(null)
  onChange(next)
 }
 function enter(text){
  const next=parseHairColor(text)
  if(next)choose(next)
  else write(text)
 }
 function done(){
  write(null)
 }
 return <div className="hairColor" role="group" aria-label={heading}>
  <div className="toneHead">
   <strong>{heading}</strong>
   <input type="text" aria-label={t(mode.hex)} title={t('Enter a six-digit hex color')} autoComplete="off" spellCheck={false}
    value={draft??(color?.toUpperCase()||'')} placeholder="#HEX" maxLength={7}
    onFocus={e=>e.target.select()} onChange={e=>enter(e.target.value)} onBlur={done}
    onKeyDown={e=>{
     if(e.key==='Escape'){e.stopPropagation();e.preventDefault();write(null);e.target.blur()}
     if(e.key==='Enter'){e.preventDefault();e.target.blur()}
    }}/>
   <button type="button" aria-label={reset} className="textButton" disabled={!color&&!linked}
    title={reset} onClick={()=>choose(null)}><RotateCcw/>{t('Original')}</button>
  </div>
  <div className="toneRow">
   {palette.map(([name,hex],index)=><button key={hex} type="button" title={t(name)} aria-label={mode.swatch?t(mode.swatch,{color:t(name)}):t(name)}
    className="toneDot" aria-pressed={color===hex} style={{backgroundColor:hex,color:(skin?index<4:index>=4)?'#1e1722':'white'}}
    onClick={()=>choose(hex)}>{color===hex&&<Check/>}</button>)}
   <label title={picker} className={'toneDot tonePicker'+(custom?' customTone':'')} style={custom?{background:color}:undefined}>
    <Pipette/><input type="color" value={color||(skin?scanColor:'#70412e')} aria-label={picker}
      onChange={e=>choose(e.target.value)}/>
   </label>
  </div>
  <span className="toneAnnounce" role="status">{skin?t('Skin tone ·')+' ':facial?t('Facial hair ·')+' ':''}{t(label)}{color?' '+color.toUpperCase():''}</span>
 </div>
}
