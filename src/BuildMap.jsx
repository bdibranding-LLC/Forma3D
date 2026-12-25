import React,{useRef,useState} from 'react'
import {usePreferences} from './preferences.jsx'
import './buildMap.css'
const border=[[0,0,12,0,2],[0,0,0,12,1],[0,12,12,12,0],[12,0,12,12,0]]
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const dist=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1])
const endpoints=([x,y,u,v])=>[[x,y],[u,v]]
const same=(a,b)=>endpoints(a).every(p=>endpoints(b).some(q=>!dist(p,q)))
function proximity(point,w){
 const [[x,y],[u,v]]=endpoints(w),dx=u-x,dy=v-y
 const f=clamp(((point[0]-x)*dx+(point[1]-y)*dy)/(dx*dx+dy*dy),0,1)
 return dist(point,[x+dx*f,y+dy*f])
}
export default function BuildMap({settings:p,change}){
 const es=usePreferences().language==='es',s=(en,tr)=>es?tr:en
 const room=p.kind==='room'
 const [tool,select]=useState(0),[draft,preview]=useState(null),ref=useRef()
 const [radius,resize]=useState(3)
 const base=p.walls??[[0,0,12,0,p.window?2:0],[0,0,0,12,p.door?1:0]]
 const walls=draft?.walls??base,grove=draft?.grove??p.grove??[],heights=draft?.heights??p.heights??[]
 const labels=room?[s('Wall','Muro'),s('Door','Puerta'),s('Window','Ventana'),s('Erase','Borrar')]:
  [s('Raise','Elevar'),s('Lower','Bajar'),s('Trees','Árboles'),s('Clear trees','Quitar árboles')]
 function xy(e){
  const b=e.currentTarget.getBoundingClientRect()
  return [clamp((e.clientX-b.x)/b.width,0,1),clamp((e.clientY-b.y)/b.height,0,1)]
 }
 function drag(e){
  const stroke=ref.current
  if(!stroke)return
  const point=xy(e)
  if(room){
   const a=stroke.anchor,b=point.map(v=>Math.round(v*12)),cursor=point.map(v=>v*12)
   const nearby=base.map((w,i)=>({i,d:proximity(cursor,w)})).sort((a,b)=>a.d-b.d)[0]
   if(tool===3||!dist(a,b)){
    const i=nearby?.d<.6?nearby.i:-1
    stroke.walls=base.flatMap((w,j)=>j!==i?[w]:tool===3?[]:[[...w.slice(0,4),tool]])
   }else{
    const next=[...a,...b,tool]
    stroke.walls=[...base.filter(w=>!same(w,next)),next].slice(0,96)
   }
  }else{
   if(stroke.prev&&dist(stroke.prev,point)<(tool===2?.048:.019))return
   stroke.prev=point
   if(tool===2){
    const pos=point.map(v=>Math.round(v*1000))
    if(stroke.grove.length<256&&stroke.grove.every(v=>dist(v,pos)>32))stroke.grove.push(pos)
   }else if(tool===3)stroke.grove=stroke.grove.filter(v=>dist(v,point.map(n=>n*1000))>radius*31.25)
   else for(let i=0;i<1089;i++){
    const weight=1-dist([i%33,Math.floor(i/33)],point.map(n=>n*32))/radius
    if(weight>0)stroke.heights[i]=clamp(stroke.heights[i]+Math.round((tool?-35:35)*weight*weight),-400,600)
   }
  }
  preview({...stroke})
 }
 function begin(e){
  if(e.button||!e.isPrimary)return
  e.currentTarget.setPointerCapture(e.pointerId)
  ref.current=room?{anchor:xy(e).map(v=>Math.round(v*12))}:
   {heights:p.heights?.slice()??Array(1089).fill(0),grove:grove.slice()}
  drag(e)
 }
 function finish(e){
  if(!ref.current)return
  if(room)drag(e)
  const {walls,heights,grove}=ref.current
  change(room?{walls}:tool<2?{heights}:{grove})
  ref.current=null;preview(null)
 }
 const short=walls.some(([a,b,c,d,m])=>m&&Math.hypot((c-a)*p.width/12,(d-b)*p.depth/12)<1.4)
 return <details className="buildMap">
  <summary>{room?s('Draw floor plan','Dibujar plano'):s('Sculpt terrain','Esculpir terreno')}</summary>
  <div className="brushTools">{labels.map((name,i)=><button key={i} aria-pressed={i===tool} onClick={()=>select(i)}>{name}</button>)}</div>
  <svg role="application" aria-label={room?'Floor plan':'Terrain brush'} viewBox="0 0 240 240" preserveAspectRatio="none"
   style={{aspectRatio:p.width/p.depth}} onPointerDown={begin} onPointerMove={drag} onPointerUp={finish}
   onPointerCancel={()=>{preview(null);ref.current=null}}>
   {!room&&heights.map((h,i)=>h!==0&&<rect key={i} x={i%33*7.5-3.75} y={Math.floor(i/33)*7.5-3.75} width={7.6} height={7.6}
    fill={h>0?'#ffd383':'#5496e5'} opacity={Math.min(.95,.14+Math.abs(h)/180)}/>)}
   {Array.from({length:13},(_,i)=><path key={i} stroke="#bdcacc" opacity=".28" strokeWidth=".6" d={'M0 '+i*20+'h240M'+i*20+' 0v240'}/>)}
   {room?walls.map(([x,y,u,v,m],i)=><g key={i}>
    <line x1={20*x} y1={20*y} x2={20*u} y2={20*v} stroke="#e5e4f5" strokeWidth="4" strokeLinecap="round"/>
    {!!m&&<line x1={13*x+7*u} y1={13*y+7*v} x2={7*x+13*u} y2={7*y+13*v} stroke={m===1?'#f5b264':'#56e5ef'} strokeWidth="6"/>}
   </g>):grove.map(([u,v],i)=><circle key={i} cx={u*.24} cy={v*.24} r="4" fill="#6fd4a0" stroke="#baf6d3"/>)}
  </svg>
  {room?<><div className="row">
   <button className="textButton" onClick={()=>change({walls:border})}>{s('Enclose room','Cerrar sala')}</button>
   <button className="textButton" onClick={()=>change({walls:[]})}>{s('Clear walls','Borrar muros')}</button></div>
   <small>{s('Drag between grid points. Tap a wall to add a door (gold) or window (blue).','Arrastra entre puntos. Toca un muro para colocar puertas o ventanas.')}</small>
   {short&&<small role="status">{s('Openings need a wall at least 1.4 m long.','Los huecos requieren un muro de 1,4 m.')}</small>}
   {p.walls&&<button className="textButton" onClick={()=>change({walls:undefined})}>{s('Restore preset walls','Restaurar muros')}</button>}
  </>:<>
   <label className="row">{s('Brush radius','Radio')}<input type="range" min="1" max="9" value={radius} onChange={e=>resize(+e.target.value)}/></label>
   <small>{s('Drag to sculpt or plant. Clearing trees removes painted trees only.','Arrastra para esculpir o plantar. Solo se quitan árboles pintados.')}</small>
   <button className="textButton" onClick={()=>change({heights:undefined,grove:undefined})}>{s('Reset brush edits','Restablecer pincel')}</button>
  </>}
 </details>
}
