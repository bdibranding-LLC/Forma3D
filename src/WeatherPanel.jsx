import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useState} from 'react'
import {CloudSun,ChevronDown} from 'lucide-react'
import {outdoorDefaults,pointLight,cinemaDefaults} from './atmosphereSettings.js'
import {usePreferences} from './preferences.jsx'
import TransformInput from './TransformInput.jsx'
export default function WeatherPanel({p,update,controls,notify}){
 const tr=translator(usePreferences().language),s=tr
 const [linked,set]=useState('')
 const a=p.atmosphere??outdoorDefaults
 const change=patch=>update(old=>({atmosphere:{...old.atmosphere??outdoorDefaults,...patch}}))
 const toggle=(key,label)=><label><input type="checkbox" checked={a[key]} onChange={e=>change({[key]:e.target.checked})}/>{label}</label>
 const field=(key,label,max,step=.1,min=0)=><label>{label}<TransformInput value={a[key]} min={min} max={max} step={step} change={v=>change({[key]:v})}/></label>
 async function link(file){
  try{
   if(!controls.current)return
   await controls.current.hdri(file)
   set(file?.name??'')
  }catch(e){notify(say(e.message))}
 }
 const c=a.cinema??cinemaDefaults
 const film=patch=>change({cinema:{...c,...patch}})
 const dial=(k,label,min=0,max=1,step=.01)=><label>{label}<TransformInput value={c[k]} min={min} max={max} step={step} change={v=>film({[k]:v})}/></label>
 return <><details className="sceneCameras weatherPanel">
  <summary><CloudSun/>{s('Lighting and weather')}<ChevronDown/></summary>
  {toggle('enabled',s('Enable scene effects'))}
  {a.enabled&&<>
   {toggle('sky',s('Sky and sunlight'))}
   {a.sky&&<>
    {toggle('animate',s('Animate time of day'))}
    <div className="filmFields">
     {field('hour',s('Hour'),24)}
     {a.animate&&field('endHour',s('End hour'),24)}
     {!linked&&field('clouds',s('Cloud cover'),1,.05)}
    </div>
   </>}
   <div className="filmFields">
    <label>{s('Weather')}<select value={a.weather} onChange={e=>change({weather:e.target.value})}>
     {['clear','rain','snow'].map((v,i)=><option key={v} value={v}>{[s('Clear##weather'),s('Rain'),s('Snow')][i]}</option>)}
    </select></label>
    {field('fog',s('Fog density'),.4,.005)}
    {a.weather!=='clear'&&field('amount',s('Intensity'),1,.05)}
    {field('seconds',s('Duration (s)'),600,.5,.1)}
   </div>
   <label><input type="checkbox" checked={!!a.response} onChange={e=>change({response:e.target.checked,breeze:a.breeze??4})}/>
    {s('Surface weather and wind')}</label>
   {a.response&&<>
    <div className="filmFields">{field('breeze',s('Foliage wind (m/s)'),20,.5)}</div>
    <small>{s('Rain collects on soil, fabric and glass over the duration above. Play or scrub to see it build.')}</small>
   </>}
   <label className="hdrLink">{s('Local HDRI · .hdr')}
    <input type="file" accept=".hdr" onChange={e=>{const file=e.target.files[0];if(file)link(file);e.target.value=''}}/>
   </label>
   {linked&&<>
    <div className="filmFields">{field('hdr',s('HDR intensity'),8)}{field('rotation',s('Rotation (°)'),180,5,-180)}</div>
    <button className="textButton" onClick={()=>link(null)}>{s('Unlink')} · {linked}</button>
   </>}
   <small>{s('Effects appear in scene preview and movie renders. Relink your HDRI after reopening.')}</small>
   {a.lights.map((l,i)=>{
    const patch=x=>change({lights:a.lights.map((v,j)=>j===i?{...v,...x}:v)})
    const point=(key,label)=><div><small>{label}</small><div className="filmFields coords">
     {l[key].map((v,k)=><label key={k}>{'XYZ'[k]}<TransformInput value={v} min={-10000} max={10000} step={.1}
      change={n=>patch({[key]:l[key].map((m,j)=>k===j?n:m)})}/></label>)}
    </div></div>
    return <div className="filmShot" key={i}>
     <div className="row"><strong>{s('Light##lamp')} {i+1}</strong><button className="textButton" onClick={()=>change({lights:a.lights.filter((_,j)=>j!==i)})}>{s('Remove')}</button></div>
     <div className="filmFields">
      <label>{tr('Color')}<input type="color" value={l.color} onChange={e=>patch({color:e.target.value})}/></label>
      <label>{s('Power (cd)')}<TransformInput value={l.power} min={0} max={5000} step={1} change={power=>patch({power})}/></label>
      <label>{s('Cycles radius (m)')}<TransformInput value={l.radius??.075} min={0} max={2} step={.005} change={radius=>patch({radius})}/></label>
     </div>
     {point('position',s('Position (m)'))}
     <label><input type="checkbox" checked={l.moving} onChange={e=>patch({moving:e.target.checked})}/>{s('Animate light')}</label>
     {l.moving&&<>{point('end',s('End position (m)'))}
      <div className="filmFields"><label>{s('End power')}<TransformInput value={l.endPower} min={0} max={5000} change={endPower=>patch({endPower})}/></label></div></>}
    </div>
   })}
   <button className="outline full" disabled={a.lights.length>=8} onClick={()=>change({lights:[...a.lights,pointLight()]})}>{s('Add point light')}</button>
  </>}
 </details>
 <details className="sceneCameras filmOptics">
  <summary>{s('Cinema camera')}<ChevronDown/></summary>
  <label><input type="checkbox" checked={c.enabled} onChange={e=>film({enabled:e.target.checked})}/>{s('Enable film look')}</label>
  {c.enabled&&<>
   <div className="filmFields">
    <label>{s('Lens (mm)')}<select value={c.lens} onChange={e=>film({lens:+e.target.value})}>
     <option value={0}>{s('As framed')}</option>
     {[18,24,35,50,65,85,105,135].map(v=><option key={v} value={v}>{v} mm</option>)}
    </select></label>
    <label>{s('Color grade')}<select value={c.grade} onChange={e=>film({grade:e.target.value})}>
     {['neutral','amber','blue','silver'].map((v,i)=><option key={v} value={v}>{[s('Neutral'),s('Amber'),s('Blue hour'),s('Silver')][i]}</option>)}
    </select></label>
    {dial('ev',s('Exposure (EV)'),-3,3,.1)}
    {dial('handheld',s('Handheld'))}
    {dial('distortion',s('Distortion'),-1,1)}
    {dial('vignette',s('Vignette'))}
    {dial('grain',s('Film grain'))}
   </div>
   <small>{s('Lens uses a 20.25 mm sensor height. Add camera cuts for handheld motion in exported scenes. Use movie samples for focus and shutter blur.')}</small>
   <button className="textButton" onClick={()=>film({...cinemaDefaults,enabled:true})}>{s('Reset camera effects')}</button>
  </>}
 </details></>
}
