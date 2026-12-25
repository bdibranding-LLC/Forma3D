import React,{useEffect,useRef,useState} from 'react'
import {Download,X} from 'lucide-react'
import {expressions,paintSheet,sheetPoses,tileSize} from './expressionSheet.js'

export default function ExpressionSheet({preview,expression,strength,s,close}){
 const dialog=useRef(),frames=useRef({}),tiles=useRef(new Map())
 const [selection,choose]=useState(()=>[...new Set(['smile','blink',expression])].filter(key=>key!=='neutral'))
 const [intensity,setIntensity]=useState(strength)
 const [result,setResult]=useState(null),[error,warn]=useState(''),[saving,save]=useState(false)
 const poses=sheetPoses(selection,intensity)
 const signature=poses.map(p=>p.key+p.percent).join(',')
 const ready=result===signature
 useEffect(()=>{
  const element=dialog.current,cache=tiles.current
  element.showModal()
  return ()=>{cache.clear();element.close()}
 },[])
 useEffect(()=>{
  warn('')
  setResult(null)
  // Wait for a drag to settle before drawing all the expressions again.
  const timer=setTimeout(()=>{
   try{
    preview.current.compare(sheetPoses(selection,intensity),frames.current,tiles.current)
    setResult(signature)
   }catch{
    warn(s('Could not render the expressions. Close this sheet and try again.','No se pudieron renderizar las expresiones. Cierra la hoja e inténtalo de nuevo.'))
   }
  },130)
  return ()=>clearTimeout(timer)
 },[selection,intensity,signature,preview])
 function toggle(key){
  choose(old=>old.includes(key)?old.filter(id=>id!==key):[...old,key])
 }
 async function download(){
  if(!ready||saving)return
  save(true)
  warn('')
  try{
   const image=document.createElement('canvas')
   paintSheet(image,frames.current,poses,s)
   const blob=await new Promise(resolve=>image.toBlob(resolve,'image/png'))
   if(!blob)throw Error()
   const a=document.createElement('a')
   a.href=URL.createObjectURL(blob)
   a.download='Forma3D-Expressions-'+intensity+'.png'
   try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(a.href),30000)}
  }catch{warn(s('Could not save the PNG.','No se pudo guardar el PNG.'))}
  finally{save(false)}
 }
 return <dialog className="expressionSheet" ref={dialog} aria-labelledby="expressionTitle" onCancel={e=>{e.preventDefault();close()}}>
  <div className="modalInner">
   <div className="row"><h2 id="expressionTitle">{s('Compare expressions','Comparar expresiones')}</h2>
    <button className="icon" aria-label={s('Close comparison','Cerrar comparación')} onClick={close}><X/></button>
   </div>
   <div className="sheetOptions" role="group" aria-label={s('Expressions','Expresiones')}>
    {Object.keys(expressions).filter(key=>key!=='neutral').map(key=>
     <button key={key} className="outline" aria-pressed={selection.includes(key)} disabled={saving}
      onClick={()=>toggle(key)}>{s(...expressions[key])}</button>)}
   </div>
   <div className="sheetFrames" aria-busy={!ready&&!error} data-count={poses.length}>
    {poses.map(({key,percent})=><figure key={key}>
     <canvas ref={el=>{frames.current[key]=el}} width={tileSize} height={tileSize} aria-label={s(...expressions[key])+' '+percent+'%'}/>
     <figcaption><b>{s(...expressions[key])}</b><span>{percent}%</span></figcaption>
    </figure>)}
   </div>
   <div className="sheetFooter">
    <label className="bodySlider">
     <span className="row">{s('Intensity','Intensidad')}<output>{intensity}%</output></span>
     <input type="range" aria-label={s('Expression intensity','Intensidad de expresión')} min="0" max="100" value={intensity}
      disabled={saving} onChange={e=>setIntensity(e.target.valueAsNumber)}/>
    </label>
    <button className="primary" disabled={!selection.length||!ready||saving} onClick={download}>
     <Download/>{s('Save PNG','Guardar PNG')}
    </button>
   </div>
   {error?<small role="alert" className="warning">{error}</small>:
    <small role="status">{!selection.length?s('Select an expression to compare with Neutral.','Elige una expresión para compararla con Neutra.'):
     ready?s('The character will still save with a neutral expression.','El personaje se guardará con una expresión neutra.'):
     s('Rendering expressions…','Renderizando expresiones…')}</small>}
  </div>
 </dialog>
}
