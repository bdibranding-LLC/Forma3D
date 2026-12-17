import React,{useState} from 'react'
import {Check, Pipette, RotateCcw} from 'lucide-react'
import {hairPalette,parseHairColor,colorName} from './hairColor'
import {scanColor,skinName,skinPalette} from './skinTone.js'

export default function HairColor({value,onChange,facial=false,linked=false,skin=false}){
 const color=parseHairColor(value)
 const heading=skin?'Skin tone':facial?'Facial hair color':'Hair color'
 const palette=skin?skinPalette:hairPalette
 const reset='Restore original '+heading.toLowerCase()
 const picker='Custom '+heading.toLowerCase()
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
   <input type="text" aria-label={heading+' hex'} title="Enter a six-digit hex color" autoComplete="off" spellCheck={false}
    value={draft??(color?.toUpperCase()||'')} placeholder="#HEX" maxLength={7}
    onFocus={e=>e.target.select()} onChange={e=>enter(e.target.value)} onBlur={done}
    onKeyDown={e=>{
     if(e.key==='Escape'){e.stopPropagation();e.preventDefault();write(null);e.target.blur()}
     if(e.key==='Enter'){e.preventDefault();e.target.blur()}
    }}/>
   <button type="button" aria-label={reset} className="textButton" disabled={!color&&!linked}
    title={reset} onClick={()=>choose(null)}><RotateCcw/>Original</button>
  </div>
  <div className="toneRow">
   {palette.map(([name,hex],index)=><button key={hex} type="button" title={name} aria-label={skin?name+' skin tone':facial?name+' facial hair':name}
    className="toneDot" aria-pressed={color===hex} style={{backgroundColor:hex,color:(skin?index<4:index>=4)?'#1e1722':'white'}}
    onClick={()=>choose(hex)}>{color===hex&&<Check/>}</button>)}
   <label title={picker} className={'toneDot tonePicker'+(custom?' customTone':'')} style={custom?{background:color}:undefined}>
    <Pipette/><input type="color" value={color||(skin?scanColor:'#70412e')} aria-label={picker}
      onChange={e=>choose(e.target.value)}/>
   </label>
  </div>
  <span className="toneAnnounce" role="status">{skin?'Skin tone · ':facial?'Facial hair · ':''}{label}{color?' '+color.toUpperCase():''}</span>
 </div>
}
