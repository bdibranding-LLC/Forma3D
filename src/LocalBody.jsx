import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {LoaderCircle,RotateCcw,Undo2,UserRoundPlus,X,ZoomIn,ZoomOut} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {createRenderer,gpuCharacters} from './gpuRenderer.js'
import {api} from './storage.js'
import {bodyChoices,bodyDefaults,portraitPreviewSize,portraitMapSize,filmDefaults,filmBeards} from './bodyOptions.js'
import {portraitNames,portraitPerson} from './portraitPeople.js'
import {complexionDefaults,newPattern,noseDefaults,featureDefaults} from './portraitOptions.js'
import {PortraitControls,PortraitLens,FaceProportions} from './PortraitControls.jsx'
import './bodyDetail.css'
import './portraitControls.css'
import ExpressionSheet from './ExpressionSheet.jsx'
import PhotoLikeness from './PhotoLikeness.jsx'
import GarmentControls from './GarmentControls.jsx'
import {expressions} from './expressionSheet.js'

const shirts=['#28746f','#35496e','#a94536','#ceb566','#353338','#e8e4df']
const skinTones=['#5c382b','#84503a','#af7455','#c88d6e','#dfac8b','#efcbae']
const portraitTones=['#43291e','#502c23','#5c382b','#703e2e','#84503a','#965838','#a96a48','#af7455',
 '#bd8164','#c88d6e','#d19977','#dba27c','#dfac8b','#e6b79a','#efcbae','#f5d6c2']
const pants=['#283243','#3e5067','#635343','#787654','#323033','#bfb8ac']
const hairColors=['#251f20','#563625','#813e2e','#b17a42','#dfc89b','#a4a2a0']
const eyeColors=['#352322','#4e3328','#996330','#587356','#5a809a','#81949b']
const sections={body:['Body','Cuerpo'],head:['Head'],hair:['Hair'],outfit:['Outfit']}
const portraitSections={body:sections.body,head:sections.head,skin:['Skin'],nose:['Nose'],hair:sections.hair,outfit:sections.outfit}
const inspecting=section=>section==='skin'||section==='nose'
const closeUp=section=>section==='head'||section==='hair'||inspecting(section)

const facialControls={
 definition:['Feature definition'],asymmetry:['Facial asymmetry'],
 maturity:['Maturity and creases'],freckles:['Freckles'],
 vascularity:['Vein visibility'],sweat:['Perspiration']
}
const strandControls={
 strands:['Fine strands'],flyaways:['Flyaways'],
 lashes:['Brows and lashes']
}
function FilmControls({film,hair,cut,s,onChange}){
 const data={...filmDefaults,...film}
 const update=(key,value)=>onChange({...data,[key]:value})
 return <details className="designControls" open>
  <summary>{hair?s('Strand detail'):s('Face and skin')}</summary>
  {hair&&<label>{s('Facial hair')}
   <select value={data.beard} onChange={e=>update('beard',e.target.value)}>
    {Object.entries(filmBeards).map(([key,title])=><option key={key} value={key}>{s(...title)}</option>)}
   </select>
  </label>}
  {Object.entries(hair?strandControls:facialControls).map(([key,title])=>
   hair&&cut==='bald'&&key!=='lashes'?null:
   <label className="bodySlider" key={key}>
    <span className="row">{s(...title)}<output>{Math.round(data[key]*100)}%</output></span>
    <input type="range" aria-label={s(...title)} min={key==='asymmetry'?-100:0} max="100" step="5"
     value={Math.round(data[key]*100)} onChange={e=>update(key,+e.target.value/100)}/>
   </label>)}
  <small>{hair?s('For moving tips, enable hair simulation in your scene. Extra strands increase the triangle count.'):
   s('Turn the head to check the profile. Fine skin detail is clearest in the saved 4K maps.')}</small>
 </details>
}

