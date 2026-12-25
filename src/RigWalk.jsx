import React,{useEffect,useRef,useState} from 'react'
import {Download,Footprints,LoaderCircle,Play} from 'lucide-react'
import {api,asset} from './storage.js'
import {usePreferences} from './preferences.jsx'

async function brandonWalk(name,key,signal){
 const part={key,kind:'Body',name:'Forma body.glb',scale:1,position:[0,0,0],rotation:[0,0,0]}
 let job=await api('build','POST',{source:'import',parts:[part],name:name+' walk',move:2,hair:0,shirt:null,brandonWalk:true})
 while(['queued','running'].includes(job.status)){
  await new Promise(resolve=>setTimeout(resolve,900))
  signal.throwIfAborted()
  job=await api('build/'+job.id)
 }
 if(job.status!=='done'||!job.walkAsset?.key)throw Error(job.error||'Restart the Forma3D server to use the Brandon rig.')
 return {...job.walkAsset,rigSource:'brandon',rigFile:job.path.split(/[\\/]/).at(-1)}
}

export default function RigWalk({p,mode,update,modeTo,loading,addWalk,assets}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [busy,setBusy]=useState(false),[error,warn]=useState('')
 const [native,choose]=useState(!!assets.template)
 const candidates=p.files.filter(f=>f.enabled&&f.kind==='Body'&&f.generatedBy==='local'&&f.type==='glb'&&f.bodySettings)
 const body=candidates.find(f=>f.key===p.active)||candidates[0]
 const request=useRef(null)
 useEffect(()=>{
  setBusy(false);warn('')
  return ()=>{request.current?.abort();request.current=null}
 },[body?.key])
 if(!body||body.armMotion)return null
 if(body.walkCycle)return <div className="genJob">
  <strong>{body.rigSource==='brandon'?'Brandon · walk_forward_in_place':'Forma Walk'}</strong>
  {body.rigSource==='brandon'?<>
   <small>{s('31 weighted bones · 3.3 s · In place','31 huesos con pesos · 3,3 s · En el sitio')}</small>
   <small style={{overflowWrap:'anywhere'}}>{s('Full rig in the export folder','Esqueleto completo en la carpeta de exportación')} · {body.rigFile}</small>
  </>:<small>{s('1.1 second loop · In place','Ciclo de 1,1 segundos · En el sitio')}</small>}
  {(mode!=='Motion'||p.active!==body.key)&&<button className="primary full" onClick={()=>{
   update({stage:5,active:body.key});modeTo('Motion')
  }}><Play/>{s('Preview walk','Ver caminata')}</button>}
  <a className="textButton" href={asset(body)} download={body.name}><Download/>{s('Download animated GLB','Descargar GLB animado')}</a>
 </div>
 async function rig(){
  if(request.current)return
  const controller=request.current=new AbortController()
  setBusy(true);warn('')
  try{
   const [module,response]=await Promise.all([import('./riggedBody.js'),fetch(asset(body),{signal:controller.signal,redirect:'error'})])
   if(!response.ok)throw Error(s('Could not load the original body.','No se pudo cargar el cuerpo original.'))
   const data=await module.walkingBody(await response.arrayBuffer(),body.bodySettings,{native})
   controller.signal.throwIfAborted()
   const {key}=await api('assets/glb','POST',new Blob([data],{type:'model/gltf-binary'}))
   controller.signal.throwIfAborted()
   const saved=native?await brandonWalk(p.name,key,controller.signal):{key,size:data.byteLength}
   if(!controller.signal.aborted)addWalk(body,saved)
  }catch(e){if(!controller.signal.aborted)warn(e.message)}
  finally{if(request.current===controller){request.current=null;setBusy(false)}}
 }
 return <div className="genJob">
  {assets.template&&<label className="field">{s('Skeleton','Esqueleto')}
   <select value={native?'brandon':'local'} disabled={busy} onChange={e=>{choose(e.target.value==='brandon');warn('')}}>
    <option value="brandon">Brandon · BodyRig</option>
    <option value="local">{s('Forma3D · 52 bones','Forma3D · 52 huesos')}</option>
   </select>
  </label>}
  <button className="primary full" onClick={rig} disabled={loading||busy}>
   {busy?<LoaderCircle className="spin"/>:<Footprints/>}
   {busy?s('Rigging body…','Creando esqueleto…'):s('Rig and walk','Crear esqueleto y caminar')}
  </button>
  <small>{native?s('Create a walking copy and save the full Brandon rig to your Blender export folder. Keep this step open while it builds.',
   'Crea una copia que camina y guarda el esqueleto completo de Brandon en la carpeta de exportación de Blender. Mantén este paso abierto.'):
   s('Create a separate walking character from this body. Other parts stay in the original project.',
   'Crea un personaje que camina a partir de este cuerpo. Las demás piezas quedan en el proyecto original.')}</small>
  {error&&<small className="warning" role="alert">{error}</small>}
 </div>
}
