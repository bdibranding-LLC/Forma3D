import {useText} from './preferences.jsx'
import React,{lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react'
import {ArrowUpDown,Check,ChevronRight,Eye,EyeOff,Link2,Unlink2,RotateCcw,Rotate3D,ScanFace,SlidersHorizontal,X} from 'lucide-react'
import {hasGroom} from './hairColor'
import {getHairline,isAdjusted,editedLine,hairlinePatch,limits,originalLine,guideRoots,computeOffsets,frontCoverage} from './hairline'
const Scene=lazy(()=>import('./Scene'))
const names={height:'Front height',left:'Left temple',right:'Right temple',peak:'Widow’s peak'}
const mm=value=>(value>0?'+':'')+value+' mm'

export function HairlineButton({p,onClick,compact=false,disabled=false}){
 const t=useText()
 const edited=editedLine(p),bald=!hasGroom(p)
 return <button disabled={disabled} className={compact?'textButton lineQuick':'lineOpen'} onClick={onClick}
  aria-label={bald?t('Choose a hairstyle to adjust hairline'):t('Adjust hairline')} title={bald?t('Choose a hairstyle first'):t('Adjust hairline')}>
  <SlidersHorizontal/>{compact?t('Hairline'):<span>{t('Hairline')}</span>}
  {edited&&<i aria-label={t('Adjusted')}/>}
  {!compact&&<><span className="spacer"/><span>{bald?t('Choose style'):edited?t('Adjusted'):t('Adjust')}</span><ChevronRight/></>}
 </button>
}

function Slider({field,line,change,active,focus,disabled,pending}){
 const t=useText()
 const [min,max]=limits[field],value=line[field]
 const ends=field==='height'?['Lower##position','Higher']:field==='peak'?['None##widow’s peak','Deeper']:['Forward','Back##direction']
 if(disabled)return <div className="lineRange unavailable"><strong>{t(names[field])}</strong><small>{field==='peak'?t('No center roots on this cut.'):t('No front roots on this cut.')}</small></div>
 return <div className={'lineRange'+(active===field?' highlighted':'')}>
  <div className="row"><label htmlFor={'line-'+field}>{t(names[field])}</label><output htmlFor={'line-'+field}>{mm(value)}</output></div>
  <input id={'line-'+field} type="range" disabled={pending} value={value} aria-valuetext={mm(value)} min={min} max={max} step="1"
   style={{'--value':(value-min)/(max-min)*100+'%','--zero':-min/(max-min)*100+'%'}}
   onFocus={()=>focus(field)} onBlur={()=>focus('')} onChange={e=>change(field,e.target.valueAsNumber)}/>
  <div className="row"><span>{t(ends[0])}</span><span>{t(ends[1])}</span></div>
 </div>
}

function Guides({ready,line,change,active,focus,coverage}){
 const t=useText()
 const drag=useRef(null)
 const {roots,surface,projectPoint}=ready
 const anchors=useMemo(()=>guideRoots(roots,surface),[roots,surface])
 const offsets=computeOffsets(anchors,line,surface)
 const points=Array.from({length:anchors.length/3},(_,i)=>projectPoint([0,1,2].map(k=>anchors[3*i+k]+offsets[4*i+k])))
 function start(e,field,i){
  if(e.button!==0||drag.current)return
  const handle=e.currentTarget
  const box=handle.parentElement.getBoundingClientRect()
  const probe=anchors.slice(i*3,i*3+3)
  const y=projectPoint(probe)[1]
  probe[1]+=.01
  const scale=Math.max(1,Math.abs(projectPoint(probe)[1]-y)*box.height/10)
  drag.current={id:e.pointerId,y:e.clientY,start:line[field],field,scale}
  handle.setPointerCapture(e.pointerId)
  focus(field)
 }
 function move(e){
  const d=drag.current
  if(!d||d.id!==e.pointerId)return
  change(d.field,d.start+Math.round((d.y-e.clientY)/d.scale))
 }
 function end(e){
  if(drag.current?.id===e.pointerId){drag.current=null;focus('')}
 }
 return <div className="lineGuides" aria-hidden="true">
  <svg viewBox="0 0 1000 1000" preserveAspectRatio="none">
   {coverage.peak&&<polyline points={points.map(([x,y])=>(1000*x)+','+(1000*y)).join(' ')} vectorEffect="non-scaling-stroke"/>}
  </svg>
  {[[1,'right'],[12,'height'],[23,'left']].map(([i,field])=>{
   if(i===12&&!coverage.peak)return null
   const [x,y]=points[i]
   return <div key={field} className={'lineGrab'+(active===field?' grabbed':'')} title={t('{name} · Drag up or down',{name:t(names[field])})}
    style={{left:x*100+'%',top:y*100+'%'}} onPointerDown={e=>start(e,field,i)} onPointerMove={move}
    onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
    <span><ArrowUpDown/></span><b>{t(names[field])} · {mm(line[field])}</b>
   </div>
  })}
 </div>
}

export default function HairlineEditor({p,onApply,onCancel,label}){
 const t=useText()
 const dialog=useRef(null)
 const [line,setLine]=useState(()=>getHairline(p)),[ready,setReady]=useState(null),[error,report]=useState('')
 const [linked,link]=useState(line.left===line.right),[active,focus]=useState('')
 const [coverage,setCoverage]=useState(null)
 function loaded(state){
  if(state)setCoverage(frontCoverage(state.roots,state.surface))
  setReady(state)
 }
 const [compare,original]=useState(false),[guides,show]=useState(true),[orbit,rotate]=useState(false)
 const display=compare?originalLine:line
 const project=useMemo(()=>({...p,...hairlinePatch(p,display),active:null}),[p,display])
 useEffect(()=>{const d=dialog.current;d.showModal();return()=>d.close()},[])
 function change(field,next){
  const [min,max]=limits[field]
  const value=Math.max(min,Math.min(max,next))
  original(false)
  setLine(prev=>linked&&(field==='left'||field==='right')?{...prev,left:value,right:value}:{...prev,[field]:value})
 }
 function toggleLink(){
  if(!linked){original(false);setLine(prev=>({...prev,right:prev.left}))}
  link(!linked)
 }
 const slider=field=><Slider {...{field,line,change,active,focus}} pending={!coverage} disabled={coverage?.[field]===false}/>
 return <dialog className="lineDialog" ref={dialog} aria-label={t('Adjust hairline')}
  onCancel={e=>{e.preventDefault();onCancel()}}
  onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onCancel()}}}>
  <div className="lineFrame">
   <div className="lineTop"><h1>{t('Adjust hairline')}</h1><span>{label||p.name}</span><div className="spacer"/>
    <button className="icon" onClick={onCancel} aria-label={t('Close hairline editor')}><X/></button></div>
   <div className="lineBody">
    <div className="liveGroom lineScene">
     <Suspense fallback={<p>{t('Preparing hair…')}</p>}><Scene project={project} view={orbit?(p.source==='brandon'?'Portrait':'Fit'):'Hairline'} zoom={100}
      wire={false} resetKey={0} onIssue={report} onHairlineReady={loaded}/></Suspense>
     {ready&&coverage&&!orbit&&guides&&!compare&&<Guides {...{ready,line,change,active,focus,coverage}}/>}
     <div className="cutViewSwitch float">
      <button aria-pressed={!orbit} onClick={()=>rotate(false)}><ScanFace/>{t('Front')}</button>
      <button aria-pressed={orbit} disabled={!coverage} onClick={()=>rotate(true)}><Rotate3D/>{t('Orbit')}</button>
     </div>
     {!orbit&&<button className="float lineGuideToggle" aria-label={t('Show guides')} aria-pressed={guides}
       disabled={compare} onClick={()=>show(!guides)}>{guides?<Eye/>:<EyeOff/>}{t('Guides')}</button>}
     {error?<div role="alert" className="problem">{error}</div>:
      <div className="lineHint">{!coverage?t('Locating hairline…'):compare?t('Original hairline'):orbit?t('Drag to rotate · Scroll to zoom'):guides?t('Drag the points up or down'):t('Guides hidden')}</div>}
    </div>
    <div className="lineControls">
     <div className="row lineHeading"><h2>{t('Shape')}</h2>
      <button className="textButton" disabled={!isAdjusted(line)} onClick={()=>{original(false);link(true);setLine(originalLine)}}><RotateCcw/>{t('Reset')}</button>
     </div>
     {slider('height')}{slider('peak')}
     <div className="row lineHeading temples"><h2>{t('Temples')}</h2>
      <button className="textButton" aria-label={t('Link temples')} aria-pressed={linked} title={linked?t('Adjust each side separately'):t('Match both temples to the left')}
       disabled={!coverage} onClick={toggleLink}>{linked?<Link2/>:<Unlink2/>}{linked?t('Linked'):t('Separate')}</button>
     </div>
     {slider('left')}{slider('right')}
     <small>{t('Left and right follow the character.')}{' '}{p.source==='import'?t('Adjustments use the original scalp before fitting.'):t('Longer strands may cover the hairline.')}</small>
    </div>
   </div>
   <div className="lineFoot">
    <button className="subtle lineCompare" aria-label={t('Show original hairline')} aria-pressed={compare} disabled={!isAdjusted(line)}
      onClick={()=>original(!compare)}>{compare?t('Show edits'):t('Original')}</button>
    <div className="spacer"/>
    <button className="subtle" onClick={onCancel}>{t('Cancel')}</button>
    <button className="primary" disabled={error?isAdjusted(line):!coverage} onClick={()=>onApply(line)}><Check/>{label?t('Use in preview'):t('Apply hairline')}</button>
   </div>
  </div>
 </dialog>
}
