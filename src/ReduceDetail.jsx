import {useEffect,useRef,useState} from 'react'
import {Modal} from './Panels'
import {usePreferences} from './preferences.jsx'
import {api,asset} from './storage'
import {editorHeaders} from './editorSession.js'
import {attachReduced} from './importCleanup.js'
import './reduceDetail.css'

const megabytes=bytes=>(bytes/1024/1024).toFixed(bytes<1024*1024*10?1:0)+' MB'

// Reduces the triangle count of one GLB file and adds the result as a copy.
// The count shown is the count the copy will really have.
export default function ReduceDetail({file,update,close}){
 const {language}=usePreferences(),es=language==='es',s=(en,other)=>es?other:en
 const [source,setSource]=useState(null),[keep,setKeep]=useState(50)
 const [result,setResult]=useState(null),[error,setError]=useState(''),[saving,setSaving]=useState(false)
 const tools=useRef(null),run=useRef(0)
 const number=value=>value.toLocaleString(language)
 useEffect(()=>{
  let live=true
  ;(async()=>{
   const [{MeshoptSimplifier},reduce,reply]=await Promise.all([import('three/addons/libs/meshopt_simplifier.module.js'),import('./reduceGLB.js'),
    fetch(asset(file),{headers:editorHeaders()})])
   if(!reply.ok)throw Error(s('The file could not be read.','No se pudo leer el archivo.'))
   const bytes=new Uint8Array(await reply.arrayBuffer())
   await MeshoptSimplifier.ready
   const {json}=(await import('./expandGLB.js')).readGLB(bytes)
   if(!live)return
   tools.current={simplifier:MeshoptSimplifier,reduce:reduce.reduceGLB}
   setSource({bytes,...reduce.countTriangles(json)})
  })().catch(e=>{if(live)setError(e.message)})
  return()=>{live=false}
 },[file.key])
 // Recalculate shortly after the slider stops, so dragging stays smooth.
 useEffect(()=>{
  if(!source)return
  const id=++run.current
  setResult(null)
  const timer=setTimeout(()=>{
   try{
    const next=tools.current.reduce(source.bytes,keep/100,tools.current.simplifier)
    if(run.current===id){setResult(next);setError('')}
   }catch(e){if(run.current===id)setError(e.message)}
  },180)
  return()=>clearTimeout(timer)
 },[source,keep])
 async function apply(){
  if(!result||saving)return
  setSaving(true)
  try{
   const name=file.name.replace(/\.glb$/i,'')+'.glb'
   const {key}=await api('assets/glb','POST',new File([result.bytes],name,{type:'model/gltf-binary'}))
   update(old=>attachReduced(old,file,{key,size:result.bytes.length}))
   close()
  }catch(e){setError(e.message);setSaving(false)}
 }
 const unchanged=result&&result.after>=result.before
 const short=result&&!unchanged&&result.after>result.before*keep/100*1.15
 return <Modal title={s('Reduce detail','Reducir detalle')} open={()=>{if(!saving)close()}}>
  <div className="reduceDetail">
   <p>{file.name}</p>
   {!source&&!error&&<p role="status">{s('Reading the model…','Leyendo el modelo…')}</p>}
   {source&&<>
    <label htmlFor="reduceKeep">{s('Triangles to keep','Triángulos que se conservan')} · {keep}%</label>
    <input id="reduceKeep" type="range" min="5" max="100" step="5" value={keep} disabled={saving} onChange={e=>setKeep(Number(e.target.value))}/>
    <dl aria-live="polite">
     <div><dt>{s('Now','Ahora')}</dt><dd>{number(source.triangles)} {s('triangles','triángulos')} · {megabytes(source.bytes.length)}</dd></div>
     <div><dt>{s('After','Después')}</dt><dd>{result?<>{number(result.after+(source.triangles-result.before))} {s('triangles','triángulos')} · {megabytes(result.bytes.length)}</>:s('Calculating…','Calculando…')}</dd></div>
    </dl>
    {short&&<small>{s('This model cannot go lower without tearing its surface, so it stops here.','Este modelo no puede bajar más sin romper su superficie, así que se detiene aquí.')}</small>}
    {unchanged&&keep<100&&<small>{s('Nothing can be removed from this model.','No se puede quitar nada de este modelo.')}</small>}
    <small>{s('A reduced copy is added and shown. The original stays in the project, hidden, and you can switch back to it.','Se añade y se muestra una copia reducida. El original queda en el proyecto, oculto, y puedes volver a él.')}</small>
   </>}
   {error&&<p role="alert" className="error">{error}</p>}
   <div className="choices"><button className="outline" disabled={saving} onClick={close}>{s('Cancel','Cancelar')}</button>
    <button className="primary" disabled={!result||unchanged||saving} onClick={apply}>{saving?s('Adding…','Añadiendo…'):s('Add reduced copy','Añadir copia reducida')}</button></div>
  </div>
 </Modal>
}
