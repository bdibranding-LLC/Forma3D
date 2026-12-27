import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,Pause,Play,RotateCcw} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {inspectionViewer} from './inspectionViewer.js'
import {inspectLevels} from './gameInspection.js'
import './inspection.css'

const fmt=n=>Number(n.toFixed(4)).toString()
const initialView={role:'main',style:'lit',collision:true,origin:true}

function InspectionPlayback({player,s}){
 const [index,select]=useState(0),[time,setTime]=useState(0),[playing,play]=useState(false)
 const {duration}=player.clips[index]
 useEffect(()=>{setTime(player.select(index))},[player,index])
 useEffect(()=>{
  if(!playing)return
  let last=performance.now(),frame
  function tick(now){
   setTime(player.advance(Math.max(0,now-last)/1000))
   last=now
   frame=requestAnimationFrame(tick)
  }
  frame=requestAnimationFrame(tick)
  return ()=>cancelAnimationFrame(frame)
 },[playing,player])
 return <div className="inspectionPlayback">
  <select aria-label={s('Animation clip')} value={index} onChange={e=>{
   play(false);select(Number(e.target.value))
  }}>
   {player.clips.map((clip,i)=><option key={i} value={i}>{i+1} · {clip.name||s('Clip')}</option>)}
  </select>
  <button className="outline" onClick={()=>play(!playing)}>
   {playing?<><Pause/>{s('Pause')}</>:<><Play/>{s('Play')}</>}
  </button>
  <input type="range" min={0} step="any" max={duration} value={time} aria-label={s('Clip time')}
   aria-valuetext={time.toFixed(3)+' s'} onChange={e=>{play(false);setTime(player.seek(e.target.valueAsNumber))}}/>
  <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
 </div>
}

