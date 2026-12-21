import React,{useEffect,useRef,useState} from 'react'
import {FileArchive,LoaderCircle} from 'lucide-react'
import {exportStem} from './exportName.js'
import {usePreferences} from './preferences.jsx'
import {visibleInstances} from './sceneModel.js'
import {api,download} from './storage.js'
import {activeScope} from './workspaceSession.js'

export default function ScenePackage({project,busy,setBusy,notify,flush,savedRevision}){
 const preferences=usePreferences()
 const s=(en,es)=>preferences.language==='es'?es:en
 const current=useRef(null)
 const [error,warn]=useState(''),[progress,report]=useState('')
 const count=visibleInstances(project).length
 useEffect(()=>()=>current.current?.abort(),[])
 async function save(){
  if(busy||current.current||!count)return
  const request=new AbortController(),scope=activeScope
  current.current=request
  const {signal}=request
  const changed=s('The workspace changed. Reopen the scene and try again.','El espacio de trabajo cambió. Vuelve a abrir la escena e inténtalo de nuevo.')
  setBusy(true);warn('');report(s('Saving…','Guardando…'))
  try{
   await flush()
   const revision=savedRevision()
   const {buildScenePackage}=await import('./scenePackage.js')
   signal.throwIfAborted()
   if(!revision||scope!==activeScope)throw Error(changed)
   const {blob,manifest}=await buildScenePackage(project,{signal,revision,
    fps:preferences.gameProfiles?.unreal?.fps??30,
    onProgress:(i,n)=>report(s('Packing ','Empaquetando ')+i+' / '+n)
   })
   signal.throwIfAborted()
   const latest=await api('workspace')
   signal.throwIfAborted()
   if(scope!==activeScope||savedRevision()!==revision||latest?.revision!==revision)throw Error(changed)
   download(blob,exportStem(manifest.name,preferences)+'-scene.zip')
   notify(s('Scene download started.','Descarga de escena iniciada.')+' '+manifest.assets.length+' GLB · '+(blob.size/1024**2).toFixed(1)+' MB')
  }catch(e){if(!signal.aborted)warn(e.message)}
  finally{current.current=null;setBusy(false);report('')}
 }
 return <div className="exportBlock gameExport">
  <h2>{s('Unreal scene package','Paquete de escena para Unreal')}</h2>
  <p>{s('Save visible models, rooms, terrain and embedded animations in one ZIP. Identical copies share a GLB.',
    'Guarda los modelos visibles, las salas, el terreno y las animaciones integradas en un ZIP. Las copias idénticas comparten un GLB.')}</p>
  <small>{s('Scene.forma.json records placement in metres and Unreal centimetres. Automatic placement requires a separate importer.',
    'Scene.forma.json guarda las posiciones en metros y centímetros de Unreal. La colocación automática requiere un importador independiente.')}</small>
  <small>{s('Uses the current scene. Studio characters, source videos, extra LODs and collision files are excluded.',
    'Utiliza la escena actual. Se excluyen los personajes de estudio, los vídeos originales, los LOD adicionales y los archivos de colisión.')}</small>
  {(!count||error)&&<p role="alert" className="warning">{error||s('Show at least one scene item to export.','Muestra al menos un elemento de la escena para exportar.')}</p>}
  <button className="primary full" disabled={busy||!count} onClick={save}>
   {busy?<><LoaderCircle className="spin"/>{progress}</>:<><FileArchive/>{s('Download scene package','Descargar paquete de escena')}</>}
  </button>
  {busy&&<button className="textButton" onClick={()=>current.current?.abort()}>{s('Cancel','Cancelar')}</button>}
 </div>
}
