import React,{createContext,useContext,useState} from 'react'
import {Save} from 'lucide-react'
import {translator} from './locale.js'
import {usePreferences} from './preferences.jsx'

// Saved hair and pose presets, shared by every project in the workspace.
export const Presets=createContext({list:[],save(){},remove(){}})
export const attempt=make=>{try{return make()}catch{return null}}

export function PresetBar({kind,label,current,apply}){
 const {list,save,remove}=useContext(Presets),t=translator(usePreferences().language)
 const [name,rename]=useState(''),[chosen,choose]=useState(''),[error,warn]=useState('')
 const mine=list.filter(p=>p.kind===kind),selected=mine.find(p=>p.id===chosen)
 const taken=mine.some(p=>p.name.toLowerCase()===name.trim().toLowerCase())
 function run(task){
  try{task();warn('')}catch(e){warn(t(e.message))}
 }
 return <section className="presetBar" aria-label={label}>
  <strong>{label}</strong>
  {mine.length>0&&<div className="row">
   <select aria-label={t('Saved presets')} value={selected?chosen:''} onChange={e=>{
    const next=mine.find(p=>p.id===e.target.value)
    choose(e.target.value)
    if(next)run(()=>apply(next.data))
   }}>
    <option value="">{t('Use a saved preset…')}</option>
    {mine.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
   </select>
   {selected&&<button type="button" className="textButton" onClick={()=>{remove(selected.id);choose('')}}>{t('Remove')}</button>}
  </div>}
  <div className="row">
   <input maxLength={60} aria-label={t('Preset name')} placeholder={t('Preset name')} value={name} onChange={e=>rename(e.target.value)}/>
   <button type="button" className="outline" disabled={!current||!name.trim()} onClick={()=>run(()=>{save(kind,name.trim(),current);rename('')})}>
    <Save/>{t(taken?'Replace':'Save preset')}</button>
  </div>
  {error&&<small className="warning" role="alert">{error}</small>}
 </section>
}
