import React,{useState} from 'react'
import {readGuide,writeGuide} from './firstProject.js'
import './firstProject.css'
import {Box,ChevronRight,Clock3,Layers3,Mountain,Plus,Search,Settings,UserRound} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import mark from './mark.svg?no-inline'
import './projectPicker.css'

const modes={
 character:[UserRound,'Character mode'],object:[Box,'Object mode'],
 environment:[Mountain,'Environment mode'],scene:[Layers3,'Scene mode']
}
const typeOf=project=>modes[project.mode]??modes.character

// Keep the project chooser independent of the viewport. Opening the list
// should never fetch a project's meshes or start its animation.
export default function ProjectPicker({db,choose,open,busy=false,notice}){
 const {language}=usePreferences(),t=translator(language),s=translator(language)
 const [query,search]=useState('')
 // Offered until the sample has been opened once or the offer is dismissed.
 const [guide,setGuide]=useState(readGuide)
 const offer=!guide.project&&!guide.closed
 const match=query.trim().toLocaleLowerCase(language)
 const current=db.projects.find(p=>p.id===db.current)
 const ordered=[current,...db.projects.filter(p=>p!==current)]
 const visible=match?ordered.filter(p=>[p.name,t(typeOf(p)[1])].some(value=>
  String(value).toLocaleLowerCase(language).includes(match))):ordered
 return <>
  <header className="pickerHeader">
   <div className="brand"><img src={mark} alt=""/>Forma3D</div>
   <div className="spacer"/>
   <button className="outline" disabled={busy} onClick={()=>open('generalSettings')}><Settings/>{t('Settings')}</button>
   <button className="primary" disabled={busy} onClick={()=>open('create')}><Plus/>{t('New project')}</button>
  </header>
  <section className="projectPicker" role="main" aria-labelledby="pickerTitle">
   <div className="pickerContent">
    <div className="pickerTitleRow">
     <h1 id="pickerTitle">{s('Open a project')}</h1>
     <button className="outline" disabled={busy} onClick={()=>open('portable')}>{s('Open .forma3d')}</button>
    </div>
    {offer&&<div className="pickerSample">
     <p><strong>{s('New to Forma3D?')}</strong>{s('Open Scout, the sample robot, and follow four short steps.')}</p>
     <button className="primary" disabled={busy} onClick={()=>open('sample')}>{s('Try the sample')}</button>
     <button className="subtle" disabled={busy} onClick={()=>setGuide(writeGuide({...readGuide(),closed:true}))}>{s('Not now')}</button>
    </div>}
    <label className="pickerSearch"><Search/>
     <input type="search" aria-label={s('Search projects')} placeholder={s('Search by name or mode')}
      value={query} disabled={busy} onChange={e=>search(e.target.value)}
      onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing&&visible.length===1)choose(visible[0].id)}}/>
    </label>
    {(busy||notice)&&<p role="status">{busy?s('Opening workspace…'):notice}</p>}
    <div className="pickerList" aria-busy={busy}>
     {visible.map(project=>{
      const [Icon,label]=typeOf(project)
      return <button key={project.id} disabled={busy} onClick={()=>choose(project.id)}>
       <Icon/><span><strong>{project.name}</strong><small>{t(label)}</small></span>
       {project===current&&<small className="pickerRecent"><Clock3/>{s('Last active')}</small>}
       <ChevronRight/>
      </button>
     })}
     {!visible.length&&<p role="status">{s('No matching projects. Try a different name or mode.')}</p>}
    </div>
    <button className="textButton" disabled={busy} onClick={()=>open('generalSettings')}>{s('Change startup preference')}</button>
    {!offer&&<button className="textButton" disabled={busy} onClick={()=>open('sample')}>{s('Open the Scout sample')}</button>}
   </div>
  </section>
 </>
}
