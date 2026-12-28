import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {Paintbrush,X} from 'lucide-react'
import {asset,api} from './storage.js'
import {setPart} from './model.js'
import {activeScope} from './workspaceSession.js'
import {usePreferences} from './preferences.jsx'
import './paintTool.css'

export default function PaintTool({file,update,index}){
 const [show,open]=useState(false)
 const tr=translator(usePreferences().language)
 const s=tr
 if(!file||file.type!=='glb')return null
 return <>
  <button className="outline full" onClick={()=>open(true)}><Paintbrush/>{s('Paint in 3D')}</button>
  {show&&<Studio key={file.key} {...{file,update,index,s}} close={()=>open(false)}/>}
 </>
}
function Studio({file,update,index,s,close}){
 const dialog=useRef(),canvas=useRef(),studio=useRef(),stroke=useRef(),factory=useRef()
 const {webgpu}=usePreferences()
 const [slots,list]=useState([]),[slot,select]=useState(''),[layers,setLayers]=useState([]),[active,choose]=useState(0)
 const [brush,set]=useState({tool:'brush',color:'#f58554',radius:23,text:'FORMA'})
 const [busy,lock]=useState(true),[warning,warn]=useState(''),[dirty,mark]=useState(false),[confirm,ask]=useState(false)
 const [projected,projection]=useState(false)
 const [size,resize]=useState(''),[stamp,selectDecal]=useState(null)
 const current=layers[active]
 function exit(){if(dirty)ask(true);else close()}
 async function change(i){
  lock(true);warn('')
  try{
   const result=await studio.current.select(i)
   resize(result.width+' × '+result.height)
   selectDecal(null)
   if(brush.tool==='decal')set({...brush,tool:'brush'})
   studio.current.orbit(brush.tool==='orbit')
   setLayers(result.layers);projection(result.projected)
   choose(result.layers.length-1);select(i);mark(false)
  }catch(e){warn(say(e.message));setLayers([])}
  finally{lock(false)}
 }
 useEffect(()=>{
  const d=dialog.current,scope=activeScope
  d.showModal()
  const controller=new AbortController(),signal=controller.signal
  async function start(){
   const [{paintStudio,layer},response]=await Promise.all([import('./surfacePaint.js'),
    fetch(asset(file),{signal,mode:'same-origin',redirect:'error'})])
   if(!response.ok)throw Error('Could not open this model.')
   factory.current=layer
   const view=await paintStudio(canvas.current,await response.arrayBuffer(),signal,{webgpu})
   if(signal.aborted||activeScope!==scope){view.dispose();return}
   studio.current=view;list(view.slots)
   await change(view.slots.find(v=>v.i===Number(index))?.i??view.slots[0].i)
  }
  start().catch(e=>{if(!signal.aborted){warn(say(e.message));lock(false)}})
  return ()=>{controller.abort();studio.current?.dispose();d.close()}
 },[])
 function commit(next){
  studio.current.repaint(next)
  setLayers(next);mark(true);ask(false)
 }
 function patch(p){commit(layers.map((l,i)=>i===active?{...l,...p}:l))}
 function add(){
  choose(layers.length);commit([...layers,factory.current(layers.length+1)])
 }
 function draw(e,first){
  const path=stroke.current
  if(!path||(!first&&['letter','decal'].includes(path.tool)))return
  const point=studio.current.hit(e.clientX,e.clientY)
  if(!point){if(first)warn(s('Click the selected material.'));return}
  const prev=path.points.at(-1)
  if(prev&&prev[0]===point[0]&&prev[1]===point[1])return
  if(prev){
   const gap=Math.hypot(point[0]-prev[0],point[1]-prev[1])
   const count=gap<.065?Math.min(24,Math.ceil(gap*1800/path.radius)):1
   for(let j=1;j<count;j++)path.points.push(point.map((v,k)=>+(prev[k]+(v-prev[k])*j/count).toFixed(5)))
  }
  path.points.push(point)
  warn('')
  if(path.points.length>16000){warn('Stroke too long.');return}
  studio.current.preview(layers.map((l,i)=>i===active?{...l,strokes:[...l.strokes,path]}:l))
 }
 function down(e){
  if(busy||e.button||!e.isPrimary||brush.tool==='orbit'||!current?.visible)return
  e.currentTarget.setPointerCapture(e.pointerId)
  stroke.current={...brush,text:brush.tool==='decal'?stamp:brush.text,points:[]}
  draw(e,true)
 }
 function up(){
  const path=stroke.current
  stroke.current=null
  if(path?.points.length)patch({strokes:[...current.strokes,path]})
 }
 async function addDecal(file){
  if(!file)return
  lock(true);warn('')
  try{
   const id=await studio.current.decal(file)
   selectDecal(id);studio.current.orbit(false)
   set({...brush,tool:'decal'})
  }catch(e){warn(say(e.message))}finally{lock(false)}
 }
 async function save(){
  const scope=activeScope
  lock(true);warn('')
  try{
   const bytes=await studio.current.encode(layers)
   if(scope!==activeScope||!dialog.current)return
   const {key}=await api('assets/glb','POST',new Blob([bytes],{type:'model/gltf-binary'}))
   if(scope!==activeScope||!dialog.current)return
   update(old=>{
    const base=old.files.find(f=>f.key===file.key)
    if(!base)return {}
    const part={...base,originalKey:base.originalKey||base.key,key,size:bytes.length,enabled:true,
     name:base.name.replace(/( \(painted\))?\.glb$/i,'').slice(0,218)+' (painted).glb'}
    return {files:setPart(old,part),active:key}
   })
   close()
  }catch(e){warn(say(e.message))}
  finally{lock(false)}
 }
 return <dialog className="paintStudio" ref={dialog} aria-label={s('Paint in 3D')} onCancel={e=>{e.preventDefault();if(!busy)exit()}}>
  <div className="paintShell">
   <div className="row"><h1>{s('Paint in 3D')}</h1><button className="icon" disabled={busy} aria-label={s('Close paint')} onClick={exit}><X/></button></div>
   <div className="paintSpace">
    <canvas ref={canvas} aria-label={s('Paint surface')} onPointerDown={down} onPointerMove={e=>draw(e,false)}
     onPointerUp={up} onPointerCancel={up} style={{cursor:brush.tool==='orbit'?'grab':'crosshair'}}/>
    <fieldset disabled={busy}>
     <label>{s('Paint material')}<select value={slot} disabled={dirty} onChange={e=>change(+e.target.value)}>
      {slots.map(v=><option key={v.i} value={v.i}>{v.name}</option>)}</select></label>
     {projected&&<small>{s('Generated UVs. Inspect seams before saving.')}</small>}
     {current&&<>
      <small>{s('Baked texture')} · {size} px</small>
      <div className="brushTools">{['brush','airbrush','erase','letter','orbit'].map((tool,i)=>
       <button key={tool} aria-pressed={brush.tool===tool} onClick={()=>{set({...brush,tool});studio.current.orbit(tool==='orbit')}}>
        {[s('Brush'),s('Airbrush'),s('Eraser'),s('Lettering'),s('Orbit')][i]}</button>)}</div>
      {brush.tool==='letter'&&<input aria-label={s('Lettering')} type="text" maxLength={20} value={brush.text} onChange={e=>set({...brush,text:e.target.value})}/>}
      <label>{s('Logo or decal')}<input type="file" accept="image/png,image/jpeg,image/webp"
       onChange={e=>{addDecal(e.target.files[0]);e.target.value=''}}/></label>
      {stamp!=null&&<button className="outline" aria-pressed={brush.tool==='decal'}
       onClick={()=>{set({...brush,tool:'decal'});studio.current.orbit(false)}}>{s('Stamp decal')}</button>}
      <div className="row"><input aria-label={s('Paint color')} type="color" value={brush.color} onChange={e=>set({...brush,color:e.target.value})}/>
       <label>{s('Radius')} · {brush.radius}<input type="range" min="1" max="160" value={brush.radius} onChange={e=>set({...brush,radius:+e.target.value})}/></label></div>
      <small>{s('Drag to paint. Use Orbit to rotate and scroll to zoom. Save a copy before switching materials.')}</small>
      <div className="row"><strong>{s('Layers')}</strong><button className="textButton" onClick={add} disabled={layers.length>=8}>{s('Add layer')}</button></div>
      <div className="paintLayers">{layers.map((l,i)=><div key={i}>
       <input type="checkbox" checked={l.visible} aria-label={s('Show ')+l.name} onChange={()=>commit(layers.map((a,j)=>j===i?{...a,visible:!a.visible}:a))}/>
       <button aria-pressed={active===i} onClick={()=>choose(i)}>{l.name||'—'} · {l.strokes.length}</button></div>).reverse()}</div>
      <input aria-label={s('Layer name')} type="text" value={current.name} maxLength={40} onChange={e=>patch({name:e.target.value})}/>
      <label>{s('Layer opacity')} · {Math.round(100*current.opacity)}%<input type="range" min="0" max="1" step=".01" value={current.opacity} onChange={e=>patch({opacity:+e.target.value})}/></label>
      <div className="row"><button className="textButton" disabled={!current.strokes.length} onClick={()=>patch({strokes:current.strokes.slice(0,-1)})}>{s('Undo stroke')}</button>
       <button className="textButton" disabled={layers.length===1} onClick={()=>{commit(layers.filter((_,i)=>i!==active));choose(Math.max(0,active-1))}}>{s('Delete layer')}</button></div>
     </>}
    </fieldset>
   </div>
   <div className="row"><small role="status">{busy?s('Working…'):warning||file.name}</small>
    {confirm&&<button className="outline" onClick={close}>{s('Discard paint')}</button>}
    <button disabled={busy||!dirty} className="primary" onClick={save}>{s('Save painted copy')}</button>
   </div>
  </div>
 </dialog>
}
