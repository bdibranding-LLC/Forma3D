import React,{useState} from 'react'
import {CloudSun,ChevronDown} from 'lucide-react'
import {outdoorDefaults,pointLight,cinemaDefaults} from './atmosphereSettings.js'
import {usePreferences} from './preferences.jsx'
import TransformInput from './TransformInput.jsx'
export default function WeatherPanel({p,update,controls,notify}){
 const es=usePreferences().language==='es',s=(a,b)=>es?b:a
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
  }catch(e){notify(e.message)}
 }
 const c=a.cinema??cinemaDefaults
 const film=patch=>change({cinema:{...c,...patch}})
 const dial=(k,label,min=0,max=1,step=.01)=><label>{label}<TransformInput value={c[k]} min={min} max={max} step={step} change={v=>film({[k]:v})}/></label>
 return <><details className="sceneCameras weatherPanel">
  <summary><CloudSun/>{s('Lighting and weather','Iluminación y clima')}<ChevronDown/></summary>
  {toggle('enabled',s('Enable scene effects','Activar efectos'))}
  {a.enabled&&<>
   {toggle('sky',s('Sky and sunlight','Cielo y sol'))}
   {a.sky&&<>
    {toggle('animate',s('Animate time of day','Animar hora del día'))}
    <div className="filmFields">
     {field('hour',s('Hour','Hora'),24)}
     {a.animate&&field('endHour',s('End hour','Hora final'),24)}
     {!linked&&field('clouds',s('Cloud cover','Nubosidad'),1,.05)}
    </div>
   </>}
   <div className="filmFields">
    <label>{s('Weather','Clima')}<select value={a.weather} onChange={e=>change({weather:e.target.value})}>
     {['clear','rain','snow'].map((v,i)=><option key={v} value={v}>{s(['Clear','Rain','Snow'][i],['Despejado','Lluvia','Nieve'][i])}</option>)}
    </select></label>
    {field('fog',s('Fog density','Densidad de niebla'),.4,.005)}
    {a.weather!=='clear'&&field('amount',s('Intensity','Intensidad'),1,.05)}
    {field('seconds',s('Duration (s)','Duración (s)'),600,.5,.1)}
   </div>
   <label><input type="checkbox" checked={!!a.response} onChange={e=>change({response:e.target.checked,breeze:a.breeze??4})}/>
    {s('Surface weather and wind','Clima en superficies y viento')}</label>
   {a.response&&<>
    <div className="filmFields">{field('breeze',s('Foliage wind (m/s)','Viento en hojas (m/s)'),20,.5)}</div>
    <small>{s('Rain collects on soil, fabric and glass over the duration above. Play or scrub to see it build.','El agua se acumula en suelo, tela y cristal durante el tiempo indicado. Reproduce o desplaza el cursor.')}</small>
   </>}
   <label className="hdrLink">{s('Local HDRI · .hdr','HDRI local · .hdr')}
    <input type="file" accept=".hdr" onChange={e=>{const file=e.target.files[0];if(file)link(file);e.target.value=''}}/>
   </label>
   {linked&&<>
    <div className="filmFields">{field('hdr',s('HDR intensity','Potencia HDR'),8)}{field('rotation',s('Rotation (°)','Giro (°)'),180,5,-180)}</div>
    <button className="textButton" onClick={()=>link(null)}>{s('Unlink','Quitar')} · {linked}</button>
   </>}
   <small>{s('Effects appear in scene preview and movie renders. Relink your HDRI after reopening.','Los efectos se ven en escena y película. Vuelve a enlazar el HDRI al abrir.')}</small>
   {a.lights.map((l,i)=>{
    const patch=x=>change({lights:a.lights.map((v,j)=>j===i?{...v,...x}:v)})
    const point=(key,label)=><div><small>{label}</small><div className="filmFields coords">
     {l[key].map((v,k)=><label key={k}>{'XYZ'[k]}<TransformInput value={v} min={-10000} max={10000} step={.1}
      change={n=>patch({[key]:l[key].map((m,j)=>k===j?n:m)})}/></label>)}
    </div></div>
    return <div className="filmShot" key={i}>
     <div className="row"><strong>{s('Light','Luz')} {i+1}</strong><button className="textButton" onClick={()=>change({lights:a.lights.filter((_,j)=>j!==i)})}>{s('Remove','Eliminar')}</button></div>
     <div className="filmFields">
      <label>Color<input type="color" value={l.color} onChange={e=>patch({color:e.target.value})}/></label>
      <label>{s('Power (cd)','Potencia (cd)')}<TransformInput value={l.power} min={0} max={5000} step={1} change={power=>patch({power})}/></label>
      <label>{s('Cycles radius (m)','Radio en Cycles (m)')}<TransformInput value={l.radius??.075} min={0} max={2} step={.005} change={radius=>patch({radius})}/></label>
     </div>
     {point('position',s('Position (m)','Posición (m)'))}
     <label><input type="checkbox" checked={l.moving} onChange={e=>patch({moving:e.target.checked})}/>{s('Animate light','Animar luz')}</label>
     {l.moving&&<>{point('end',s('End position (m)','Posición final (m)'))}
      <div className="filmFields"><label>{s('End power','Potencia final')}<TransformInput value={l.endPower} min={0} max={5000} change={endPower=>patch({endPower})}/></label></div></>}
    </div>
   })}
   <button className="outline full" disabled={a.lights.length>=8} onClick={()=>change({lights:[...a.lights,pointLight()]})}>{s('Add point light','Añadir luz puntual')}</button>
  </>}
 </details>
 <details className="sceneCameras filmOptics">
  <summary>{s('Cinema camera','Cámara de cine')}<ChevronDown/></summary>
  <label><input type="checkbox" checked={c.enabled} onChange={e=>film({enabled:e.target.checked})}/>{s('Enable film look','Activar estilo de cine')}</label>
  {c.enabled&&<>
   <div className="filmFields">
    <label>{s('Lens (mm)','Lente (mm)')}<select value={c.lens} onChange={e=>film({lens:+e.target.value})}>
     <option value={0}>{s('As framed','Encuadre original')}</option>
     {[18,24,35,50,65,85,105,135].map(v=><option key={v} value={v}>{v} mm</option>)}
    </select></label>
    <label>{s('Color grade','Color')}<select value={c.grade} onChange={e=>film({grade:e.target.value})}>
     {['neutral','amber','blue','silver'].map((v,i)=><option key={v} value={v}>{s(['Neutral','Amber','Blue hour','Silver'][i],['Neutro','Ámbar','Hora azul','Plata'][i])}</option>)}
    </select></label>
    {dial('ev',s('Exposure (EV)','Exposición (EV)'),-3,3,.1)}
    {dial('handheld',s('Handheld','Pulso'))}
    {dial('distortion',s('Distortion','Distorsión'),-1,1)}
    {dial('vignette',s('Vignette','Viñeta'))}
    {dial('grain',s('Film grain','Grano'))}
   </div>
   <small>{s('Lens uses a 20.25 mm sensor height. Add camera cuts for handheld motion in exported scenes. Use movie samples for focus and shutter blur.','Altura del sensor de 20,25 mm. Añade planos para animar el pulso en escenas exportadas.')}</small>
   <button className="textButton" onClick={()=>film({...cinemaDefaults,enabled:true})}>{s('Reset camera effects','Restablecer efectos')}</button>
  </>}
 </details></>
}
