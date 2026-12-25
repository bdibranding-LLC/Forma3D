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
  <select aria-label={s('Animation clip','Clip de animación')} value={index} onChange={e=>{
   play(false);select(Number(e.target.value))
  }}>
   {player.clips.map((clip,i)=><option key={i} value={i}>{i+1} · {clip.name||'Clip'}</option>)}
  </select>
  <button className="outline" onClick={()=>play(!playing)}>
   {playing?<><Pause/>{s('Pause','Pausar')}</>:<><Play/>{s('Play','Reproducir')}</>}
  </button>
  <input type="range" min={0} step="any" max={duration} value={time} aria-label={s('Clip time','Tiempo del clip')}
   aria-valuetext={time.toFixed(3)+' s'} onChange={e=>{play(false);setTime(player.seek(e.target.valueAsNumber))}}/>
  <output>{time.toFixed(2)} / {duration.toFixed(2)} s</output>
 </div>
}

export default function AssetInspector({preview,kind,profile,scale,close}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [view,change]=useState(initialView)
 const [viewer,show]=useState(null),[error,warn]=useState('')
 const stats=viewer?.stats,player=viewer?.players[view.role]
 const host=useRef(null)
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  let loaded
  show(null);warn('');change(initialView)
  inspectionViewer(host.current,preview,signal).then(value=>{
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
  }).catch(e=>{if(!signal.aborted)warn(e.message)})
  return ()=>{controller.abort();loaded?.dispose()}
 },[preview])
 useEffect(()=>{viewer?.update(view)},[viewer,view])
 const info=stats?.[view.role],saved=!!preview.result
 const pending=viewer?.pending??[],failed=viewer?.failed??[]
 const problems=stats?inspectLevels(stats,kind,profile,scale).filter(issue=>{
  if(issue==='lods')return !pending.includes('lod1')&&!pending.includes('lod2')
  if(issue==='collision')return !pending.includes('collision')
  return true
 }):[]
 const levels=['main','lod1','lod2']
 const roleName=key=>key==='collision'?s('Collision','Colisión'):'LOD '+levels.indexOf(key)
 const levelWarnings=[],general=[]
 for(const key of problems){
  const [role,issue]=key.includes('.')?key.split('.'):['main',key]
  if(['texture','normals'].includes(issue))levelWarnings.push({role,issue})
  else general.push(key)
 }
 const labels={
  floor:s('Base is off the ground','La base no está en el suelo'),
  height:s('Height differs from target','Altura diferente del objetivo'),
  normals:s('Missing normals','Faltan normales'),
  triangles:s('Over triangle target','Se supera el límite de triángulos'),
  texture:s('Large texture','Textura grande'),
  rig:kind==='take'?s('Check the skeletal or facial animation','Revisa la animación del esqueleto o la cara'):
   s('Check skeleton and clip','Revisa el esqueleto y el clip'),
  collision:saved?s('Missing collision','Falta colisión'):s('Collision pending export','Colisión pendiente de exportación'),
  lods:saved?s('LOD pair unavailable','Faltan niveles LOD'):s('LODs pending export','LOD pendientes de exportación'),
  alignment:s('LOD bounds differ','Dimensiones LOD diferentes'),
  reduction:s('LOD did not reduce triangles','LOD sin reducción de triángulos'),
  box:s('Check collision bounds','Revisa la caja de colisión')
 }
 return <section className="assetInspection">
  <div className="row"><h2>{saved?s('Export inspection','Inspección de archivos'):s('Game readiness','Preparación para juegos')}</h2>
   <button className="textButton" onClick={close}><ArrowLeft/>{s('Back to export','Volver a exportar')}</button></div>
  <div className="inspectionBody">
   <div>
    <div className="inspectionCanvas" ref={host}/>
    {info&&<div className="inspectionActions">
     <select aria-label={s('View mode','Vista')} value={view.style} onChange={e=>change({...view,style:e.target.value})}>
      <option value="lit">{s('Shaded','Sombreado')}</option><option value="wire">{s('Wireframe','Malla')}</option><option value="normal">{s('Normals','Normales')}</option>
     </select>
     <button className="icon" aria-label={s('Reset camera','Restablecer cámara')} onClick={()=>viewer.reset()}><RotateCcw/></button>
     <button className="outline" aria-pressed={view.origin} onClick={()=>change({...view,origin:!view.origin})}>{s('Origin','Origen')}</button>
     {stats.collision&&<button className="outline" aria-pressed={view.collision} onClick={()=>change({...view,collision:!view.collision})}>{s('Collision','Colisión')}</button>}
    </div>}
    {player&&<InspectionPlayback key={view.role} player={player} s={s}/>}
   </div>
   {error?<p className="warning" role="alert">{error}</p>:!info?<p role="status">{s('Reading geometry…','Leyendo geometría…')}</p>:<div>
    <div className="inspectionActions">{levels.map(key=>(stats[key]||pending.includes(key))&&
     <button key={key} className="outline" disabled={!stats[key]} aria-pressed={view.role===key} onClick={()=>change({...view,role:key})}>{roleName(key)}</button>)}</div>
    {pending.length>0&&<small role="status">{s('Loading','Cargando')} · {pending.map(roleName).join(', ')}…</small>}
    {failed.length>0&&<p className="warning" role="alert">{failed.map(roleName).join(', ')} · {s(
     'Could not inspect these files. Save the asset again and reopen the inspector.',
     'No se pudieron inspeccionar estos archivos. Vuelve a guardar el recurso y abre el inspector.')}</p>}
    <dl>
     <dt>{s('Triangles','Triángulos')}</dt><dd>{info.triangles.toLocaleString(language)}</dd>
     <dt>{s('Meshes · materials','Mallas · materiales')}</dt><dd>{info.meshes} · {info.materials}</dd>
     <dt>{s('Textures','Texturas')}</dt><dd>{info.textures}{info.textureSize&&' · '+info.textureSize.join(' × ')+' px'}</dd>
     <dt>{s('Height','Altura')}</dt><dd>{fmt(info.size.y)} m</dd>
     <dt>{s('Base Y','Base Y')}</dt><dd>{fmt(info.bounds.min.y)} m</dd>
     <dt>{s('Centre X / Z','Centro X / Z')}</dt><dd>{fmt(info.center.x)} / {fmt(info.center.z)} m</dd>
     <dt>{s('Bones · clips','Huesos · clips')}</dt><dd>{info.bones} · {info.clips}</dd>
    </dl>
    {stats.lod1&&stats.lod2&&<small>{s('LOD heights','Alturas LOD')} · {[stats.main,stats.lod1,stats.lod2].map(x=>fmt(x.size.y)).join(' / ')} m</small>}
    {levelWarnings.map(({role,issue})=><button key={role+issue} className="textButton inspectionWarning"
     onClick={()=>change({...view,role})}>
     LOD {levels.indexOf(role)} · {labels[issue]}{issue==='texture'?' ('+stats[role].longest+' > '+profile.texture+' px)':''}
    </button>)}
    {general.length>0&&<p className="warning">{general.map(k=>labels[k]).join(' · ')}</p>}
    {!pending.length&&!failed.length&&!problems.length&&<p className="inspectPass">{s('Geometry checks passed','Comprobaciones superadas')}</p>}
    <small>{s('Local checks only. Verify scale, pivot and materials in Unreal.','Solo comprobaciones locales. Verifica la escala, el pivote y los materiales en Unreal.')}</small>
   </div>}
  </div>
 </section>
}
