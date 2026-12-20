import React,{lazy,Suspense,useEffect,useRef,useState} from 'react'
import {ArrowLeft,Camera,Columns2,Focus,ImagePlus,Layers2,LockKeyhole,Minus,Plus,ScanLine,SplitSquareHorizontal,Sun,Check,Move,RotateCcw,ScanFace,History} from 'lucide-react'
import {asset,upload} from './storage'
import {included,isPhoto,missingAsset} from './model'
import {OBJECT_STAGE} from './objectModel.js'
import {defaultLighting,lightingFor} from './renderSettings'
import {supported} from './headLock'
import {faceFrame,bodyFrame,alignEyes,clamp,neutralPhoto,neutralView} from './compareMath'
import './compare.css'

const Scene=lazy(()=>import('./Scene'))
const original={id:'original',source:'reference',files:[],hair:null,move:2}
const modes=[['pair',Columns2,'Side by side'],['wipe',SplitSquareHorizontal,'Split'],['overlay',Layers2,'Overlay']]
const angles=[[-90,'Left profile'],[0,'Front'],[37,'Three-quarter'],[90,'Right profile']]
const hasMesh=p=>p.source==='brandon'||included(p).length>0||typeof p.hair==='string'
const point=(event,rect)=>({x:(event.clientX-rect.left-rect.width/2)/rect.height,y:(event.clientY-rect.top-rect.height/2)/rect.height})
const delta=(p,s)=>({...p,...s})
const percent=v=>Math.round(v*100)+'%'

function Pane({project,lighting,comparison}){
 const [message,report]=useState(''),[ready,started]=useState(false)
 if(!hasMesh(project)&&!comparison.original)return <div className="compareEmpty">Import a 3D model to compare it.</div>
 return <>
  <Suspense fallback={<div className="compareEmpty">Opening 3D view…</div>}>
   <Scene project={project} view="Compare" onIssue={report} comparison={{...comparison,onReady:started}} lighting={lighting}/>
  </Suspense>
  {!ready&&!message&&<div className="compareLoading" role="status">{comparison.original?'Verifying original…':'Loading model…'}</div>}
  {message&&<div role="alert" className="compareEmpty">{message}</div>}
 </>
}

