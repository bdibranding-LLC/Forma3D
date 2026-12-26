import {useEffect,useRef,useState} from 'react'
import {watchContext} from './contextRecovery.js'
import {usePreferences} from './preferences.jsx'

const note={position:'absolute',left:'50%',top:'32%',transform:'translateX(-50%)',display:'flex',flexDirection:'column',
 alignItems:'center',gap:10,maxWidth:'min(26rem,90%)',padding:'12px 16px',color:'#eee',fontSize:14,textAlign:'center',
 borderRadius:9,background:'#19191ef2',zIndex:5}

// Wraps a 3D view. A lost context remounts the view on a new canvas. The
// project and the pending edits live outside the view and are unaffected.
export default function ContextRecovery({children}){
 const {language}=usePreferences(),es=language==='es'
 const guard=useRef(null)
 const [generation,rebuild]=useState(0),[state,set]=useState('ready')
 useEffect(()=>watchContext(guard.current,{
  lost:()=>set('lost'),
  stalled:()=>set('stalled'),
  restored:()=>{set('ready');rebuild(n=>n+1)}
 }),[])
 return <div ref={guard} style={{display:'contents'}} data-context={state}>
  <div key={generation} style={{display:'contents'}}>{children}</div>
  {state!=='ready'&&<div role="alert" style={note}>
   <span>{state==='lost'?(es?'Se reinició la tarjeta gráfica. Restaurando la vista 3D…':'The graphics device was reset. Restoring the 3D view…'):
    (es?'La vista 3D no volvió por sí sola. Tu proyecto no ha cambiado.':'The 3D view did not come back by itself. Your project is unchanged.')}</span>
   {state==='stalled'&&<button className="primary" onClick={()=>{set('ready');rebuild(n=>n+1)}}>{es?'Restaurar la vista 3D':'Restore 3D view'}</button>}
  </div>}
 </div>
}
