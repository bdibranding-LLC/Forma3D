import {useText} from './preferences.jsx'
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
 ['cheekHeight','Cheekbone height','Lower##position','Higher'],
 ['cheekFullness','Cheek fullness','Leaner','Fuller']
]
const eyeControls=[
 ['eyeSpacing','Eye spacing','Closer','Wider##apart'],
 ['eyeWidth','Eye width','Narrower','Wider'],
 ['eyeOpening','Eye opening','Less open','More open'],
 ['eyeTilt','Eye tilt','Outer corners down','Outer corners up']
]
const browControls=[
 ['browHeight','Brow height','Lower##position','Higher'],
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
 brow:{key:'browColor',title:'Brow color',swatch:'{color} brows',restore:'Restore natural brow color',picker:'Custom brow color',natural:'#422c20',hint:'At 0%, only the original brow texture remains.'},
 lash:{key:'lashColor',title:'Lash color',swatch:'{color} lashes',restore:'Restore natural lash color',picker:'Custom lash color',natural:'#281d18',hint:'Set to 0% to hide the 3D lashes.'}
}
const earControls=[
 ['earSize','Ear size','Smaller','Larger'],
 ['earHeight','Ear height','Lower##position','Higher'],
 ['earFlare','Ear flare','Inward','Outward'],
 ['earTilt','Ear tilt','Forward','Back##direction'],
 ['earLobe','Earlobe length','Shorter','Longer']
]
const jawControls=[
 ['jawWidth','Jaw width','Narrower','Wider'],
 ['jawAngle','Jaw angle','Lower##position','Higher'],
 ['jawDepth','Jaw depth','Back##direction','Forward']
]
const chinControls=[
 ['chinWidth','Chin width','Narrower','Wider'],
 ['chinHeight','Chin length','Shorter','Longer'],
 ['chinDepth','Chin projection','Back##direction','Forward']
]
const neckControls=[
 ['neckWidth','Neck width','Narrower','Wider'],
 ['neckDepth','Neck depth','Thinner','Thicker'],
 ['neckLength','Neck length','Shorter','Longer']
]
const lipControls=[
 ['lipHeight','Lip height','Lower##position','Higher'],
 ['lipWidth','Lip width','Narrower','Wider'],
 ['upperLip','Upper lip fullness','Thinner','Fuller']
]
const noseControls=[
 ['noseHeight','Nose height','Lower##position','Higher'],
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
const resets={
 head:'Reset head adjustments',
 cheek:'Reset cheek adjustments',
 eye:'Reset eye adjustments',
 brow:'Reset brow adjustments',
 lash:'Reset lash adjustments',
 ear:'Reset ear adjustments',
 jaw:'Reset jaw adjustments',
 chin:'Reset chin adjustments',
 neck:'Reset neck adjustments',
 lip:'Reset lip adjustments',
 nose:'Reset nose adjustments'
}

function Adjustments({group,title,controls,values,change,children}){
 const t=useText()
 const [open,setOpen]=useState(false)
 const label=t(resets[group]),summary=t(summaries[group])
 const panel='sculpt-'+group
 const strand=strands[group]
 const defaults=Object.fromEntries(controls.map(([field])=>[field,densityDefaults[field]??0]))
 if(strand)defaults[strand.key]=null
 const edited=Object.keys(defaults).some(field=>values[field]!==defaults[field])
 return <section aria-label={title}>
  <div className="row sculptHeading">
   <button type="button" className="sculptToggle" aria-expanded={open} aria-controls={panel} aria-description={summary}
    onClick={()=>setOpen(!open)}>
    <ChevronRight/><strong>{title}</strong>
    {!open&&!edited&&<span className="sculptSummary" aria-hidden="true">{summary}</span>}
   </button>
   {(open||edited)&&<button className="textButton" type="button" aria-label={label} title={label}
    disabled={!edited}
    onClick={()=>change(defaults)}>
    <RotateCcw/>{t('Reset')}</button>}
  </div>
  <div id={panel} hidden={!open}>
   {children}
   <div className="sculptRanges">
    {controls.map(([field,name,negative,positive])=>{
     const id='sculpt-'+field,value=values[field]
     const density=Object.hasOwn(densityDefaults,field)
     const direction=t(value<0?negative:positive)
     const display=density?(value?value+'%':t('Off')):(value>0?'+':'')+value
     const text=density?display:value===0?t('Neutral'):t('{direction} by {amount}',{direction,amount:Math.abs(value)})
     const hint=density?t(strand.hint):t(negative)+' / '+t(positive)
     return <div className="lineRange" key={field} title={hint}>
      <div className="row">
       <label htmlFor={id}>{t(name)}</label>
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
   {group==='brow'&&values.browDensity===0&&<small>{t('Only the original brow texture remains.')}</small>}
  </div>
 </section>
}

function StrandColor({strand,color,change}){
 const t=useText()
 const {key,natural}=strand,title=t(strand.title)
 const selected=hairPalette.find(([,hex])=>hex===color)
 const custom=color&&!selected
 const restore=t(strand.restore)
 const picker=t(strand.picker)
 return <div className="strandColor" role="group" aria-label={title}>
  <div className="row sculptHeading">
   <span>{title}</span>
   <span className="irisName" role="status">{selected?t(selected[0]):color?.toUpperCase()}</span>
   <button type="button" className="textButton" title={restore} aria-label={restore}
    disabled={!color} onClick={()=>change({[key]:null})}><RotateCcw/>{t('Natural')}</button>
  </div>
  <div className="toneRow eyePalette">
   {hairPalette.map(([label,hex],index)=><button key={hex} type="button" title={t(label)}
    className="toneDot" style={{backgroundColor:hex,color:index>=4?'#1e1722':'white'}}
    aria-label={t(strand.swatch,{color:t(label)})} aria-pressed={color===hex}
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
 const t=useText()
 const selected=irises.find(([,hex])=>hex===color)
 const custom=color&&!selected
 const name=selected?t(selected[0]):color?.toUpperCase()
 return <section aria-label={t('Eye color')}>
  <div className="row sculptHeading">
   <strong>{t('Eye color')}</strong>
   <span className="irisName" role="status">{name}</span>
   <button type="button" className="textButton" aria-label={t('Restore original eye color')}
    title={t('Restore original eye color')} disabled={!color} onClick={()=>change({eyeColor:null})}>
    <RotateCcw/>{t('Original')}</button>
  </div>
  <div className="toneRow eyePalette">
   {irises.map(([label,hex])=><button key={hex} type="button" title={t(label)}
    className="toneDot iris" style={{'--iris':hex}} aria-label={t('{color} eyes',{color:t(label)})}
    aria-pressed={color===hex} onClick={()=>change({eyeColor:hex})}/>)}
   <label className={'toneDot tonePicker'+(custom?' customTone':'')} title={t('Custom eye color')}
    style={custom?{backgroundColor:color,backgroundImage:'none'}:undefined}>
    <Pipette/><input type="color" aria-label={t('Custom eye color')} value={color||'#78836b'}
     onChange={e=>change({eyeColor:e.target.value})}/>
   </label>
  </div>
 </section>
}

export default function HeadSculpt({p,update,modeTo,hideBeard,setHideBeard}){
 const t=useText()
 const values=sculptFor(p)
 function apply(patch){
  update(patch)
  modeTo('3D model')
 }
 const change=patch=>apply({sculpt:{...values,...patch}})
 return <div className="headSculpt">
  {beardStyle(p)!=='shaved'&&<label className="sculptHide">
   <input type="checkbox" aria-label={t('Hide facial hair')} checked={!!hideBeard}
    onChange={e=>{setHideBeard(e.target.checked);modeTo('3D model')}}/>{t('Hide facial hair')}{' '}<span>{t('Preview only')}</span>
  </label>}
  <Adjustments group="head" title={t('Head proportions')} controls={headControls} values={values} change={change}/>
  <Adjustments group="cheek" title={t('Cheeks')} controls={cheekControls} values={values} change={change}/>
  <Adjustments group="eye" title={t('Eyes')} controls={eyeControls} values={values} change={change}/>
  <Adjustments group="brow" title={t('Eyebrows')} controls={browControls} values={values} change={change}/>
  <Adjustments group="lash" title={t('Eyelashes')} controls={lashControls} values={values} change={change}/>
  <Adjustments group="ear" title={t('Ears')} controls={earControls} values={values} change={change}>
   <small>{t('Both ears move together.')}</small>
  </Adjustments>
  <Adjustments group="jaw" title={t('Jaw')} controls={jawControls} values={values} change={change}>
   <small>{t('Jaw angle raises or lowers the corners below the ears.')}</small>
  </Adjustments>
  <Adjustments group="chin" title={t('Chin')} controls={chinControls} values={values} change={change}/>
  <Adjustments group="neck" title={t('Neck')} controls={neckControls} values={values} change={change}/>
  <Adjustments group="lip" title={t('Lips')} controls={lipControls} values={values} change={change}>
   <select aria-label={t('Lip preset')} value={lipMode(p)} onChange={e=>apply(lipSettings(e.target.value))}>
    <option value="matched">{t('Photo match')}</option>
    <option value="relaxed">{t('Relaxed')}</option>
    <option value="previous">{t('Original shape')}</option>
   </select>
  </Adjustments>
  <Adjustments group="nose" title={t('Nose')} controls={noseControls} values={values} change={change}/>
  <EyeColor color={values.eyeColor?.toLowerCase()} change={change}/>
 </div>
}