export default function Compare({p,update,close,versions,reference,open,save,notify,assets}){
 const brandon=p.source==='brandon'
 const photos=p.files.filter(isPhoto)
 const entries=(reference&& !versions.some(v=>v.id===reference.id)?[reference,...versions]:versions)
  .filter(v=>hasMesh(v.project)&&supported(v.project)&&!missingAsset(v.project,assets))
 const fallback=brandon?'original':photos[0]?.key||entries[0]?.id||''
 const [selection,choose]=useState(reference?.id||fallback)
 const [layout,setLayout]=useState('pair'),[mix,setMix]=useState(50),[guides,guide]=useState(false)
 const [light,setLight]=useState('studio'),[full,fullBody]=useState(false),[custom,bounds]=useState(null)
 const [orbit,move]=useState(neutralView)
 const [reg,adjust]=useState(p.photoAlignment?.[selection]||neutralPhoto)
 const [points,mark]=useState(null),[busy,setBusy]=useState(false),[problem,error]=useState('')
 const [aspect,setAspect]=useState(1),[ratio,setRatio]=useState(null)
 const picker=useRef(),pane=useRef(),drag=useRef(),stage=useRef()
 const image=photos.find(f=>f.key===selection), entry=entries.find(v=>v.id===selection)
 const locked=selection==='original'
 const subject=locked?original:entry?.project
 const frame=brandon?(full?bodyFrame:faceFrame):custom
 const lighting=light==='studio'?defaultLighting:lightingFor(p)
 const title=locked?'Original Meshy':image?.name||entry?.name||'Reference'
 const compare={frame,orbit}
 const pair=layout==='pair'
 const range=layout==='overlay'?'Reference opacity':'Split position'
 const canAlign=brandon&&!!image&&!full&&ratio
 const [manipulate,photoMode]=useState(!!photos.find(f=>f.key===selection))
 // Store the fit in photo-relative units to survive changes of layout and window size.
 const fit=ratio?Math.min(1,aspect/ratio):1
 const factor=reg.fit?reg.fit/fit:1

 useEffect(()=>{
  const el=pane.current
  const observer=new ResizeObserver(([r])=>{const {width,height}=r.contentRect;if(width&&height)setAspect(width/height)})
  observer.observe(el)
  return()=>observer.disconnect()
 },[])
 useEffect(()=>{
  const el=stage.current
  function wheel(e){
   if(points)return
   e.preventDefault()
   const k=Math.exp(-clamp(e.deltaY,-180,180)*.00125)
   if(image&&manipulate)adjust(v=>({...v,scale:clamp(v.scale*k,.05,20)}))
   else move(v=>({...v,zoom:clamp(v.zoom*k,.35,5)}))
  }
  el.addEventListener('wheel',wheel,{passive:false})
  return()=>el.removeEventListener('wheel',wheel)
 },[image,manipulate,points])
 function pick(key,photo=photos.some(f=>f.key===key)){
  choose(key);mark(null);photoMode(photo);adjust(p.photoAlignment?.[key]||neutralPhoto)
  setRatio(null);error('')
  if(key==='original'&&full){fullBody(false);move(neutralView)}
  if(photo&&p.photoAlignment?.[key]?.orbit){
    move(p.photoAlignment[key].orbit);fullBody(p.photoAlignment[key].full)
  }
 }
 async function addPhoto(file){
  if(!file||busy)return
  setBusy(true);error('')
  try{
   const ref=await upload(file,'Reference',p.mode==='object'?OBJECT_STAGE:0)
   update(old=>({files:[...old.files,ref]}))
   pick(ref.key,true)
   setLayout('overlay');setMix(50)
  }catch(e){error(e.message)}finally{setBusy(false)}
 }
 function setAngle(yaw){
  move(v=>({...v,yaw,pitch:0}))
  mark(null)
 }
 function reset(){
  move(neutralView);adjust(neutralPhoto);mark(null);setMix(50);error('')
 }
 function startAlign(){
  setLayout('pair');fullBody(false);move(neutralView);adjust(neutralPhoto)
  mark([]);error('');photoMode(true)
 }
 function down(e){
  if(e.target.closest('button,input,select'))return
  const rect=pane.current.getBoundingClientRect()
  if(points){
   if(e.clientX>rect.right||!ratio)return
   const pnt=point(e,rect)
   if(points.length===0)mark([pnt])
   else{
    try{
     const fitAtClick=Math.min(1,rect.width/rect.height/ratio)
     const match=alignEyes(points[0],pnt,rect.width/rect.height)
     adjust({...match,fit:fitAtClick,span:Math.max(faceFrame.height,faceFrame.width*rect.height/rect.width)})
     mark(null);setLayout('overlay');setMix(50);error('')
    }catch(ex){error(ex.message);mark([])}
   }
   return
  }
  if(![0,2].includes(e.button))return
  e.currentTarget.setPointerCapture(e.pointerId)
  drag.current={x:e.clientX,y:e.clientY,h:rect.height,orbit,reg:currentReg,pan:e.button===2||e.shiftKey}
 }
 function motion(e){
  const d=drag.current
  if(!d)return
  const x=(e.clientX-d.x)/d.h,y=(e.clientY-d.y)/d.h
  if(image&&manipulate)adjust({...d.reg,x:d.reg.x+x,y:d.reg.y+y})
  else if(d.pan)move({...d.orbit,x:d.orbit.x+x,y:d.orbit.y+y})
  else move({...d.orbit,yaw:d.orbit.yaw-x*155,pitch:clamp(d.orbit.pitch+y*125,-82,82)})
 }
 const visibleHeight=frame?Math.max(frame.height,frame.width/aspect):1
 const relative=reg.span?reg.span/visibleHeight:1
 const currentReg={...reg,x:reg.x*relative,y:reg.y*relative,scale:reg.scale*relative,span:visibleHeight}
 function changeReg(part){adjust(delta(currentReg,part))}
 function saveFit(){
  update(old=>({photoAlignment:{...old.photoAlignment,[image.key]:{...currentReg,fit:fit,scale:currentReg.scale*factor,orbit,full}}}))
  notify('Alignment saved with this project.')
 }
 const layers=layout==='pair'?{}:layout==='overlay'?{opacity:mix/100}:{clipPath:'inset(0 '+(100-mix)+'% 0 0)'}
 return <div className="compareWorkspace">
  <div className="compareTop">
   <button className="compareBack" aria-label="Back to editor" onClick={close}><ArrowLeft/><span>Editor</span></button>
   <h1>Compare</h1>
   <div className="compareModes">{modes.map(([mode,Icon,label])=><button key={mode} title={label} aria-label={label} aria-pressed={layout===mode}
    onClick={()=>{setLayout(mode);mark(null)}}><Icon/><span>{label}</span></button>)}</div>
   <span className="spacer"/>
   <small className="compareSaved">{save}</small>
   <button className="icon" aria-label="Version history" title="Version history" onClick={()=>open('history')}><History/></button>
  </div>
  <div className="compareLayout">
   <div className={'compareStage '+layout+(points?' picking':'')} ref={stage}
    onPointerDown={down} onPointerMove={motion} onPointerUp={()=>{drag.current=null}} onLostPointerCapture={()=>{drag.current=null}}
    onContextMenu={e=>e.preventDefault()}>
    <div className="comparePane working">
      <Pane project={p} lighting={lighting} comparison={{...compare,onBounds:bounds}}/>
    </div>
    <div ref={pane} className="comparePane reference" style={layers}>
     {image?<img key={image.key} src={asset(image)} draggable={false} alt={image.name}
       onLoad={e=>setRatio(e.target.naturalWidth/e.target.naturalHeight)} onError={()=>error('Cannot load this photo. Choose another image.')}
       style={{left:'calc(50% + '+currentReg.x*100+'cqh)',top:(50+currentReg.y*100)+'%',transform:'translate(-50%,-50%) rotate('+reg.angle+'deg) scale('+currentReg.scale*factor+')'}}/>:
      subject?<Pane key={selection} project={subject} lighting={lighting} comparison={{...compare,original:locked}}/>:
      <div className="compareEmpty">Choose a photo or a saved version.</div>}
     {points?.map((pt,i)=><i key={i} className="eyeMarker" style={{left:(50+100*pt.x/aspect)+'%',top:(50+100*pt.y)+'%'}}/>)}
    </div>
    {guides&&<div className="compareGrid"/>}
    <div className="paneLabel left">{locked?<LockKeyhole/>:image?<Camera/>:<History/>}<span>{title}</span></div>
    <div className="paneLabel right"><i/>Current</div>
    {points&&<div className="alignHelp">Click the {points.length?'other':'first'} pupil in the photo</div>}
    {layout==='wipe'&&<div className="wipeLine" style={{left:mix+'%'}}><i/></div>}
    {layout==='wipe'&&<input className="wipeDrag" type="range" aria-label="Move split" min="0" max="100" value={mix} onChange={e=>setMix(+e.target.value)}/>}
    {!pair&&<div className="layerMix"><label htmlFor="compareWeight">{range}</label>
     <input id="compareWeight" type="range" min="0" max="100" value={mix} onChange={e=>setMix(+e.target.value)}/><output>{mix}%</output></div>}
   </div>
   <aside className="compareTools">
    <div className="compareGroup">
     <label className="field">Reference
      <select aria-label="Reference" value={selection} onChange={e=>pick(e.target.value)}>
       {!fallback&&<option value="">Select a reference</option>}
       {brandon&&<option value="original">Original Meshy</option>}
       {entries.length>0&&<optgroup label="Saved versions">{entries.map(v=><option key={v.id} value={v.id}>{v.name} · {new Date(v.createdAt).toLocaleDateString()}</option>)}</optgroup>}
       {photos.length>0&&<optgroup label="Project photos">{photos.map(f=><option key={f.key} value={f.key}>{f.name}</option>)}</optgroup>}
      </select></label>
     {locked&&<div className="lockInfo"><LockKeyhole/><div><strong>Locked original</strong><small>Meshy v31 includes its original hair and beard. Changes to {p.name} stay separate.</small></div></div>}
     {entry&&<small>Saved {new Date(entry.createdAt).toLocaleString()}. Both views use the same lighting.</small>}
     <button className="outline full" disabled={busy} onClick={()=>picker.current.click()}><ImagePlus/>{busy?'Adding…':'Add reference photo'}</button>
     <input type="file" hidden ref={picker} aria-label="Upload reference photo" accept=".jpg,.jpeg,.png,.webp" onChange={e=>{addPhoto(e.target.files[0]);e.target.value=''}}/>
     {problem&&<small role="alert" className="warning">{problem}</small>}
    </div>
    {image&&<div className="compareGroup photoControls">
     <div className="row"><strong>Photo alignment</strong><button className="icon" aria-label="Reset photo" onClick={()=>{adjust(neutralPhoto);mark(null)}}><RotateCcw/></button></div>
     {brandon&&!full&&<button className="subtle full" disabled={!canAlign} onClick={()=>points?mark(null):startAlign()}><ScanFace/>{points?'Cancel alignment':'Align by eyes'}</button>}
     <div className="compareModes"><button aria-pressed={manipulate} onClick={()=>{mark(null);photoMode(true)}}><Move/>Photo</button>
      <button aria-pressed={!manipulate} onClick={()=>{mark(null);photoMode(false)}}><Camera/>Model</button></div>
     <label>Photo size <output>{percent(currentReg.scale*factor)}</output><input aria-label="Photo size" type="range" min="-3" max="3" step=".005" value={Math.log(currentReg.scale*factor)} onChange={e=>{mark(null);changeReg({scale:Math.exp(+e.target.value)/factor})}}/></label>
     <label>Tilt <output>{reg.angle.toFixed(1)}°</output><input aria-label="Photo tilt" type="range" min="-45" max="45" step=".1" value={reg.angle} onChange={e=>{mark(null);changeReg({angle:+e.target.value})}}/></label>
     <button className="subtle full" disabled={!!points||!ratio} onClick={saveFit}><Check/>Save alignment</button>
    </div>}
    <div className="compareGroup">
     <div className="row"><strong>Camera</strong><button className="icon" title="Reset view" aria-label="Reset view" onClick={reset}><Focus/></button></div>
     <div className="angleSet">{angles.map(([yaw,label])=><button key={yaw} onClick={()=>setAngle(yaw)} aria-pressed={orbit.yaw===yaw&&orbit.pitch===0}>{label}</button>)}</div>
     {brandon&&!locked&&<button className="subtle full" onClick={()=>{reset();fullBody(!full)}}>{full?'Frame head':'Frame full body'}</button>}
     <div className="compareZoom"><button className="icon" aria-label="Zoom out" onClick={()=>move({...orbit,zoom:Math.max(.35,orbit.zoom/1.15)})}><Minus/></button>
      <button onClick={()=>move({...orbit,zoom:1})}>{percent(orbit.zoom)}</button>
      <button className="icon" aria-label="Zoom in" onClick={()=>move({...orbit,zoom:Math.min(5,orbit.zoom*1.15)})}><Plus/></button>
      <span className="spacer"/><button className="guideToggle" aria-pressed={guides} onClick={()=>guide(!guides)}><ScanLine/>Guides</button>
     </div>
     <label className="field">Lighting<select aria-label="Comparison lighting" value={light} onChange={e=>setLight(e.target.value)}><option value="studio">Studio · 0 EV</option><option value="project">Project · {lightingFor(p).preset} {lightingFor(p).exposure} EV</option></select></label>
     <small>{image&&manipulate?'Drag to move the photo. Scroll to resize.':'Drag to orbit. Shift-drag to pan. Scroll to zoom.'}</small>
    </div>
   </aside>
  </div>
 </div>
}
