import React,{lazy,Suspense,useEffect,useState,useRef,useCallback,useMemo} from 'react'
import {Image as Picture,Box,Play,Camera,ChevronDown,Minus,Plus,Maximize,Minimize,Grid2X2,Focus,Pause,Upload,Video,RotateCcw} from 'lucide-react'
import {included,isPhoto,isVideo,motionSources} from './model'
import {asset,readable} from './storage'
import {Bone,PersonStanding} from 'lucide-react'
import './walkSkeleton.css'
import {displayPose,poseOptions} from './poses'
import RenderTools from './RenderTools'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {frameGate} from './graphicsSettings.js'
import {lightingFor} from './renderSettings'
import {scanHasHands,scanLoop,scanName} from './scanPerformance.js'
import {connectScanPlayer} from './scanPreview.js'
const Scene=lazy(()=>import('./Scene'))
const Motion=lazy(()=>import('./Motion'))
const tabs=[['Portrait',Picture],['3D model',Box],['Motion',Play]]
const walkTitle=file=>scanLoop(file)?scanName(file):file.armMotion?'Forma Performance':file.rigSource==='brandon'?'Brandon walk':'Forma Walk'
function Menu({options,value,choose,label,Icon=Camera}){
 return <label className="float camera"><Icon size={19}/><span>{options.find(([k])=>k===value)?.[1]}</span><ChevronDown size={16}/><select aria-label={label} value={value} onChange={e=>choose(e.target.value)}>{options.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
}

function MotionView({p,moves,update,walk,skeleton}){
 const {language,fps}=usePreferences()
 const t=translator(language)
 const [time,tick]=useState(0),[playing,play]=useState(!!walk),[error,issue]=useState('')
 const [player,bind]=useState(null)
 const [upper,crop]=useState(false),[angle,turn]=useState('Front')
 const [framing,setFraming]=useState('Front')
 const scan=!!scanLoop(walk)&&!skeleton
 const character=(scan||!!walk?.armMotion)&&!skeleton
 const clock=useRef(0)
 useEffect(()=>{clock.current=time},[time])
 useEffect(()=>{
  if(character&&player)return connectScanPlayer(walk.key,{
   time:()=>clock.current,seek:t=>{play(false);tick(t)}
  })
 },[character,walk?.key,player])
 const details=[]
 if(scan&&walk.scanMotion.mouth)details.push(['Mouth',language==='es'?'Boca':'Mouth'])
 if(character&&(walk.armMotion||scanHasHands(walk)))details.push(
  ['RightHand',language==='es'?'Mano derecha':'Right hand'],['LeftHand',language==='es'?'Mano izquierda':'Left hand'])
 const [reset,recenter]=useState(0)
 function focus(view){setFraming(view);recenter(n=>n+1)}
 // Only the generated GLB is skinned. Keep unattached project parts in the static editor.
 const subject=useMemo(()=>walk&&({id:p.id,source:'import',files:[walk],lighting:p.lighting}),[walk,p.id,p.lighting])
 const move=moves.find(m=>p.move===m.id),duration=walk?player?.duration||0:(move?.frames||100)/30
 useEffect(()=>{tick(0)},[p.move])
 useEffect(()=>{player?.seek(time)},[player,time])
 useEffect(()=>{
  if(!playing||!duration||error)return
  const ready=frameGate(fps)
  let id,prev=performance.now()
  function animate(now){
   if(ready(now)){
    const dt=Math.max(0,now-prev)/1000
    prev=now
    tick(t=>(t+dt)%duration)
   }
   id=requestAnimationFrame(animate)
  }
  id=requestAnimationFrame(animate);return()=>cancelAnimationFrame(id)
 },[playing,duration,fps,error])
 return <>
  {skeleton&&<div className="float walkAngles">
   {['Front','Profile','Back'].map(view=><button key={view} aria-pressed={angle===view}
    onClick={()=>{turn(view);recenter(n=>n+1)}}>{t(view)}</button>)}
   <button aria-pressed={upper} onClick={()=>crop(!upper)}>{language==='es'?'Torso':'Upper body'}</button>
  </div>}
  {character&&<div className="float walkAngles scanAngles">
   {(scan?['Front','Profile','Back','Face']:['Front','Profile','Back']).map(view=><button key={view} aria-pressed={framing===view}
    onClick={()=>focus(view)}>{view==='Face'?(language==='es'?'Rostro':'Face'):t(view)}</button>)}
   {details.map(([view,label])=><button key={view} className="scanAngle" aria-pressed={framing===view}
    onClick={()=>focus(view)}>{label}</button>)}
   {details.length>0&&<select aria-label={language==='es'?'Primer plano':'Close-up'}
    value={details.some(([v])=>v===framing)?framing:''} onChange={e=>focus(e.target.value)}>
    <option value="" disabled>{language==='es'?'Detalle':'Detail'}</option>
    {details.map(([view,label])=><option key={view} value={view}>{label}</option>)}
   </select>}
  </div>}
  <div className="motionCanvas" style={walk?{top:skeleton||character?'7.55rem':'3.6rem',bottom:'8.5rem'}:undefined}>
   {walk?<Scene project={subject} view={skeleton?angle:character?framing:'Walk'} zoom={108} resetKey={reset}
    rigMode={skeleton?(upper?'upper':'full'):null} onIssue={issue} onWalkReady={bind}/>:
    <Motion move={p.move} time={time} playing={playing} onError={issue}/>}
  </div>
  {error&&<div className="problem">{error}</div>}
  <div className="player float">
   <button className="icon" disabled={!duration} aria-label={t(playing?'Pause motion':'Play motion')} onClick={()=>play(!playing)}>{playing?<Pause/>:<Play/>}</button>
   <div className="track"><div className="trackTitle">{walk?<strong>{walkTitle(walk)}</strong>:<label>{move?readable(move.name):t('Motion preview')}<ChevronDown size={14}/><select aria-label={t('Preview move')} value={p.move} onChange={e=>update({move:Number(e.target.value)})}>{moves.map(m=><option key={m.id} value={m.id}>{readable(m.name)}</option>)}</select></label>}<span>{duration?time.toFixed(2)+' / '+duration.toFixed(2)+' s':!error&&t('Loading preview…')}</span></div>
   <input type="range" aria-label={t('Motion time')} disabled={!duration} min="0" max={walk?duration:Math.max(0,duration-1/30)} step={walk ? .001 : 1/30} value={time} onChange={e=>{if(walk)play(false);tick(Number(e.target.value))}}/></div>
  </div>
 </>
}

export default function Viewport({p,preview=p,update,add,mode,modeTo,loading,moves,assets,wardrobeFocus,pendantControl,piercingControl,wristControl,ringControl,renderRequest,modelRef,spinPreview=false,materialControl}){
 const object=p.mode==='object'
 const {language}=usePreferences(),t=translator(language)
 const [skeleton,showSkeleton]=useState(false)
 const brandon=p.source==='brandon',portrait=mode==='Portrait',model=mode==='3D model',motion=mode==='Motion'
 const [angle,setAngle]=useState('37'),[view,setView]=useState(brandon?'Portrait':'Fit'),[zoom,setZoom]=useState(100)
 const [expanded,expand]=useState(false),[wire,wireTo]=useState(false),[resetKey,reset]=useState(0),[problem,report]=useState('')
 const files=p.files,photos=files.filter(isPhoto)
 const catalogHair=typeof p.hair==='string'&&/^[a-f0-9]{16}$/.test(p.hair)
 const hasModel=brandon||included(preview).length>0||catalogHair
 const [reel,setReel]=useState(false)
 const image=photos.find(f=>f.key===p.active)||(!brandon?photos[0]:null)
 const sources=motionSources(p,assets).map(([key,title])=>{
  const file=files.find(f=>f.key===key)
  return [key,file?.walkCycle&&file.rigSource==='brandon'?walkTitle(file):title]
 })
 const source=sources.find(([key])=>key===p.active)?.[0]||(reel?'reel':sources[0]?.[0])
 const video=files.find(f=>isVideo(f)&&f.key===source)
 const walk=motion&&files.find(f=>f.walkCycle&&f.type==='glb'&&f.key===source)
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
 const cameraOptions=model?(brandon?['Head','Portrait','Chest','Fit','Feet','Front','Alignment','Three-quarter','Profile','Back']:['Fit','Front','Three-quarter','Profile','Back']).map(k=>[k,k==='Fit'?(object?'Fit scene':'Full body'):k==='Alignment'?'Front + guide':k]):portrait?[...(brandon?[['37','Three-quarter'],['82','Profile']]:[]),...photos.map(f=>[f.key,f.name])]:sources
 if(model&&piercingControl)cameraOptions.unshift(['Piercing','Piercing'])
 if(model&&wristControl)cameraOptions.unshift(['Wrist','Wrist'])
 if(model&&ringControl)cameraOptions.unshift(['Ring','Ring'])
 function selectPose(pose){
  update({pose})
  choose(view==='Portrait'?'Front':view)
 }
 const empty=portrait?!brandon&&!image:model?!hasModel:!source
 const inputType=portrait?'.png,.jpeg,.jpg,.webp':object?'.glb,.obj,.png,.jpeg,.jpg,.webp':model?'.glb,.obj':'.mp4,.webm'
 const emptyLabel=object?(portrait?'Add a reference photo':'Drop a photo or model here'):portrait?'Add concept art':model?'Import a 3D part':'Add a motion reference'
 const hint=portrait?'PNG, JPEG or WebP':object?'PNG, JPEG, WebP, GLB, OBJ':model?'Self-contained GLB or plain OBJ':'MP4 or WebM'
 return <section className={'viewport'+(expanded?' expanded':'')+(portrait&&!image&&brandon?' studio':'')+(model&&!empty?' modelStage':'')+((model&&!empty||walk)?' lit-'+lighting.preset:'')+(model&&brandon&&view!=='Portrait'?' bodyFrame':'')} aria-label={t(object?'Object preview':'Character preview')}>
  <div className="tabs float">{(object?tabs.slice(0,2):tabs).map(([name,Icon])=><button key={name} aria-pressed={mode===name} onClick={()=>modeTo(name)}><Icon/>{t(object&&name==='Portrait'?'Reference':name)}</button>)}</div>
  {empty?<div className="empty"><div className="emptyIcon">{portrait?<Picture/>:model?<Box/>:<Video/>}</div><h2>{t(emptyLabel)}</h2><p>{t(hint)} · {t('up to 200 MB')}</p>
    <button className="outline" disabled={loading} onClick={()=>ref.current.click()}><Upload/>{t(loading?'Adding…':'Choose file')}</button>
    <input ref={ref} type="file" hidden multiple={object} accept={inputType} onChange={e=>{add([...e.target.files],mode);e.target.value=''}}/></div>:
    portrait&&catalogHair&&!image?<><div className="catalogPortrait" style={{transform:'scale('+zoom/100+')'}}><img src={'/hair/portraits/'+p.hair+'.jpg'} alt={t('Hairstyle reference')} style={{transform:angle==='37'?'translateX(-33.33333%)':'translateX(-66.66667%)'}}/></div><button className="refCaption colorRef" onClick={()=>modeTo('3D model')}>{t('Original portrait · View in 3D')}</button></>:
    portrait?<img className={'heroPhoto'+(image?' refPhoto':'')} src={image?asset(image):'/portraits/'+p.hair+'-'+angle+'.png'} alt={image?image.name:t(angle==='37'?'Brandon studio render, three-quarter view':'Brandon studio render, profile view')} style={{transform:'scale('+zoom/100+')'}}/>:
    <Suspense fallback={<div className="empty">{t('Loading preview…')}</div>}>

     {model?<Scene project={preview} modelRef={modelRef} spinPreview={spinPreview} materialControl={materialControl} view={view} zoom={zoom} onZoomChange={setZoom} resetKey={resetKey} wire={wire} onIssue={report} lighting={lighting} onCameraReady={bindCamera} piercingControl={piercingControl} wristControl={wristControl} ringControl={ringControl} pendantControl={view==='Chest'?pendantControl:null}/>:showClip?<video className="video" controls playsInline src={video?asset(video):'/studio-reel.mp4'}/>:<MotionView key={source} p={p} moves={moves} update={update} walk={walk} skeleton={!!walk&&skeleton}/>}
    </Suspense>}
  {model&&brandon&&view==='Alignment'&&<div className="alignmentGuide" aria-hidden="true"/>}
  {model&&problem&&<div className="problem">{problem}</div>}
  {model&&!empty&&<RenderTools p={p} update={update} cameraReader={cameraReader} lighting={lighting} wire={wire} renderRequest={renderRequest}/>}
  {portrait&&brandon&&!image&&!catalogHair&&<button className="refCaption colorRef" onClick={()=>modeTo('3D model')}>{t('Original portrait · View pose in 3D')}</button>}
  <div className="viewControls">
    {!empty&&<Menu label={t(model?'Model view':portrait?(object?'Reference photo':'Portrait view'):'Motion source')} Icon={motion?Video:Camera} options={cameraOptions.map(([k,v])=>[k,model||['37','82','rig','reel'].includes(k)?t(v):v])} value={model?view:portrait?image?.key||angle:source} choose={choose}/>}
    <div className="spacer"/>
    {walk&&<button className="float walkSkeleton" aria-pressed={skeleton} onClick={()=>showSkeleton(!skeleton)}>
     <Bone/>{language==='es'?'Esqueleto':'Skeleton'}</button>}
    {model&&!empty&&<div className="float tools">
     {brandon&&<Menu label={t('Body pose')} Icon={PersonStanding} value={displayPose(p)} options={poseOptions.map(([k,v])=>[k,t(v)])} choose={selectPose}/>}
     <button className="icon" title={t('Wireframe')} aria-label={t('Wireframe')} aria-pressed={wire} onClick={()=>wireTo(!wire)}><Grid2X2/></button>
     <button className="icon" aria-label={t('Recenter model')} title={t('Recenter model')} onClick={()=>{setZoom(100);reset(v=>v+1)}}><Focus/></button></div>}
    {!motion&&!empty&&<div className="float zoom"><button aria-label={t('Zoom out')} disabled={zoom<=50} onClick={()=>setZoom(zoom-25)}><Minus/></button><button className="zoomText" title={t('Reset zoom')} onClick={()=>setZoom(100)}>{zoom}%</button><button aria-label={t('Zoom in')} disabled={zoom>=300} onClick={()=>setZoom(zoom+25)}><Plus/></button></div>}
    <button className="float icon expand" aria-label={t(expanded?'Exit full screen':'Full screen')} onClick={()=>expand(!expanded)}>{expanded?<Minimize/>:<Maximize/>}</button>
  </div>
 </section>
}