export default function AssetInspector({preview,kind,profile,scale,close}){
 const {language,webgpu}=usePreferences(),s=translator(language)
 const [view,change]=useState(initialView)
 const [viewer,show]=useState(null),[error,warn]=useState('')
 const stats=viewer?.stats,player=viewer?.players[view.role]
 const host=useRef(null)
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  let loaded
  show(null);warn('');change(initialView)
  inspectionViewer(host.current,preview,signal,{webgpu}).then(value=>{
   if(signal.aborted)return value.dispose()
   loaded=value
   const pending=new Set(value.roles),failed=[]
   function publish(){
    if(!signal.aborted)show({...value,stats:{...value.stats},players:{...value.players},
     pending:[...pending],failed:[...failed]})
   }
   publish()
   // A delayed or damaged companion must not block the other levels.
   for(const role of value.roles){
    value.load(role).catch(()=>failed.push(role)).finally(()=>{
     pending.delete(role)
     publish()
    })
   }
  }).catch(e=>{if(!signal.aborted)warn(say(e.message))})
  return ()=>{controller.abort();loaded?.dispose()}
 },[preview,webgpu])
 useEffect(()=>{viewer?.update(view)},[viewer,view])
 const info=stats?.[view.role],saved=!!preview.result
 const pending=viewer?.pending??[],failed=viewer?.failed??[]
 const problems=stats?inspectLevels(stats,kind,profile,scale).filter(issue=>{
  if(issue==='lods')return !pending.includes('lod1')&&!pending.includes('lod2')
  if(issue==='collision')return !pending.includes('collision')
  return true
 }):[]
 const levels=['main','lod1','lod2']
 const roleName=key=>key==='collision'?s('Collision'):'LOD '+levels.indexOf(key)
 const levelWarnings=[],general=[]
 for(const key of problems){
  const [role,issue]=key.includes('.')?key.split('.'):['main',key]
  if(['texture','normals'].includes(issue))levelWarnings.push({role,issue})
  else general.push(key)
 }
 const labels={
  floor:s('Base is off the ground'),
  height:s('Height differs from target'),
  normals:s('Missing normals'),
  triangles:s('Over triangle target'),
  texture:s('Large texture'),
  rig:kind==='take'?s('Check the skeletal or facial animation'):
   s('Check skeleton and clip'),
  collision:saved?s('Missing collision'):s('Collision pending export'),
  lods:saved?s('LOD pair unavailable'):s('LODs pending export'),
  alignment:s('LOD bounds differ'),
  reduction:s('LOD did not reduce triangles'),
  box:s('Check collision bounds')
 }
 return <section className="assetInspection">
  <div className="row"><h2>{saved?s('Export inspection'):s('Game readiness')}</h2>
   <button className="textButton" onClick={close}><ArrowLeft/>{s('Back to export')}</button></div>
  <div className="inspectionBody">
   <div>
    <div className="inspectionCanvas" ref={host}/>
    {viewer?.kind==='webgpu'&&<small className="rendererTag">{s('Drawn with WebGPU')}</small>}
    {info&&<div className="inspectionActions">
     <select aria-label={s('View mode')} value={view.style} onChange={e=>change({...view,style:e.target.value})}>
      <option value="lit">{s('Shaded')}</option><option value="wire">{s('Wireframe')}</option><option value="normal">{s('Normals')}</option>
     </select>
     <button className="icon" aria-label={s('Reset camera')} onClick={()=>viewer.reset()}><RotateCcw/></button>
     <button className="outline" aria-pressed={view.origin} onClick={()=>change({...view,origin:!view.origin})}>{s('Origin')}</button>
     {stats.collision&&<button className="outline" aria-pressed={view.collision} onClick={()=>change({...view,collision:!view.collision})}>{s('Collision')}</button>}
    </div>}
    {player&&<InspectionPlayback key={view.role} player={player} s={s}/>}
   </div>
   {error?<p className="warning" role="alert">{error}</p>:!info?<p role="status">{s('Reading geometry…')}</p>:<div>
    <div className="inspectionActions">{levels.map(key=>(stats[key]||pending.includes(key))&&
     <button key={key} className="outline" disabled={!stats[key]} aria-pressed={view.role===key} onClick={()=>change({...view,role:key})}>{roleName(key)}</button>)}</div>
    {pending.length>0&&<small role="status">{s('Loading')} · {pending.map(roleName).join(', ')}…</small>}
    {failed.length>0&&<p className="warning" role="alert">{failed.map(roleName).join(', ')} · {s(
     'Could not inspect these files. Save the asset again and reopen the inspector.')}</p>}
    <dl>
     <dt>{s('Triangles')}</dt><dd>{info.triangles.toLocaleString(language)}</dd>
     <dt>{s('Meshes · materials')}</dt><dd>{info.meshes} · {info.materials}</dd>
     <dt>{s('Textures')}</dt><dd>{info.textures}{info.textureSize&&' · '+info.textureSize.join(' × ')+' px'}</dd>
     <dt>{s('Height')}</dt><dd>{fmt(info.size.y)} m</dd>
     <dt>{s('Base Y')}</dt><dd>{fmt(info.bounds.min.y)} m</dd>
     <dt>{s('Centre X / Z')}</dt><dd>{fmt(info.center.x)} / {fmt(info.center.z)} m</dd>
     <dt>{s('Bones · clips')}</dt><dd>{info.bones} · {info.clips}</dd>
    </dl>
    {stats.lod1&&stats.lod2&&<small>{s('LOD heights')} · {[stats.main,stats.lod1,stats.lod2].map(x=>fmt(x.size.y)).join(' / ')} m</small>}
    {levelWarnings.map(({role,issue})=><button key={role+issue} className="textButton inspectionWarning"
     onClick={()=>change({...view,role})}>
     LOD {levels.indexOf(role)} · {labels[issue]}{issue==='texture'?' ('+stats[role].longest+' > '+profile.texture+' px)':''}
    </button>)}
    {general.length>0&&<p className="warning">{general.map(k=>labels[k]).join(' · ')}</p>}
    {!pending.length&&!failed.length&&!problems.length&&<p className="inspectPass">{s('Geometry checks passed')}</p>}
    <small>{s('Local checks only. Verify scale, pivot and materials in Unreal.')}</small>
   </div>}
  </div>
 </section>
}
