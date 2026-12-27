import {useEffect,useState} from 'react'
import {Check,X} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {advance,guideSteps,guiding,observed,readGuide,writeGuide} from './firstProject.js'
import './firstProject.css'

const copy={
 look:[['Look around','Drag in the 3D view to orbit. Scroll to zoom.'],['Mira alrededor','Arrastra en la vista 3D para orbitar. Usa la rueda para acercar.']],
 turn:[['Turn Scout','Under Fit part, set the Y rotation to 18°.'],['Gira a Scout','En Ajustar pieza, pon la rotación Y en 18°.']],
 version:[['Save a version','Open History and save a named version. You can return to it at any time.'],['Guarda una versión','Abre Historial y guarda una versión con nombre. Puedes volver a ella cuando quieras.']],
 export:[['Open Export','Choose Export in the header. A Blender copy needs Blender installed.'],['Abre Exportar','Elige Exportar en la cabecera. La copia de Blender requiere Blender instalado.']],
}

// A short checklist beside the sample project. Each step ticks itself when
// the editor sees it done. Nothing here changes the project.
export default function FirstProject({project,versions,modal,fresh,start,busy}){
 const es=usePreferences().language==='es'
 const [state,setState]=useState(readGuide)
 const [dragged,drag]=useState(false)
 const active=guiding(state,project)
 useEffect(()=>{
  if(!active||dragged)return
  let from=null
  const down=e=>{from=e.target instanceof HTMLCanvasElement?[e.clientX,e.clientY]:null}
  const up=e=>{if(from&&Math.hypot(e.clientX-from[0],e.clientY-from[1])>12)drag(true);from=null}
  document.addEventListener('pointerdown',down,true)
  document.addEventListener('pointerup',up,true)
  return()=>{document.removeEventListener('pointerdown',down,true);document.removeEventListener('pointerup',up,true)}
 },[active,dragged])
 useEffect(()=>{
  // Another tab, or the picker, may have started or closed the guide.
  const latest=readGuide()
  if(!guiding(latest,project)){if(latest.project!==state.project||latest.closed!==state.closed)setState(latest);return}
  const next=advance(latest,observed(project,{versions,modal,dragged}))
  if(next!==latest)writeGuide(next)
  if(next.done.length!==state.done.length||next.project!==state.project||next.closed!==state.closed)setState(next)
 })
 const close=()=>setState(writeGuide({...readGuide(),closed:true}))
 if(!active){
  // A workspace that has never been used opens in the editor, not the
  // project list, so the offer is made here as well.
  if(!fresh||state.project||state.closed)return null
  return <aside className="firstProject" aria-label={es?'Primer proyecto':'First project'}>
   <header><strong>{es?'¿Primera vez en Forma3D?':'New to Forma3D?'}</strong></header>
   <p className="offer">{es?'Abre Scout, el robot de muestra, y sigue cuatro pasos breves.':'Open Scout, the sample robot, and follow four short steps.'}</p>
   <div className="choices"><button className="primary" disabled={busy} onClick={start}>{es?'Probar la muestra':'Try the sample'}</button>
    <button className="subtle" onClick={close}>{es?'Ahora no':'Not now'}</button></div>
  </aside>
 }
 const finished=state.done.length===guideSteps.length
 const current=guideSteps.find(step=>!state.done.includes(step))
 return <aside className="firstProject" aria-label={es?'Primer proyecto':'First project'}>
  <header><strong>{finished?(es?'Listo':'All done'):(es?'Primer proyecto · ':'First project · ')+state.done.length+' / '+guideSteps.length}</strong>
   <button className="subtle" aria-label={es?'Cerrar la guía':'Close the guide'} onClick={close}><X size={16}/></button></header>
  <ol>{guideSteps.map(step=>{
   const [title,detail]=copy[step][es?1:0],done=state.done.includes(step)
   return <li key={step} className={done?'done':step===current?'current':''} aria-current={step===current?'step':undefined}>
    <span className="tick" aria-hidden="true">{done&&<Check size={13}/>}</span>
    <span><b>{title}</b>{done&&<span className="srOnly">{es?' (hecho)':' (done)'}</span>}{step===current&&<small>{detail}</small>}</span>
   </li>
  })}</ol>
  {finished&&<p>{es?'Ese es el ciclo: importar, ajustar, guardar y exportar. Elige Nuevo proyecto para empezar el tuyo.':
   'That is the loop: import, adjust, save and export. Choose New project to start your own.'}</p>}
  {finished&&<button className="primary" onClick={close}>{es?'Cerrar':'Close'}</button>}
 </aside>
}
