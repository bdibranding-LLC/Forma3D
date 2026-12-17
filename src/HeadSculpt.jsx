import React, {useState} from 'react'
import {Check, ChevronRight, Pipette, RotateCcw} from 'lucide-react'
import {densityDefaults, sculptFor, lipMode, lipSettings} from './sculpt.js'
import {hairPalette} from './hairColor.js'
import {beardStyle} from './beardStyles.js'
import './sculpt.css'

const headControls=[
 ['headSize','Head size','Smaller','Larger'],
 ['headWidth','Head width','Narrower','Wider'],
 ['headHeight','Head height','Shorter','Taller'],
 ['headDepth','Head depth','Shallower','Deeper'],
 ['craniumWidth','Cranium width','Narrower','Wider']
]
const cheekControls=[
 ['cheekHeight','Cheekbone height','Lower','Higher'],
 ['cheekFullness','Cheek fullness','Leaner','Fuller']
]
const eyeControls=[
 ['eyeSpacing','Eye spacing','Closer','Wider'],
 ['eyeWidth','Eye width','Narrower','Wider'],
 ['eyeOpening','Eye opening','Less open','More open'],
 ['eyeTilt','Eye tilt','Outer corners down','Outer corners up']
]
const browControls=[
 ['browHeight','Brow height','Lower','Higher'],
 ['browArch','Brow arch','Flatter','Higher'],
 ['browTilt','Brow tilt','Outer ends down','Outer ends up'],
 ['browThickness','Brow thickness','Thinner','Thicker'],
 ['browDensity','Brow density']
]
const lashControls=[
 ['lashDensity','Lash density'],
 ['lashLength','Lash length','Shorter','Longer']
]
const strands={
 brow:{key:'browColor',title:'Brow color',name:'brows',natural:'#422c20',hint:'At 0%, only the original brow texture remains.'},
 lash:{key:'lashColor',title:'Lash color',name:'lashes',natural:'#281d18',hint:'Set to 0% to hide the 3D lashes.'}
}
const earControls=[
 ['earSize','Ear size','Smaller','Larger'],
 ['earHeight','Ear height','Lower','Higher'],
 ['earFlare','Ear flare','Inward','Outward'],
 ['earTilt','Ear tilt','Forward','Back'],
 ['earLobe','Earlobe length','Shorter','Longer']
]
const jawControls=[
 ['jawWidth','Jaw width','Narrower','Wider'],
 ['jawAngle','Jaw angle','Lower','Higher'],
 ['jawDepth','Jaw depth','Back','Forward']
]
const chinControls=[
 ['chinWidth','Chin width','Narrower','Wider'],
 ['chinHeight','Chin length','Shorter','Longer'],
 ['chinDepth','Chin projection','Back','Forward']
]
const neckControls=[
 ['neckWidth','Neck width','Narrower','Wider'],
 ['neckDepth','Neck depth','Thinner','Thicker'],
 ['neckLength','Neck length','Shorter','Longer']
]
const lipControls=[
 ['lipHeight','Lip height','Lower','Higher'],
 ['lipWidth','Lip width','Narrower','Wider'],
 ['upperLip','Upper lip fullness','Thinner','Fuller']
]
const noseControls=[
 ['noseHeight','Nose height','Lower','Higher'],
 ['noseWidth','Nose width','Narrower','Wider']
]
const irises=[
 ['Dark brown','#56372b'],['Brown','#86543b'],['Amber','#b77e3d'],
 ['Hazel','#94844e'],['Green','#588364'],['Gray','#81909b'],['Blue','#568ab8']
]

const summaries={
 head:'Size, shape, cranium',
 cheek:'Cheekbones, fullness',
 eye:'Spacing, shape, tilt',
 brow:'Shape, density, color',
 lash:'Density, length, color',
 ear:'Size, position, lobes',
 jaw:'Width, angle, depth',
 chin:'Width, length, projection',
 neck:'Width, depth, length',
 lip:'Presets, size, fullness',
 nose:'Height, width'
}

function Adjustments({group,title,controls,values,change,children}){
 const [open,setOpen]=useState(false)
 const label='Reset '+group+' adjustments'
 const panel='sculpt-'+group
 const strand=strands[group]
 const defaults=Object.fromEntries(controls.map(([field])=>[field,densityDefaults[field]??0]))
 if(strand)defaults[strand.key]=null
 const edited=Object.keys(defaults).some(field=>values[field]!==defaults[field])
 return <section aria-label={title}>
  <div className="row sculptHeading">
   <button type="button" className="sculptToggle" aria-expanded={open} aria-controls={panel} aria-description={summaries[group]}
    onClick={()=>setOpen(!open)}>
    <ChevronRight/><strong>{title}</strong>
    {!open&&!edited&&<span className="sculptSummary" aria-hidden="true">{summaries[group]}</span>}
   </button>
   {(open||edited)&&<button className="textButton" type="button" aria-label={label} title={label}
    disabled={!edited}
    onClick={()=>change(defaults)}>
    <RotateCcw/>Reset
   </button>}
  </div>
  <div id={panel} hidden={!open}>
   {children}
   <div className="sculptRanges">
    {controls.map(([field,name,negative,positive])=>{
     const id='sculpt-'+field,value=values[field]
     const density=Object.hasOwn(densityDefaults,field)
     const direction=value<0?negative:positive
     const display=density?(value?value+'%':'Off'):(value>0?'+':'')+value
     const text=density?display:value===0?'Neutral':direction+' by '+Math.abs(value)
     const hint=density?strand.hint:negative+' / '+positive
     return <div className="lineRange" key={field} title={hint}>
      <div className="row">
       <label htmlFor={id}>{name}</label>
       <output htmlFor={id}>
        {!density&&value!==0&&<span aria-hidden="true">{direction} </span>}
        {display}
       </output>
      </div>
      <input id={id} type="range" min={density?0:-100} max="100" step="1" value={value}
       aria-valuetext={text} title={hint}
       style={{'--zero':density?'0%':'50%','--value':(density?value:(value+100)/2)+'%'}}
       onChange={e=>change({[field]:e.target.valueAsNumber})}/>
     </div>
    })}
   </div>
   {strand&&<StrandColor strand={strand} color={values[strand.key]} change={change}/>}
   {group==='brow'&&values.browDensity===0&&<small>Only the original brow texture remains.</small>}
  </div>
 </section>
}

