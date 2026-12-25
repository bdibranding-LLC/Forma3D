import React,{useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react'
import {Check,Hand,LoaderCircle,Maximize,Minus,Plus,RefreshCw,Undo2} from 'lucide-react'
import {DirectionalLight,HemisphereLight,OrthographicCamera,Scene,WebGLRenderer} from 'three'
import {loadModel,disposeModel} from './Scene.jsx'
import {measureAsset} from './gameInspection.js'
import {usePreferences} from './preferences.jsx'
import './EyeFit.css'

const clamp=(n,lo=0,hi=1)=>Math.max(lo,Math.min(hi,n))
const home={x:.5,y:.5,zoom:1}
const center=([x,y,r,b])=>[(x+r)/2,(y+b)/2]
const rectangle=(x,y,r,b)=>[Math.min(x,r),Math.min(y,b),Math.max(x,r),Math.max(y,b)]
function moved([x,y,r,b],dx,dy){
 dx=clamp(dx,-x,1-r);dy=clamp(dy,-y,1-b)
 return [x+dx,y+dy,r+dx,b+dy]
}

// Screen coordinates include the empty border around the model. Use one
// projection for the camera, the guides and the inverse pointer mapping.
function projection(view,frame){
 if(!view)return null
 const {w,h,size}=view
 const scale=frame.zoom*Math.min((w-20)/size.x,(h-20)/size.y)
 const width=scale*size.x,height=scale*size.y
 return {scale,width,height,left:w/2-width*frame.x,top:h/2-height*frame.y}
}

function useHead(canvas,asset,yaw,frame){
 const [view,show]=useState(null),[failed,fail]=useState(false)
 useEffect(()=>{
  const request=new AbortController(),{signal}=request
  let model,renderer,observer
  loadModel(asset,signal).then(root=>{
   if(signal.aborted)return disposeModel(root)
   model=root
   // Blender rotates around Z after converting glTF (x,y,z) to (x,-z,y).
   // The corresponding rotation here is about the original positive Y.
   model.rotation.y=yaw*Math.PI/180
   const {size,center}=measureAsset(model)
   if(!(size.x>0&&size.y>0))throw Error()
   model.position.sub(center)
   const scene=new Scene(),sun=new DirectionalLight(0xfff6ed,2.2)
   sun.position.set(2,4,5)
   scene.add(model,sun,new HemisphereLight(0xffffff,0xc5c9da,2))
   const depth=size.length()
   const camera=new OrthographicCamera(-1,1,1,-1,depth*.01,depth*4)
   camera.position.z=depth*2
   const target=canvas.current
   renderer=new WebGLRenderer({canvas:target,antialias:true})
   renderer.setPixelRatio(Math.min(devicePixelRatio,2))
   renderer.setClearColor(0x20232b)
   observer=new ResizeObserver(()=>{
    const w=target.clientWidth,h=target.clientHeight
    if(!signal.aborted&&w>20&&h>20)show({size,w,h,renderer,camera,scene})
   })
   observer.observe(target)
  }).catch(()=>{if(!signal.aborted)fail(true)})
  return ()=>{
   request.abort()
   observer?.disconnect()
   if(model)disposeModel(model)
   renderer?.dispose()
   renderer?.forceContextLoss()
  }
 },[asset,yaw])
 const fit=useMemo(()=>projection(view,frame),[view,frame])
 useLayoutEffect(()=>{
  if(!view)return
  const {w,h,renderer,camera,scene}=view
  const {width,height,left,top,scale}=fit
  camera.left=-(left+width/2)/scale
  camera.right=camera.left+w/scale
  camera.top=(top+height/2)/scale
  camera.bottom=camera.top-h/scale
  camera.updateProjectionMatrix()
  renderer.setSize(w,h,false)
  renderer.render(scene,camera)
 },[view,fit])
 return {fit,failed}
}

function Guide({box,fit,i,selected}){
 const [x,y,r,b]=box
 const w=(r-x)*fit.width,h=(b-y)*fit.height
 return <g data-eye={i} className={selected?'chosen':''}
  transform={'translate('+(fit.left+x*fit.width)+' '+(fit.top+y*fit.height)+')'}>
  <rect width={w} height={h} rx="2" />
  <path d={`M0 ${h/2} Q${w/2} ${-h/2} ${w} ${h/2} Q${w/2} ${h*1.5} 0 ${h/2}Z`}/>
  {selected&&[[0,0],[w,0],[w,h],[0,h]].map(([x,y],corner)=>
   <circle key={corner} data-corner={corner} cx={x} cy={y} r="4"/>)}
 </g>
}

export default function EyeFit({asset,yaw,initial,review,cancel}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const canvas=useRef(),drag=useRef()
 const [boxes,mark]=useState(initial?.boxes??[null,null])
 const [color,tint]=useState(initial?.color??'#38221a')
 const [slot,select]=useState(0),[pan,moveView]=useState(false)
 const [frame,focus]=useState(home)
 const {fit,failed}=useHead(canvas,asset,yaw,frame)
 const names=[s('Screen left','Izquierda en pantalla'),s('Screen right','Derecha en pantalla')]
 const count=boxes.filter(Boolean).length
 function change(i,box){mark(current=>current.map((value,index)=>index===i?box:value))}
 function point(e){
  const rect=canvas.current.getBoundingClientRect()
  return [clamp((e.clientX-rect.left-fit.left)/fit.width),clamp((e.clientY-rect.top-fit.top)/fit.height)]
 }
 function begin(e){
  if(!fit||drag.current||e.button!==0)return
  const target=e.target.closest('[data-eye]')
  const i=target?Number(target.dataset.eye):slot
  const [x,y]=point(e),box=boxes[i]
  const corner=Number(e.target.dataset.corner)
  const action=pan?'pan':!target?'draw':Number.isInteger(corner)?'resize':'move'
  const start={id:e.pointerId,i,action,box,frame,x,y,px:e.clientX,py:e.clientY}
  if(action==='resize'){
   start.x=box[corner===0||corner===3?2:0]
   start.y=box[corner<2?3:1]
  }
  drag.current=start
  if(!pan)select(i)
  e.currentTarget.focus({preventScroll:true})
  e.currentTarget.setPointerCapture(e.pointerId)
 }
 function adjust(e){
  const d=drag.current
  if(!d||e.pointerId!==d.id)return
  const dx=e.clientX-d.px,dy=e.clientY-d.py
  if(d.action==='pan'){
   focus({...d.frame,x:clamp(d.frame.x-dx/fit.width),y:clamp(d.frame.y-dy/fit.height)})
   return
  }
  if(!d.changed&&Math.abs(dx)+Math.abs(dy)<2)return
  d.changed=true
  const [x,y]=point(e)
  d.last=d.action==='move'?moved(d.box,dx/fit.width,dy/fit.height):rectangle(d.x,d.y,x,y)
  change(d.i,d.last)
 }
 function finish(e){
  const d=drag.current
  if(!d||e.pointerId!==d.id)return
  if(e.type==='pointerup'){
   adjust(e)
   const other=boxes[1-d.i]
   if(d.changed&&other&&(d.i===0?d.last[0]>other[0]:d.last[0]<other[0])){
    mark(current=>[current[1],current[0]])
    select(1-d.i)
   }else if(d.changed&&d.action==='draw'&&!other)select(1-d.i)
  }else if(d.action==='pan')focus(d.frame)
  else change(d.i,d.box)
  drag.current=null
 }
 function nudge(e){
  if(!fit||drag.current)return
  const arrow={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowDown:[0,1],ArrowUp:[0,-1]}[e.key]
  if(!arrow)return
  e.preventDefault()
  const dx=arrow[0]/fit.width,dy=arrow[1]/fit.height
  if(pan){focus({...frame,x:clamp(frame.x+dx),y:clamp(frame.y+dy)});return}
  const cx=slot===0?.34:.66,h=.023*fit.width/fit.height
  const box=boxes[slot]??[cx-.07,clamp(.44-h),cx+.07,clamp(.44+h)]
  const [x,y,r,b]=box
  change(slot,e.shiftKey?[x,y,clamp(r+dx,x),clamp(b+dy,y)]:moved(box,dx,dy))
 }
 function zoom(delta){
  const zoom=clamp(frame.zoom+delta,1,8)
  const [x,y]=boxes[slot]&&!pan&&delta>0?center(boxes[slot]):[frame.x,frame.y]
  focus(zoom===1?home:{x,y,zoom})
 }
 const ordered=boxes.filter(Boolean).sort((a,b)=>a[0]-b[0])
 const overlap=count===2&&ordered[0][2]>ordered[1][0]
 function issue([x,y,r,b]){
  if(r-x<.015-Number.EPSILON)return s('Make the box wider.','Aumenta el ancho del recuadro.')
  if(r-x>.30+Number.EPSILON)return s('Narrow the box to one eye.','Reduce el ancho del recuadro a un solo ojo.')
  const ratio=(r-x)*fit.width/((b-y)*fit.height)
  if(ratio<1.4)return s('Reduce the box height or make it wider.','Reduce la altura del recuadro o aumenta su ancho.')
  if(ratio>6)return s('Increase the box height or make it narrower.','Aumenta la altura del recuadro o reduce su ancho.')
 }
 const hint=overlap?s('Separate the two boxes.','Separa los dos recuadros.'):
  fit&&ordered.map(issue).find(Boolean)
 return <div className="eyeFit">
  <div>
   <h2>{s('Replace eyes and lashes','Reemplazar ojos y pestañas')}</h2>
   <p>{s('Drag around each visible eye, from corner to corner and up to the lash line. Include the white and iris only.',
    'Marca cada ojo de lado a lado hasta las pestañas. Incluye solo la parte blanca y el iris.')}</p>
   <small>{s('Forma3D cuts the openings on a copy and fits static eyes, lid margins and individual lashes.',
    'Forma3D recorta las aberturas en una copia y ajusta ojos estáticos, bordes de párpados y pestañas individuales.')}</small>
  </div>
  <div className="eyeFitTools">
   {names.map((name,i)=><button key={i} disabled={!fit} aria-pressed={!pan&&slot===i}
    onClick={()=>{select(i);moveView(false)}}><span>{boxes[i]?<Check/>:i+1}</span>{name}</button>)}
   <button disabled={!count} aria-label={s('Clear','Borrar')} onClick={()=>{mark([null,null]);select(0);moveView(false)}}>
    <Undo2/><span className="eyeFitClear">{s('Clear','Borrar')}</span></button>
  </div>
  <div className={'eyeFitStage'+(pan?' panning':'')} tabIndex={0} role="group"
   aria-label={s('Front view of original head','Vista frontal de la cabeza original')} aria-describedby="eyeFitHelp"
   onPointerDown={begin} onPointerMove={adjust} onPointerUp={finish} onLostPointerCapture={finish}
   onPointerCancel={finish} onKeyDown={nudge}>
   <canvas ref={canvas}/>
   {!fit&&<p role="status">{failed?s('Could not display the local model.','No se pudo mostrar el modelo local.'):
    <><LoaderCircle className="spin"/>{s('Opening head…','Abriendo cabeza…')}</>}</p>}
   {fit&&<svg aria-hidden="true">{[1-slot,slot].map(i=>boxes[i]&&<Guide key={i} i={i} fit={fit} box={boxes[i]} selected={i===slot}/>)}</svg>}
   {hint&&<small role="status">{hint}</small>}
  </div>
  <div className="eyeFitTools">
   <button disabled={!fit} aria-pressed={pan} onClick={()=>moveView(!pan)}><Hand/>{s('Pan','Desplazar')}</button>
   <button disabled={!fit} onClick={()=>{focus(home);moveView(false)}}><Maximize/>{s('Fit','Centrar')}</button>
   <button disabled={!fit||frame.zoom===1} onClick={()=>zoom(-1)} aria-label={s('Zoom out','Alejar')}><Minus/></button>
   <output>{frame.zoom}×</output>
   <button disabled={!fit||frame.zoom===8} onClick={()=>zoom(1)} aria-label={s('Zoom in','Acercar')}><Plus/></button>
  </div>
  <small id="eyeFitHelp">{s('Drag a box to move it or pull a corner to resize. Arrow keys move the selection. Shift + arrows resize it.',
   'Arrastra un recuadro para moverlo o una esquina para ajustarlo. Las flechas mueven la selección. Mayús + flechas cambian el tamaño.')}</small>
  <div className="eyeFitColor">
   <label>{s('Iris tint','Color del iris')} <input type="color" value={color} onChange={e=>tint(e.target.value)}/></label>
   {['#38221a','#744925','#596b44','#537993','#6f7877'].map((hex,i)=>
    <button key={hex} aria-label={s(['Dark brown','Amber','Green','Blue','Grey'][i],['Marrón oscuro','Ámbar','Verde','Azul','Gris'][i])}
     aria-pressed={color===hex} style={{backgroundColor:hex}} onClick={()=>tint(hex)}/>)}
  </div>
  <div className="eyeFitActions">
   <button className="outline" onClick={cancel}>{s('Cancel','Cancelar')}</button>
   <button className="primary" disabled={!fit||count!==2||!!hint} onClick={()=>review({boxes:ordered,color})}>
    <RefreshCw/>{s('Review with new eyes','Revisar con ojos nuevos')}</button>
  </div>
 </div>
}
