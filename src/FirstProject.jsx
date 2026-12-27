import {translator} from './locale.js'
import {useEffect,useState} from 'react'
import {Check,X} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {advance,guideSteps,guiding,observed,readGuide,writeGuide} from './firstProject.js'
import './firstProject.css'

const copy={
 look:['Look around','Drag in the 3D view to orbit. Scroll to zoom.'],
 turn:['Turn Scout','Under Fit part, set the Y rotation to 18°.'],
 version:['Save a version','Open History and save a named version. You can return to it at any time.'],
 export:['Open Export','Choose Export in the header. A Blender copy needs Blender installed.'],
}

// A short checklist beside the sample project. Each step ticks itself when
// the editor sees it done. Nothing here changes the project.
export default function FirstProject({project,versions,modal,fresh,start,busy}){
 const tr=translator(usePreferences().language)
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
  return <aside className="firstProject" aria-label={tr('First project')}>
   <header><strong>{tr('New to Forma3D?')}</strong></header>
   <p className="offer">{tr('Open Scout, the sample robot, and follow four short steps.')}</p>
   <div className="choices"><button className="primary" disabled={busy} onClick={start}>{tr('Try the sample')}</button>
    <button className="subtle" onClick={close}>{tr('Not now')}</button></div>
  </aside>
 }
 const finished=state.done.length===guideSteps.length
 const current=guideSteps.find(step=>!state.done.includes(step))
 return <aside className="firstProject" aria-label={tr('First project')}>
  <header><strong>{finished?(tr('All done')):(tr('First project · '))+state.done.length+' / '+guideSteps.length}</strong>
   <button className="subtle" aria-label={tr('Close the guide')} onClick={close}><X size={16}/></button></header>
  <ol>{guideSteps.map(step=>{
   const [title,detail]=copy[step].map(text=>tr(text)),done=state.done.includes(step)
   return <li key={step} className={done?'done':step===current?'current':''} aria-current={step===current?'step':undefined}>
    <span className="tick" aria-hidden="true">{done&&<Check size={13}/>}</span>
    <span><b>{title}</b>{done&&<span className="srOnly">{tr(' (done)')}</span>}{step===current&&<small>{detail}</small>}</span>
   </li>
  })}</ol>
  {finished&&<p>{tr('That is the loop: import, adjust, save and export. Choose New project to start your own.')}</p>}
  {finished&&<button className="primary" onClick={close}>{tr('Close')}</button>}
 </aside>
}