function StrandColor({strand,color,change}){
 const {key,title,name,natural}=strand
 const selected=hairPalette.find(([,hex])=>hex===color)
 const custom=color&&!selected
 const restore='Restore natural '+title.toLowerCase()
 const picker='Custom '+title.toLowerCase()
 return <div className="strandColor" role="group" aria-label={title}>
  <div className="row sculptHeading">
   <span>{title}</span>
   <span className="irisName" role="status">{selected?.[0]||color?.toUpperCase()}</span>
   <button type="button" className="textButton" title={restore} aria-label={restore}
    disabled={!color} onClick={()=>change({[key]:null})}><RotateCcw/>Natural</button>
  </div>
  <div className="toneRow eyePalette">
   {hairPalette.map(([label,hex],index)=><button key={hex} type="button" title={label}
    className="toneDot" style={{backgroundColor:hex,color:index>=4?'#1e1722':'white'}}
    aria-label={label+' '+name} aria-pressed={color===hex}
    onClick={()=>change({[key]:hex})}>{color===hex&&<Check/>}</button>)}
   <label title={picker} className={'toneDot tonePicker'+(custom?' customTone':'')}
    style={custom?{background:color}:undefined}>
    <Pipette/><input type="color" aria-label={picker} value={color||natural}
     onChange={e=>change({[key]:e.target.value})}/>
   </label>
  </div>
 </div>
}

function EyeColor({color,change}){
 const selected=irises.find(([,hex])=>hex===color)
 const custom=color&&!selected
 const name=selected?.[0]||color?.toUpperCase()
 return <section aria-label="Eye color">
  <div className="row sculptHeading">
   <strong>Eye color</strong>
   <span className="irisName" role="status">{name}</span>
   <button type="button" className="textButton" aria-label="Restore original eye color"
    title="Restore original eye color" disabled={!color} onClick={()=>change({eyeColor:null})}>
    <RotateCcw/>Original
   </button>
  </div>
  <div className="toneRow eyePalette">
   {irises.map(([label,hex])=><button key={hex} type="button" title={label}
    className="toneDot iris" style={{'--iris':hex}} aria-label={label+' eyes'}
    aria-pressed={color===hex} onClick={()=>change({eyeColor:hex})}/>)}
   <label className={'toneDot tonePicker'+(custom?' customTone':'')} title="Custom eye color"
    style={custom?{backgroundColor:color,backgroundImage:'none'}:undefined}>
    <Pipette/><input type="color" aria-label="Custom eye color" value={color||'#78836b'}
     onChange={e=>change({eyeColor:e.target.value})}/>
   </label>
  </div>
 </section>
}

export default function HeadSculpt({p,update,modeTo,hideBeard,setHideBeard}){
 const values=sculptFor(p)
 function apply(patch){
  update(patch)
  modeTo('3D model')
 }
 const change=patch=>apply({sculpt:{...values,...patch}})
 return <div className="headSculpt">
  {beardStyle(p)!=='shaved'&&<label className="sculptHide">
   <input type="checkbox" aria-label="Hide facial hair" checked={!!hideBeard}
    onChange={e=>{setHideBeard(e.target.checked);modeTo('3D model')}}/>
   Hide facial hair <span>Preview only</span>
  </label>}
  <Adjustments group="head" title="Head proportions" controls={headControls} values={values} change={change}/>
  <Adjustments group="cheek" title="Cheeks" controls={cheekControls} values={values} change={change}/>
  <Adjustments group="eye" title="Eyes" controls={eyeControls} values={values} change={change}/>
  <Adjustments group="brow" title="Eyebrows" controls={browControls} values={values} change={change}/>
  <Adjustments group="lash" title="Eyelashes" controls={lashControls} values={values} change={change}/>
  <Adjustments group="ear" title="Ears" controls={earControls} values={values} change={change}>
   <small>Both ears move together.</small>
  </Adjustments>
  <Adjustments group="jaw" title="Jaw" controls={jawControls} values={values} change={change}>
   <small>Jaw angle raises or lowers the corners below the ears.</small>
  </Adjustments>
  <Adjustments group="chin" title="Chin" controls={chinControls} values={values} change={change}/>
  <Adjustments group="neck" title="Neck" controls={neckControls} values={values} change={change}/>
  <Adjustments group="lip" title="Lips" controls={lipControls} values={values} change={change}>
   <select aria-label="Lip preset" value={lipMode(p)} onChange={e=>apply(lipSettings(e.target.value))}>
    <option value="matched">Photo match</option>
    <option value="relaxed">Relaxed</option>
    <option value="previous">Original shape</option>
   </select>
  </Adjustments>
  <Adjustments group="nose" title="Nose" controls={noseControls} values={values} change={change}/>
  <EyeColor color={values.eyeColor?.toLowerCase()} change={change}/>
 </div>
}
