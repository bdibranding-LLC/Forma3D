import React,{useEffect,useRef,useState} from 'react'
import {LoaderCircle,RotateCcw,UserRoundPlus,X} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {api} from './storage.js'

const defaults={height:1.78,build:1,shoulders:1,shirt:'#28746f',skin:'#af7455'}
const shirts=['#28746f','#35496e','#a94536','#ceb566','#353338','#e8e4df']
const skinTones=['#5c382b','#84503a','#af7455','#c88d6e','#dfac8b','#efcbae']

function BodyDialog({p,close,addGenerated,s}){
 const dialog=useRef(),canvas=useRef(),preview=useRef()
 const previous=p.files.find(f=>f.enabled&&f.bodySettings)?.bodySettings
 const [settings,change]=useState(()=>({...defaults,...previous}))
 const [ready,setReady]=useState(false),[saving,save]=useState(false),[error,warn]=useState('')
 const patch=(key,value)=>change(old=>({...old,[key]:value}))
 useEffect(()=>{
  let live=true
  const element=dialog.current
  element.showModal()
  import('./bodyPreview.js').then(({previewBody})=>{
   if(!live)return
   preview.current=previewBody(canvas.current)
   setReady(true)
  }).catch(e=>{if(live)warn(e.message)})
  return ()=>{live=false;preview.current?.dispose();element.close()}
 },[])
 useEffect(()=>{
  if(!ready)return
  const frame=requestAnimationFrame(()=>preview.current.update(settings))
  return ()=>cancelAnimationFrame(frame)
 },[ready,settings])
 async function create(){
  if(!ready||saving)return
  save(true);warn('')
  try{
   const bytes=await preview.current.exportModel(settings)
   const {key}=await api('assets/glb','POST',new Blob([bytes],{type:'model/gltf-binary'}))
   addGenerated({stage:3,provider:'local',bodySettings:settings,asset:{key,size:bytes.byteLength}})
   close()
  }catch(e){warn(e.message);save(false)}
 }
 function slider(key,title,min,max,unit){
  return <label className="bodySlider">
   <span className="row">{title}<output>{Math.round(settings[key]*100)} {unit}</output></span>
   <input aria-label={title} type="range" min={min} max={max} value={Math.round(settings[key]*100)}
    onChange={e=>patch(key,+e.target.value/100)}/>
  </label>
 }
 function colors(key,title,options){
  return <div className="bodyPalette"><b>{title}</b><div>
   {options.map(c=><button key={c} aria-pressed={c===settings[key]} aria-label={title+' '+c}
    style={{backgroundColor:c}} onClick={()=>patch(key,c)}/>)}
   <input aria-label={title} type="color" value={settings[key]} onChange={e=>patch(key,e.target.value)}/>
  </div></div>
 }
 return <dialog ref={dialog} className="bodyDialog" aria-label={s('Local body','Cuerpo local')}
  onCancel={e=>{e.preventDefault();if(!saving)close()}}>
  <div className="modalInner">
   <div className="row"><h1>{s('Create body locally','Crear cuerpo localmente')}</h1>
    <button disabled={saving} className="icon" aria-label={s('Close','Cerrar')} onClick={close}><X/></button></div>
   <div className="bodyEditor">
    <div className="bodySample"><canvas ref={canvas} aria-label={s('Body preview','Vista previa del cuerpo')}/>
     <small>{s('Drag to rotate','Arrastra para girar')}</small>
    </div>
    <fieldset disabled={saving}>
     <p>{s('Build a static, clothed model on this computer. No credits or reference photo needed.',
      'Crea un modelo estático con ropa en este equipo. Sin créditos ni foto de referencia.')}</p>
     {slider('height',s('Height','Estatura'),150,210,'cm')}
     {slider('build',s('Build','Complexión'),80,120,'%')}
     {slider('shoulders',s('Shoulder width','Ancho de hombros'),80,120,'%')}
     {colors('skin',s('Skin tone','Tono de piel'),skinTones)}
     {colors('shirt',s('Shirt color','Color de camiseta'),shirts)}
     <button className="textButton" onClick={()=>{change(defaults);preview.current?.reset()}}><RotateCcw/>{s('Reset','Restablecer')}</button>
     {error&&<small role="alert" className="warning">{error}</small>}
     <button className="primary full" disabled={!ready||saving} onClick={create}>{saving?<LoaderCircle className="spin"/>:<UserRoundPlus/>}
      {p.source==='brandon'?s('Create new character','Crear personaje nuevo'):s('Add to character','Añadir al personaje')}</button>
    </fieldset>
   </div>
  </div>
 </dialog>
}
export default function LocalBody(props){
 const [visible,show]=useState(false)
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 return <>
  <button className="outline full genLaunch" disabled={props.loading} onClick={()=>show(true)}><UserRoundPlus/>{s('Create body locally','Crear cuerpo localmente')}</button>
  {visible&&<BodyDialog {...props} s={s} close={()=>show(false)}/>}
 </>
}