function BodyDialog({p,close,addGenerated,s,initialSection='body'}){
 const {quality,webgpu}=usePreferences()
 const dialog=useRef(),canvas=useRef(),preview=useRef(),discard=useRef()
 const bodies=p.files.filter(f=>f.enabled&&f.bodySettings)
 const previous=(bodies.find(f=>f.key===p.active)??bodies[0])?.bodySettings
 const [initial]=useState(()=>({...bodyDefaults,...previous}))
 const lastFilm=useRef(initial.film??filmDefaults)
 const [settings,change]=useState(initial),[beforeReset,remember]=useState(null)
 const [fitting,setFitting]=useState(false)
 const [section,setSection]=useState(initialSection),[portrait,zoom]=useState(closeUp(initialSection))
 const [view,inspect]=useState(initialSection==='skin'?'cheek':initialSection==='nose'?'front':'face')
 const [resolution,setResolution]=useState('')
 const detailed=settings.detail==='portrait',feature=detailed&&inspecting(section)
 const lens=portrait&&(feature||detailed&&section==='head'&&settings.features)?view:undefined
 const [ready,setReady]=useState(false),[saving,save]=useState(false),[error,warn]=useState('')
 const [triangles,setTriangles]=useState(null)
 const [expression,select]=useState('neutral'),[strength,setStrength]=useState(100)
 const [comparing,compare]=useState(false)
 function resetPose(){select('neutral');setStrength(100)}
 function choosePerson(name){
  // Switching between people must not erase the original custom design.
  if(!beforeReset?.person)remember({settings,expression,strength,section,portrait,person:true})
  const next=portraitPerson(name)
  lastFilm.current=next.film
  change(next);resetPose();setSection('head');inspect('face');zoom(true);preview.current?.reset()
 }
 function requestClose(){
  if(saving)return
  if(beforeReset||Object.keys({...settings,...initial}).some(key=>settings[key]!==initial[key]))discard.current.showModal()
  else close()
 }
 function reset(){
  if(beforeReset){
   inspect('face');change(beforeReset.settings);select(beforeReset.expression);setStrength(beforeReset.strength)
   lastFilm.current=beforeReset.settings.film??filmDefaults
   if(beforeReset.person){setSection(beforeReset.section);zoom(beforeReset.portrait)}
   remember(null)
   return
  }
  if(Object.keys(settings).some(key=>settings[key]!==bodyDefaults[key]))
   remember({settings,expression,strength})
  lastFilm.current=filmDefaults
  if(inspecting(section)){setSection('head');zoom(true)}
  change(bodyDefaults);resetPose();preview.current?.reset()
 }
 function patch(key,value){
  if(key==='detail'){resetPose();inspect('face')}
  if(settings[key]!==value)remember(null)
  if(key==='detail'){
   if(value==='portrait'&&initial.detail!=='portrait'){
    change({...settings,detail:value,features:settings.features??{...featureDefaults},nose:settings.nose??{...noseDefaults},
     complexion:settings.complexion??{...complexionDefaults,seed:newPattern()}})
    return
   }
   if(inspecting(section))setSection('head')
  }
  change(old=>({...old,[key]:value}))
 }
 useEffect(()=>{
  let live=true
  const element=dialog.current
  element.showModal()
  // WebGPU only through the developer switch, like the main character view.
  const gpu=webgpu&&gpuCharacters()?Promise.all([createRenderer({webgpu:true,canvas:canvas.current,alpha:true,antialias:true}),
   import('./nodeMaterials.js')]).then(([made,nodes])=>{
    canvas.current?.setAttribute('data-renderer',made.kind)
    return {made,swap:made.kind==='webgpu'?{renderer:made.renderer,nodeMaterial:nodes.nodeMaterial}:undefined}
   }):null
  Promise.all([import('./bodyPreview.js'),gpu]).then(([{previewBody},started])=>{
   if(!live){started?.made.renderer.dispose();return}
   // A WebGL renderer that was made as the fallback already owns the canvas.
   if(started&&!started.swap)started.made.renderer.dispose()
   preview.current=previewBody(canvas.current,quality,setResolution,started?.swap)
   setReady(true)
  }).catch(e=>{if(live)warn(say(e.message))})
  return ()=>{live=false;preview.current?.dispose();element.close()}
 },[])
 useEffect(()=>{
  if(!ready)return
  // Rebuild a detailed face once the slider settles. Export always uses
  // the latest settings, even if the preview callback is still pending.
  const previous=preview.current.parameters
  // Garment design and likeness edits also rebuild the whole body, in either detail mode.
  const pendingDetail=detailed&&['film','nose','complexion','features'].some(key=>settings[key]!==previous?.[key])
   ||!!previous&&['design','likeness'].some(key=>settings[key]!==previous[key])
  const refresh=()=>{
   try{setTriangles(preview.current.update(settings,portrait,expression,strength/100,true,lens));warn('')}
   catch(e){setTriangles(null);warn(say(e.message))}
  }
  if(pendingDetail){
   const timer=setTimeout(refresh,115)
   return ()=>clearTimeout(timer)
  }
  const frame=requestAnimationFrame(refresh)
  return ()=>cancelAnimationFrame(frame)
 },[ready,settings,portrait,expression,strength,lens])
 async function create(){
  if(!ready||saving||fitting)return
  save(true);warn('')
  try{
   const bytes=await preview.current.exportModel(settings)
   const {key}=await api('assets/glb','POST',new Blob([bytes],{type:'model/gltf-binary'}))
   addGenerated({stage:3,provider:'local',bodySettings:settings,asset:{key,size:bytes.byteLength}})
   close()
  }catch(e){warn(say(e.message));save(false)}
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
   {options.map(c=><button key={c} aria-pressed={c===settings[key].toLowerCase()} aria-label={title+' '+c}
    style={{backgroundColor:c}} onClick={()=>patch(key,c)}/>)}
   <input aria-label={title} type="color" value={settings[key]} onChange={e=>patch(key,e.target.value)}/>
  </div></div>
 }
 function choices(key,title,metric){
  return <div className="bodyChoices" role="group" aria-label={title}>
   <strong>{title}{metric}</strong>
   {Object.entries(bodyChoices[key]).map(([value,label])=>
    <button key={value} aria-pressed={settings[key]===value} onClick={()=>{
     patch(key,value)
     if(key==='detail'&&value==='portrait'){setSection('head');zoom(true)}
    }}>{s(...label)}</button>)}
  </div>
 }
 return <><dialog ref={dialog} className={'bodyDialog'+(detailed?' portraitDialog':'')} aria-label={s('Local body')}
  onCancel={e=>{e.preventDefault();requestClose()}}>
  <div className="modalInner">
   <div className="row"><h1>{s('Create body locally')}</h1>
    <button disabled={saving} className="icon" aria-label={s('Close')} onClick={requestClose}><X/></button></div>
   <div className="bodyEditor">
    <div className="bodySample"><canvas ref={canvas} aria-label={s('Body preview')}/>
     {lens&&<PortraitLens s={s} view={view} status={resolution} inspect={inspect}/>}
     <div className="bodyView row">
      <small>{s('Drag to rotate')}</small>
      <button onClick={()=>zoom(!portrait)}>{portrait?<ZoomOut/>:<ZoomIn/>}
       {portrait?s('Full body'):feature?s('Close-up'):s('Face')}</button>
     </div>
    </div>
    <fieldset disabled={saving||fitting}>
     <div className="bodyDetail">
      {choices('detail',s('Mesh detail'),
       <output aria-live="polite">{triangles==null?'…':
        triangles.toLocaleString(s('en-US'))+s(' triangles')}</output>)}
      {settings.detail==='portrait'&&<div className="bodyChoices portraitPeople" role="group" aria-label={s('People')}>
       <strong>{s('People')}{beforeReset?.person&&<button onClick={reset}><Undo2/>{s('Undo')}</button>}</strong>
       {portraitNames.map(name=><button key={name} onClick={()=>choosePerson(name)}>{name}</button>)}
      </div>}
      {detailed&&!feature&&<small>{s('For Juniper and Slate, choose Open .forma3d → Scanned people.')}</small>}
      {settings.detail==='portrait'&&<label className="filmSwitch">
       <input type="checkbox" aria-label={s('Film detail')} checked={!!settings.film} onChange={e=>{
        if(settings.film)lastFilm.current=settings.film
        patch('film',e.target.checked?lastFilm.current:undefined)
        if(e.target.checked&&!closeUp(section)){setSection('head');zoom(true)}
       }}/>
       {s('Film detail')}
       <small>{s('Head and Hair controls')}</small>
      </label>}
      {!feature&&<small>{detailed?s('Edit at {preview} px. Skin and Nose show 4K close-ups. Face maps save at {map} × {map} px.',{preview:portraitPreviewSize,map:portraitMapSize}):
       previous?s('Creates a new body and keeps the previous one in your files.'):
       s('Build offline without a photo or credits.')}</small>}
     </div>
     <div className="bodySections" role="group" aria-label={s('Customize character')}>
      {Object.entries(detailed?portraitSections:sections).map(([key,label])=>
       <button key={key} aria-pressed={section===key} onClick={()=>{
        if(section!==key&&(!closeUp(key)||!closeUp(section)||key==='hair'))resetPose()
        if(closeUp(key))inspect(key==='skin'?'cheek':key==='nose'?'front':'face')
        setSection(key);zoom(closeUp(key))
       }}>{s(...label)}</button>)}
     </div>
     {feature&&<PortraitControls key={section} s={s} nasal={section==='nose'}
      value={section==='nose'?settings.nose:settings.complexion}
      onChange={v=>patch(section==='nose'?'nose':'complexion',v)}
      palette={colors('skin',s('Skin tone'),portraitTones)}/>}
     {section==='body'&&<>
      {slider('height',s('Height##body'),150,210,'cm')}
      {slider('build',s('Build##body'),80,120,'%')}
      {slider('shoulders',s('Shoulder width'),80,120,'%')}
      {colors('skin',s('Skin tone'),skinTones)}
     </>}
     {section==='head'&&<>
      {settings.detail==='portrait'&&<div className="bodyExpression">
       <label className="bodySlider">{s('Expression preview')}
        <select aria-label={s('Expression preview')} value={expression} onChange={e=>{select(e.target.value);setStrength(100)}}>
         {Object.entries(expressions).map(([key,label])=><option value={key} key={key}>{s(...label)}</option>)}
        </select>
       </label>
       <label className="bodySlider">
        <span className="row">{s('Intensity')}<output>{expression==='neutral'?'—':strength+'%'}</output></span>
        <input aria-label={s('Intensity')} type="range" min="0" max="100" disabled={expression==='neutral'}
         value={expression==='neutral'?0:strength} onChange={e=>setStrength(+e.target.value)}/>
       </label>
       <button className="outline" disabled={!ready||triangles==null} onClick={()=>{
        try{
         preview.current.update(settings,portrait,expression,strength/100,true,lens)
         compare(true)
        }catch(e){warn(say(e.message))}
       }}>
        {s('Compare expressions')}
       </button>
       <small>{s('Your character saves with a neutral expression.')}</small>
      </div>}
      {choices('head',s('Head shape'))}
      {detailed&&<FaceProportions s={s} value={settings.features} onChange={v=>patch('features',v)} focus={v=>{inspect(v);zoom(true)}}/>}
      {settings.detail==='portrait'&&settings.film&&<FilmControls film={settings.film} s={s} onChange={v=>patch('film',v)}/>}
      {settings.detail==='portrait'&&<PhotoLikeness s={s} busy={fitting} wait={setFitting} value={settings.likeness} onChange={v=>patch('likeness',v)}/>}
      {colors('skin',s('Skin tone'),skinTones)}
      {colors('eyes',s('Eye color'),eyeColors)}
     </>}
     {section==='hair'&&<>
      {choices('hair',s('Hairstyle'))}
      {(settings.hair!=='bald'||settings.detail==='portrait'&&settings.film)&&colors('hairColor',s('Hair color'),hairColors)}
      {settings.detail==='portrait'&&settings.film&&<FilmControls hair cut={settings.hair} film={settings.film} s={s} onChange={v=>patch('film',v)}/>}
     </>}
     {section==='outfit'&&<>
      {choices('outfit',s('Starter outfit'))}
      <GarmentControls local value={settings.design} s={s} onChange={v=>patch('design',v)}/>
      {colors('shirt',s('Shirt color'),shirts)}
      {colors('pants',s('Pants color'),pants)}
     </>}
     <div className="bodyCreate">
     <button className="textButton" onClick={reset}>{beforeReset?<><Undo2/>{beforeReset.person?s('Restore previous design'):s('Undo reset')}</>:<><RotateCcw/>{s('Reset all')}</>}</button>
     {saving&&detailed&&<small role="status">{s('Baking 4K face maps and packing the character…')}</small>}
     {error&&<small role="alert" className="warning">{error}</small>}
     <button className="primary full" disabled={!ready||saving||triangles==null} onClick={create}>{saving?<LoaderCircle className="spin"/>:<UserRoundPlus/>}
      {p.source==='brandon'?s('Create new character'):s('Add to character')}</button>
     </div>
    </fieldset>
   </div>
  </div>
 </dialog>
 {comparing&&<ExpressionSheet {...{preview,expression,strength,s}} close={()=>compare(false)}/>}
 <dialog className="bodyDiscard" ref={discard} aria-labelledby="discardBodyTitle" aria-describedby="discardBodyDetails">
  <div className="modalInner">
   <h2 id="discardBodyTitle">{s('Discard this body design?')}</h2>
   <p id="discardBodyDetails">{s('Your changes haven’t been added to the character. Closing will discard them.')}</p>
   <div className="actions">
    <button className="primary" onClick={()=>discard.current.close()}>{s('Keep editing')}</button>
    <button className="outline" onClick={close}>{s('Discard')}</button>
   </div>
  </div>
 </dialog></>
}
export default function LocalBody(props){
 const [visible,show]=useState(false)
 const {language}=usePreferences(),s=translator(language)
 return <>
  <button className="outline full genLaunch" disabled={props.loading} onClick={()=>show(true)}><UserRoundPlus/>
   {props.initialSection?s('Create character offline'):s('Create body locally')}</button>
  {visible&&<BodyDialog {...props} s={s} close={()=>show(false)}/>}
 </>
}
