import React,{useState} from 'react'
import {ArrowDown,ArrowUp,Eye,EyeOff,Layers2,Trash2} from 'lucide-react'
import TransformInput from './TransformInput.jsx'
import {copyCount,maxCopies,maxModifiers,modifierTypes,newModifier,validModifiers} from './modifiers.js'

const names={stretch:'Stretch',mirror:'Mirror',pattern:'Pattern',align:'Align'}
const edges=[['min','Low edge'],['center','Center'],['max','High edge']]
const axes=['x','y','z']

export function VectorField({label,value,onChange,min,max}){
 return <div>
  <small>{label}</small>
  <div className="vector">{value.map((n,i)=><label key={i}>{'XYZ'[i]}
   <TransformInput step=".01" min={min} max={max} value={n} aria-label={label+' '+'XYZ'[i]}
    change={next=>onChange(value.map((v,k)=>i===k?next:v))}/>
  </label>)}</div>
 </div>
}

function AxisSelect({t,label,value,onChange}){
 return <label className="field">{label}
  <select value={value} onChange={e=>onChange(e.target.value)}>
   {axes.map(axis=><option key={axis} value={axis}>{t('{axis} axis',{axis:axis.toUpperCase()})}</option>)}
  </select>
 </label>
}

function Fields({t,step,set}){
 if(step.type==='stretch')return <VectorField label={t('Stretch by axis')} value={step.size} min={.01} max={100} onChange={size=>set({size})}/>
 if(step.type==='mirror')return <>
  <div className="modifierPair">
   <AxisSelect t={t} label={t('Across##mirror')} value={step.axis} onChange={axis=>set({axis})}/>
   <label className="field">{t('Mirror line')}
    <select value={step.at} onChange={e=>set({at:e.target.value})}>
     {edges.map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}
     <option value="origin">{t('Model origin')}</option>
    </select>
   </label>
  </div>
  <label className="genCheck"><input type="checkbox" checked={step.keep} onChange={e=>set({keep:e.target.checked})}/>{t('Keep the original side')}</label>
 </>
 if(step.type==='pattern')return <div className="modifierPair three">
  <label className="field">{t('Copies')}
   <TransformInput step="1" min={2} max={32} value={step.count} aria-label={t('Copies')} change={count=>set({count:Math.round(count)})}/>
  </label>
  <AxisSelect t={t} label={t('Along')} value={step.axis} onChange={axis=>set({axis})}/>
  <label className="field">{t('Gap (m)')}
   <TransformInput step=".01" min={-10000} max={10000} value={step.gap} aria-label={t('Gap (m)')} change={gap=>set({gap})}/>
  </label>
 </div>
 return <div className="modifierAxes">{axes.map(axis=><label key={axis}>{axis.toUpperCase()}
  <select aria-label={t('Align on {axis}',{axis:axis.toUpperCase()})} value={step[axis]??''} onChange={e=>set({[axis]:e.target.value||undefined})}>
   <option value="">{t('Leave')}</option>
   {edges.map(([key,label])=><option key={key} value={key}>{t(label)}</option>)}
  </select>
 </label>)}</div>
}

// The steps run from top to bottom. An older project's single stretch is shown
// as the last step, which is where it has always been applied.
export default function ModifierStack({file,change,t}){
 const [warning,warn]=useState('')
 const edits=file.objectEdits||{}
 const stack=[...(edits.modifiers??[]),...(edits.size?[{type:'stretch',size:edits.size}]:[])]
 const copies=copyCount(stack)
 function save(next){
  if(next.length&&!validModifiers(next)){
   warn(copyCount(next)>maxCopies?t('That would make more than {count} copies.',{count:maxCopies}):t('Choose at least one axis to align.'))
   return
  }
  warn('')
  change({modifiers:next.length?next:undefined,size:undefined})
 }
 const replace=(i,step)=>save(stack.map((old,k)=>k===i?step:old))
 function set(i,patch){
  const step={...stack[i],...patch}
  for(const key of Object.keys(step))if(step[key]===undefined)delete step[key]
  replace(i,step)
 }
 function move(i,by){
  const next=[...stack]
  next.splice(i+by,0,...next.splice(i,1))
  save(next)
 }
 function toggle(i){
  const {off,...step}=stack[i]
  replace(i,off?step:{...step,off:true})
 }
 return <section className="objectGroup modifierStack">
  <div className="row"><strong><Layers2/>{t('Modifiers')}</strong>
   <button className="textButton" disabled={!stack.length} onClick={()=>save([])}>{t('Reset shape')}</button>
  </div>
  {stack.length>0&&<ol>{stack.map((step,i)=>{
   const name=t(names[step.type])
   return <li key={i} className={step.off?'off':''}>
    <div className="row"><b>{i+1}. {name}</b><span className="modifierTools">
     <button className="icon" disabled={!i} title={t('Move up')} aria-label={t('Move {name} up',{name})} onClick={()=>move(i,-1)}><ArrowUp/></button>
     <button className="icon" disabled={i===stack.length-1} title={t('Move down')} aria-label={t('Move {name} down',{name})} onClick={()=>move(i,1)}><ArrowDown/></button>
     <button className="icon" aria-pressed={!step.off} title={t(step.off?'Turn on':'Turn off')} aria-label={t(step.off?'Turn {name} on':'Turn {name} off',{name})} onClick={()=>toggle(i)}>{step.off?<EyeOff/>:<Eye/>}</button>
     <button className="icon" title={t('Remove')} aria-label={t('Remove {name}',{name})} onClick={()=>save(stack.filter((_,k)=>k!==i))}><Trash2/></button>
    </span></div>
    {!step.off&&<Fields t={t} step={step} set={patch=>set(i,patch)}/>}
   </li>
  })}</ol>}
  <label className="field">{t('Add a step')}
   <select value="" disabled={stack.length>=maxModifiers} onChange={e=>{if(e.target.value)save([...stack,newModifier(e.target.value)])}}>
    <option value="">{t(stack.length>=maxModifiers?'The list is full':'Choose…')}</option>
    {modifierTypes.map(type=><option key={type} value={type}>{t(names[type])}</option>)}
   </select>
  </label>
  {warning&&<small role="alert" className="warning">{warning}</small>}
  <small>{copies>1?t('{count} copies of the model.',{count:copies})+' ':''}{t('Steps run from top to bottom. The imported model is never changed.')}</small>
 </section>
}
