import {useEffect,useState} from 'react'
import {frameStats} from './frameStats.js'
import {usePreferences} from './preferences.jsx'
import './performanceOverlay.css'

const whole=value=>Math.round(value).toLocaleString()
const tenth=value=>value.toFixed(1)

// Shows the last two seconds of drawing. The 3D views draw on demand, so the
// rate is only present while the view is moving or playing.
export default function PerformanceOverlay(){
 const {frameStats:shown,language}=usePreferences(),es=language==='es'
 const [stats,setStats]=useState(null)
 useEffect(()=>{
  if(!shown)return
  const read=()=>setStats(frameStats.summary(performance.now()-2000))
  read()
  const timer=setInterval(read,500)
  return()=>clearInterval(timer)
 },[shown])
 if(!shown||!stats)return null
 const moving=stats.frames>2&&stats.fps>0
 return <aside className="performanceOverlay" aria-label={es?'Rendimiento de la vista 3D':'3D view performance'}>
  <strong>{moving?whole(stats.fps)+' FPS':es?'En reposo':'Idle'}</strong>
  {stats.width?<dl>
   <dt>{es?'Trabajo por fotograma':'Work per frame'}</dt><dd>{moving?tenth(stats.work.median)+' ms':'—'}</dd>
   <dt>{es?'Fotograma más lento':'Slowest frame'}</dt><dd>{moving?tenth(stats.interval.max)+' ms':'—'}</dd>
   <dt>{es?'Llamadas de dibujo':'Draw calls'}</dt><dd>{whole(stats.calls)}</dd>
   <dt>{es?'Triángulos':'Triangles'}</dt><dd>{whole(stats.triangles)}</dd>
   <dt>{es?'Resolución':'Resolution'}</dt><dd>{stats.width}×{stats.height} ({stats.ratio.toFixed(2)}×)</dd>
   <dt>{es?'Geometrías, texturas':'Geometries, textures'}</dt><dd>{whole(stats.geometries)}, {whole(stats.textures)}</dd>
  </dl>:<small>{es?'Mueve la vista 3D para medir.':'Move the 3D view to measure.'}</small>}
 </aside>
}
