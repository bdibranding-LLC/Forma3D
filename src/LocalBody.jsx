import React,{useEffect,useRef,useState} from 'react'
import {LoaderCircle,RotateCcw,UserRoundPlus,X,ZoomIn,ZoomOut} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {api} from './storage.js'
import {bodyChoices,bodyDefaults} from './bodyOptions.js'
import './bodyDetail.css'

const shirts=['#28746f','#35496e','#a94536','#ceb566','#353338','#e8e4df']
const skinTones=['#5c382b','#84503a','#af7455','#c88d6e','#dfac8b','#efcbae']
const pants=['#283243','#3e5067','#635343','#787654','#323033','#bfb8ac']
const hairColors=['#251f20','#563625','#813e2e','#b17a42','#dfc89b','#a4a2a0']
const eyeColors=['#352322','#4e3328','#996330','#587356','#5a809a','#81949b']
const sections={body:['Body','Cuerpo'],head:['Head','Cabeza'],hair:['Hair','Pelo'],outfit:['Outfit','Ropa']}
const closeUp=section=>section==='head'||section==='hair'

function BodyDialog({p,close,addGenerated,s,initialSection='body'}){
 const dialog=useRef(),canvas=useRef(),preview=useRef()
 const bodies=p.files.filter(f=>f.enabled&&f.bodySettings)
 const previous=(bodies.find(f=>f.key===p.active)??bodies[0])?.bodySettings
 const [settings,change]=useState(()=>({...bodyDefaults,...previous}))
 const [section,setSection]=useState(initialSection),[portrait,zoom]=useState(closeUp(initialSection))
 const [ready,setReady]=useState(false),[saving,save]=useState(false),[error,warn]=useState('')
 const [triangles,setTriangles]=useState(null)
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
  const frame=requestAnimationFrame(()=>{
   try{setTriangles(preview.current.update(settings,portrait));warn('')}
   catch(e){setTriangles(null);warn(e.message)}
  })
  return ()=>cancelAnimationFrame(frame)
 },[ready,settings,portrait])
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
 function choices(key,title,metric){
  return <div className="bodyChoices" role="group" aria-label={title}>
   <strong>{title}{metric}</strong>
   {Object.entries(bodyChoices[key]).map(([value,label])=>
    <button key={value} aria-pressed={settings[key]===value} onClick={()=>patch(key,value)}>{s(...label)}</button>)}
  </div>
 }
 return <dialog ref={dialog} className="bodyDialog" aria-label={s('Local body','Cuerpo local')}
  onCancel={e=>{e.preventDefault();if(!saving)close()}}>
  <div className="modalInner">
   <div className="row"><h1>{s('Create body locally','Crear cuerpo localmente')}</h1>
    <button disabled={saving} className="icon" aria-label={s('Close','Cerrar')} onClick={close}><X/></button></div>
   <div className="bodyEditor">
    <div className="bodySample"><canvas ref={canvas} aria-label={s('Body preview','Vista previa del cuerpo')}/>
     <div className="bodyView row">
      <small>{s('Drag to rotate','Arrastra para girar')}</small>
      <button onClick={()=>zoom(!portrait)}>{portrait?<ZoomOut/>:<ZoomIn/>}
       {portrait?s('Full body','Cuerpo entero'):s('Face','Cara')}</button>
     </div>
    </div>
    <fieldset disabled={saving}>
     <div className="bodyDetail">
      {choices('detail',s('Mesh detail','Detalle de malla'),
       <output aria-live="polite">{triangles==null?'…':
        triangles.toLocaleString(s('en-US','es-ES'))+s(' triangles',' triángulos')}</output>)}
      <small>{previous?s('Creates a new body and keeps the previous one in your files.',
       'Crea un cuerpo nuevo y conserva el anterior en tus archivos.'):
       s('Build offline without a photo or credits.','Crea sin conexión, sin foto ni créditos.')}</small>
     </div>
     <div className="bodySections" role="group" aria-label={s('Customize character','Personalizar personaje')}>
      {Object.entries(sections).map(([key,label])=>
       <button key={key} aria-pressed={section===key} onClick={()=>{setSection(key);zoom(closeUp(key))}}>{s(...label)}</button>)}
     </div>
     {section==='body'&&<>
      {slider('height',s('Height','Estatura'),150,210,'cm')}
      {slider('build',s('Build','Complexión'),80,120,'%')}
      {slider('shoulders',s('Shoulder width','Ancho de hombros'),80,120,'%')}
      {colors('skin',s('Skin tone','Tono de piel'),skinTones)}
     </>}
     {section==='head'&&<>
      {choices('head',s('Head shape','Forma de la cabeza'))}
      {colors('skin',s('Skin tone','Tono de piel'),skinTones)}
      {colors('eyes',s('Eye color','Color de ojos'),eyeColors)}
     </>}
     {section==='hair'&&<>
      {choices('hair',s('Hairstyle','Peinado'))}
      {settings.hair!=='bald'&&colors('hairColor',s('Hair color','Color de pelo'),hairColors)}
     </>}
     {section==='outfit'&&<>
      {choices('outfit',s('Starter outfit','Conjunto básico'))}
      {colors('shirt',s('Shirt color','Color de camiseta'),shirts)}
      {colors('pants',s('Pants color','Color de pantalón'),pants)}
     </>}
     <button className="textButton" onClick={()=>{change(bodyDefaults);preview.current?.reset()}}><RotateCcw/>{s('Reset all','Restablecer todo')}</button>
     {error&&<small role="alert" className="warning">{error}</small>}
     <button className="primary full" disabled={!ready||saving||triangles==null} onClick={create}>{saving?<LoaderCircle className="spin"/>:<UserRoundPlus/>}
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
  <button className="outline full genLaunch" disabled={props.loading} onClick={()=>show(true)}><UserRoundPlus/>
   {props.initialSection?s('Create character offline','Crear personaje sin conexión'):s('Create body locally','Crear cuerpo localmente')}</button>
  {visible&&<BodyDialog {...props} s={s} close={()=>show(false)}/>}
 </>
}
