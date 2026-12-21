import React,{useEffect,useRef,useState} from 'react'
import {ArrowLeft,RotateCcw} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {inspectionViewer} from './inspectionViewer.js'
import {inspectLevels} from './gameInspection.js'
import './inspection.css'

const fmt=n=>Number(n.toFixed(4)).toString()
export default function AssetInspector({preview,kind,profile,scale,close}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [view,change]=useState({role:'main',style:'lit',collision:true,origin:true})
 const [stats,show]=useState(null),[error,warn]=useState('')
 const host=useRef(null),viewer=useRef(null)
 useEffect(()=>{
  const controller=new AbortController(),{signal}=controller
  inspectionViewer(host.current,preview,signal).then(value=>{
   if(signal.aborted)return value.dispose()
   viewer.current=value
   show(value.stats)
  }).catch(e=>{if(!signal.aborted)warn(e.message)})
  return ()=>{controller.abort();viewer.current?.dispose();viewer.current=null}
 },[preview])
 useEffect(()=>{if(stats)viewer.current?.update(view)},[stats,view])
 const info=stats?.[view.role],saved=!!preview.result
 const problems=stats?inspectLevels(stats,kind,profile,scale):[]
 const labels={
  floor:s('Base is off the ground','La base no está en el suelo'),
  height:s('Height differs from target','Altura diferente del objetivo'),
  normals:s('Missing normals','Faltan normales'),
  triangles:s('Over triangle target','Se supera el límite de triángulos'),
  texture:s('Large texture','Textura grande'),
  rig:s('Check skeleton and clip','Revisa el esqueleto y el clip'),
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
     <button className="icon" aria-label={s('Reset camera','Restablecer cámara')} onClick={()=>viewer.current.reset()}><RotateCcw/></button>
     <button className="outline" aria-pressed={view.origin} onClick={()=>change({...view,origin:!view.origin})}>{s('Origin','Origen')}</button>
     {stats.collision&&<button className="outline" aria-pressed={view.collision} onClick={()=>change({...view,collision:!view.collision})}>{s('Collision','Colisión')}</button>}
    </div>}
   </div>
   {error?<p className="warning" role="alert">{error}</p>:!info?<p role="status">{s('Reading geometry…','Leyendo geometría…')}</p>:<div>
    <div className="inspectionActions">{['main','lod1','lod2'].map((key,i)=>stats[key]&&
     <button key={key} className="outline" aria-pressed={view.role===key} onClick={()=>change({...view,role:key})}>LOD {i}</button>)}</div>
    <dl>
     <dt>{s('Triangles','Triángulos')}</dt><dd>{info.triangles.toLocaleString(language)}</dd>
     <dt>{s('Meshes · materials','Mallas · materiales')}</dt><dd>{info.meshes} · {info.materials}</dd>
     <dt>{s('Textures','Texturas')}</dt><dd>{info.textures}{info.textureSize&&' · '+info.textureSize.join(' × ')+' px'}</dd>
     <dt>{s('Height','Altura')}</dt><dd>{fmt(info.size.y)} m</dd>
     <dt>{s('Base Y','Base Y')}</dt><dd>{fmt(info.bounds.min.y)} m</dd>
     <dt>{s('Centre X / Z','Centro X / Z')}</dt><dd>{fmt(info.center.x)} / {fmt(info.center.z)} m</dd>
     <dt>{s('Bones · clips','Huesos · clips')}</dt><dd>{info.bones} · {info.clips}</dd>
    </dl>
    {stats.lod1&&<small>{s('LOD heights','Alturas LOD')} · {[stats.main,stats.lod1,stats.lod2].filter(Boolean).map(x=>fmt(x.size.y)).join(' / ')} m</small>}
    {problems.length?<p className="warning">{problems.map(k=>labels[k]).join(' · ')}</p>:<p className="inspectPass">{s('Geometry checks passed','Comprobaciones superadas')}</p>}
    <small>{s('Local checks only. Verify scale, pivot and materials in Unreal.','Solo comprobaciones locales. Verifica la escala, el pivote y los materiales en Unreal.')}</small>
   </div>}
  </div>
 </section>
}
