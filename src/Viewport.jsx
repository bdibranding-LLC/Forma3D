import React,{lazy,Suspense,useEffect,useState,useRef,useCallback} from 'react'
import {Image as Picture,Box,Play,Camera,ChevronDown,Minus,Plus,Maximize,Minimize,Grid2X2,Focus,Pause,Upload,Video,RotateCcw} from 'lucide-react'
import {included,isPhoto,isVideo,motionSources} from './model'
import {asset,readable} from './storage'
import {PersonStanding} from 'lucide-react'
import {displayPose,poseOptions} from './poses'
import RenderTools from './RenderTools'
import {lightingFor} from './renderSettings'
const Scene=lazy(()=>import('./Scene'))
const Motion=lazy(()=>import('./Motion'))
const tabs=[['Portrait',Picture],['3D model',Box],['Motion',Play]]
function Menu({options,value,choose,label,Icon=Camera}){
 return <label className="float camera"><Icon size={19}/><span>{options.find(([k])=>k===value)?.[1]}</span><ChevronDown size={16}/><select aria-label={label} value={value} onChange={e=>choose(e.target.value)}>{options.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
}

function MotionView({p,moves,update}){
 const [time,tick]=useState(0),[playing,play]=useState(false),[error,issue]=useState('')
 const move=moves.find(m=>p.move===m.id),duration=(move?.frames||100)/30
 useEffect(()=>{tick(0)},[p.move])
 useEffect(()=>{
  if(!playing)return
  let id,prev=performance.now()
  function animate(now){const dt=(now-prev)/1000;prev=now;tick(t=>(t+dt)%duration);id=requestAnimationFrame(animate)}
  id=requestAnimationFrame(animate);return()=>cancelAnimationFrame(id)
 },[playing,duration])
 return <>
  <div className="motionCanvas"><Motion move={p.move} time={time} playing={playing} onError={issue}/></div>
  {error&&<div className="problem">{error}</div>}
  <div className="player float">
   <button className="icon" aria-label={playing?'Pause motion':'Play motion'} onClick={()=>play(!playing)}>{playing?<Pause/>:<Play/>}</button>
   <div className="track"><div className="trackTitle"><label>{move?readable(move.name):'Motion preview'}<ChevronDown size={14}/><select aria-label="Preview move" value={p.move} onChange={e=>update({move:Number(e.target.value)})}>{moves.map(m=><option key={m.id} value={m.id}>{readable(m.name)}</option>)}</select></label><span>{time.toFixed(2)} / {duration.toFixed(2)} s</span></div>
   <input type="range" aria-label="Motion time" min="0" max={Math.max(0,duration-1/30)} step={1/30} value={time} onChange={e=>tick(Number(e.target.value))}/></div>
  </div>
 </>
}

export default function Viewport({p,preview=p,update,add,mode,modeTo,loading,moves,assets,wardrobeFocus,pendantControl,piercingControl,wristControl,ringControl}){
 const brandon=p.source==='brandon',portrait=mode==='Portrait',model=mode==='3D model',motion=mode==='Motion'
 const [angle,setAngle]=useState('37'),[view,setView]=useState(brandon?'Portrait':'Fit'),[zoom,setZoom]=useState(100)
 const [expanded,expand]=useState(false),[wire,wireTo]=useState(false),[resetKey,reset]=useState(0),[problem,report]=useState('')
 const files=p.files,photos=files.filter(isPhoto)
 const catalogHair=typeof p.hair==='string'&&/^[a-f0-9]{16}$/.test(p.hair)
 const hasModel=brandon||included(preview).length>0||catalogHair
 const [reel,setReel]=useState(false)
 const image=photos.find(f=>f.key===p.active)||(!brandon?photos[0]:null)
 const sources=motionSources(p,assets)
 const source=sources.find(([key])=>key===p.active)?.[0]||(reel?'reel':sources[0]?.[0])
 const video=files.find(f=>isVideo(f)&&f.key===source)
 const ref=useRef()
 const cameraReader=useRef(null)
 const bindCamera=useCallback(read=>{cameraReader.current=read},[])
 const lighting=lightingFor(p)
 const showClip=motion&&(!!video||source==='reel')
 useEffect(()=>{setZoom(100);report('');if(mode==='Motion')setReel(false)},[mode])
 useEffect(()=>{if(model){setView(brandon&&p.stage===1?'Head':brandon&&p.stage===2?'Portrait':'Fit');setZoom(100);reset(v=>v+1)}},[model,p.stage,brandon])
 useEffect(()=>{
  if(model&&p.stage===3&&wardrobeFocus){
   setView(brandon?wardrobeFocus.view:'Fit')
   setZoom(100)
   reset(v=>v+1)
  }
 },[wardrobeFocus,model,p.stage,brandon])
 useEffect(()=>{
   if(model&&(view==='Piercing'&&!piercingControl||view==='Wrist'&&!wristControl||view==='Ring'&&!ringControl)){
    // A different selection may already have queued its own camera above.
    setView(next=>next===view?'Fit':next);setZoom(100)
   }
 },[model,view,!!piercingControl,!!wristControl,!!ringControl])
 useEffect(()=>{if(!expanded)return;const onKey=e=>{if(e.key==='Escape'&&!e.defaultPrevented)expand(false)};window.addEventListener('keydown',onKey);return()=>window.removeEventListener('keydown',onKey)},[expanded])
 function choose(value){
   if(model){setView(value);reset(v=>v+1)}
   else if(portrait){if(['37','82'].includes(value)){setAngle(value);update({active:null})}else update({active:value})}
   else {setReel(value==='reel');update({active:['reel','rig'].includes(value)?null:value})}
   setZoom(100)
 }
 const cameraOptions=model?(brandon?['Head','Portrait','Chest','Fit','Feet','Front','Alignment','Three-quarter','Profile','Back']:['Fit','Front','Three-quarter','Profile','Back']).map(k=>[k,k==='Fit'?'Full body':k==='Alignment'?'Front + guide':k]):portrait?[...(brandon?[['37','Three-quarter'],['82','Profile']]:[]),...photos.map(f=>[f.key,f.name])]:sources
 if(model&&piercingControl)cameraOptions.unshift(['Piercing','Piercing'])
 if(model&&wristControl)cameraOptions.unshift(['Wrist','Wrist'])
 if(model&&ringControl)cameraOptions.unshift(['Ring','Ring'])
 function selectPose(pose){
  update({pose})
  choose(view==='Portrait'?'Front':view)
 }
 const empty=portrait?!brandon&&!image:model?!hasModel:!source
 const inputType=portrait?'.png,.jpeg,.jpg,.webp':model?'.glb,.obj':'.mp4,.webm'
 const emptyLabel=portrait?'Add concept art':model?'Import a 3D part':'Add a motion reference'
 const hint=portrait?'PNG, JPEG or WebP':model?'Self-contained GLB or plain OBJ':'MP4 or WebM'
 return <section className={'viewport'+(expanded?' expanded':'')+(portrait&&!image&&brandon?' studio':'')+(model&&!empty?' modelStage lit-'+lighting.preset:'')+(model&&brandon&&view!=='Portrait'?' bodyFrame':'')} aria-label="Character preview">
  <div className="tabs float">{tabs.map(([name,Icon])=><button key={name} aria-pressed={mode===name} onClick={()=>modeTo(name)}><Icon/>{name}</button>)}</div>
  {empty?<div className="empty"><div className="emptyIcon">{portrait?<Picture/>:model?<Box/>:<Video/>}</div><h2>{emptyLabel}</h2><p>{hint} · up to 200 MB</p>
    <button className="outline" disabled={loading} onClick={()=>ref.current.click()}><Upload/>{loading?'Adding…':'Choose file'}</button>
    <input ref={ref} type="file" hidden accept={inputType} onChange={e=>{add([...e.target.files],mode);e.target.value=''}}/></div>:
    portrait&&catalogHair&&!image?<><div className="catalogPortrait" style={{transform:'scale('+zoom/100+')'}}><img src={'/hair/portraits/'+p.hair+'.jpg'} alt="Hairstyle reference" style={{transform:angle==='37'?'translateX(-33.33333%)':'translateX(-66.66667%)'}}/></div><button className="refCaption colorRef" onClick={()=>modeTo('3D model')}>Original portrait · View in 3D</button></>:
    portrait?<img className={'heroPhoto'+(image?' refPhoto':'')} src={image?asset(image):'/portraits/'+p.hair+'-'+angle+'.png'} alt={image?image.name:'Brandon studio render, '+(angle==='37'?'three-quarter':'profile')+' view'} style={{transform:'scale('+zoom/100+')'}}/>:
    <Suspense fallback={<div className="empty">Loading preview…</div>}>

     {model?<Scene project={preview} view={view} zoom={zoom} resetKey={resetKey} wire={wire} onIssue={report} lighting={lighting} onCameraReady={bindCamera} piercingControl={piercingControl} wristControl={wristControl} ringControl={ringControl} pendantControl={view==='Chest'?pendantControl:null}/>:showClip?<video className="video" controls playsInline src={video?asset(video):'/studio-reel.mp4'}/>:<MotionView p={p} moves={moves} update={update}/>}
    </Suspense>}
  {model&&brandon&&view==='Alignment'&&<div className="alignmentGuide" aria-hidden="true"/>}
  {model&&problem&&<div className="problem">{problem}</div>}
  {model&&!empty&&<RenderTools p={p} update={update} cameraReader={cameraReader} lighting={lighting} wire={wire}/>}
  {portrait&&brandon&&!image&&!catalogHair&&<button className="refCaption colorRef" onClick={()=>modeTo('3D model')}>Original portrait · View pose in 3D</button>}
  <div className="viewControls">
    {!empty&&<Menu label={model?'Model view':portrait?'Portrait view':'Motion source'} Icon={motion?Video:Camera} options={cameraOptions} value={model?view:portrait?image?.key||angle:source} choose={choose}/>}
    <div className="spacer"/>
    {model&&!empty&&<div className="float tools">
     {brandon&&<Menu label="Body pose" Icon={PersonStanding} value={displayPose(p)} options={poseOptions} choose={selectPose}/>}
     <button className="icon" title="Wireframe" aria-label="Wireframe" aria-pressed={wire} onClick={()=>wireTo(!wire)}><Grid2X2/></button>
     <button className="icon" aria-label="Recenter model" title="Recenter model" onClick={()=>{setZoom(100);reset(v=>v+1)}}><Focus/></button></div>}
    {!motion&&!empty&&<div className="float zoom"><button aria-label="Zoom out" disabled={zoom<=50} onClick={()=>setZoom(zoom-25)}><Minus/></button><button className="zoomText" title="Reset zoom" onClick={()=>setZoom(100)}>{zoom}%</button><button aria-label="Zoom in" disabled={zoom>=300} onClick={()=>setZoom(zoom+25)}><Plus/></button></div>}
    <button className="float icon expand" aria-label={expanded?'Exit full screen':'Full screen'} onClick={()=>expand(!expanded)}>{expanded?<Minimize/>:<Maximize/>}</button>
  </div>
 </section>
}
