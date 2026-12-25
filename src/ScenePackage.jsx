import React,{useEffect,useRef,useState} from 'react'
import {FileArchive,LoaderCircle} from 'lucide-react'
import {exportStem} from './exportName.js'
import {usePreferences} from './preferences.jsx'
import {needsSceneBake,scenePackageBlockers} from './scenePackageChecks.js'
import {directorFPS} from './director.js'
import {scenePlayback} from './sceneBuild.js'
import {PropClipChoice,usePropClips} from './PropClipChoice.jsx'
import {api,download} from './storage.js'
import {activeScope} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import CyclesAnimation from './CyclesAnimation.jsx'
import {hdrLimit} from './cyclesMovie.js'

async function bake(bytes,signal){
 const result=await fetch('/api/bake-materials',{method:'POST',headers:{...editorHeaders(),'X-Forma-Scope':activeScope},
  body:new Blob([bytes],{type:'model/gltf-binary'}),redirect:'error',mode:'same-origin',signal})
 if(!result.ok)throw Error((await result.json().catch(()=>null))?.error||'Could not bake the scene materials.')
 return new Uint8Array(await result.arrayBuffer())
}

export default function ScenePackage({project,busy,setBusy,notify,flush,savedRevision,selectItem,movie=false,connected}){
 const preferences=usePreferences()
 const s=(en,es)=>preferences.language==='es'?es:en
 const current=useRef(null)
 const [error,warn]=useState(''),[progress,report]=useState('')
 const blockers=scenePackageBlockers(project,preferences.language,movie)
 const [sample,setSample]=useState(false)
 const [hdr,setHDR]=useState(null)
 const required=!blockers.length&&needsSceneBake(project)
 const clips=usePropClips(blockers.length?null:project)
 useEffect(()=>()=>current.current?.abort(),[])
 async function save(cycles=null){
  if(busy||current.current||blockers.length||clips.blocked)return
  const request=new AbortController(),scope=activeScope
  current.current=request
  const {signal}=request
  const changed=s('The workspace changed. Reopen the scene and try again.','El espacio de trabajo cambió. Vuelve a abrir la escena e inténtalo de nuevo.')
  setBusy(true);warn('');report(s('Saving…','Guardando…'))
  try{
   await flush()
   const revision=savedRevision(project)
   const {buildScenePackage}=await import('./scenePackage.js')
   signal.throwIfAborted()
   if(!revision||scope!==activeScope||savedRevision(project)!==revision)throw Error(changed)
   const {blob,manifest}=await buildScenePackage(project,{signal,revision,bake,includeClips:clips.includeClips,
    bakeAnimation:sample,cycles:cycles?{...cycles,hdr}:null,
    onPrepare:(i,n)=>report(s('Preparing motion ','Preparando animación ')+i+' / '+n),
    onSample:(i,n)=>report(s('Baking frame ','Calculando fotograma ')+i+' / '+n),
    fps:preferences.gameProfiles?.unreal?.fps??30,
    onProgress:(i,n)=>report(s('Packing ','Empaquetando ')+i+' / '+n)
   })
   signal.throwIfAborted()
   const latest=await api('workspace')
   signal.throwIfAborted()
   if(scope!==activeScope||savedRevision(project)!==revision||latest?.revision!==revision)throw Error(changed)
   if(cycles){
    report(s('Sending to local Blender…','Enviando a Blender local…'))
    const queued=await api('cycles-movie','POST',blob)
    if(signal.reason==='cancel'&&queued?.id)return await api('build/'+queued.id+'/cancel','POST',{})
    return queued
   }
   download(blob,exportStem(manifest.name,preferences)+'-scene.zip')
   notify(s('Scene download started.','Descarga de escena iniciada.')+' '+manifest.assets.length+' GLB · '+(blob.size/1024**2).toFixed(1)+' MB')
  }catch(e){if(!signal.aborted)warn(e.message)}
  finally{current.current=null;setBusy(false);report('')}
 }
 return <div className="exportBlock gameExport">
  {!movie&&<>
  <h2>{s('Blender + Unreal scene package','Paquete de escena para Blender y Unreal')}</h2>
  <p>{s('Save visible models, rooms, terrain and embedded animations in one ZIP. Identical copies share a GLB.',
    'Guarda los modelos visibles, las salas, el terreno y las animaciones integradas en un ZIP. Las copias idénticas comparten un GLB.')}</p>
  {!blockers.length&&(required||scenePlayback(project).duration>0)&&<label className="check">
   <input type="checkbox" checked={required||sample} disabled={busy||required} onChange={e=>setSample(e.target.checked)}/>
   {s('Bake the full timeline','Guardar toda la animación por fotogramas')} · {directorFPS(project)} fps
  </label>}
  {(required||sample)&&<small>{s('Layers, paths, interactions and camera cuts are sampled together. Blender also animates supported hair and clothing.',
    'Las capas, trayectorias, interacciones y cortes de cámara se calculan juntos. Blender también anima las prendas y el pelo compatibles.')}</small>}
  <small>{s('Blender 5.2 · Extract the ZIP, open ImportBlender.py in the Scripting workspace and run it to create an editable scene.',
   'Blender 5.2 · Extrae el ZIP, abre ImportBlender.py en el espacio de trabajo Scripting y ejecútalo para crear una escena editable.')}</small>
  <small>{s('Unreal Engine 5.7 · Extract the ZIP, enable Python and Sequencer Scripting, then run ImportForma.py from Tools → Execute Python Script. It places actors and cameras in the current level.',
    'Unreal Engine 5.7 · Extrae el ZIP, activa Python y Sequencer Scripting y ejecuta ImportForma.py en Herramientas → Ejecutar script de Python. Coloca los actores y las cámaras en el nivel actual.')}</small>
  <small>{s('Run it again to refresh generated actors. Review the Output Log and save the level after checking the import.',
    'Vuelve a ejecutarlo para actualizar los actores generados. Revisa el registro de salida y guarda el nivel tras comprobar la importación.')}</small>
  {!required&&!sample&&project.instances.some(i=>i.project?.files?.some(f=>f.design))&&<small>{s('GLBs include garment fit. Bake the full timeline for Blender cloth and hair motion.',
    'Los GLB incluyen el ajuste de las prendas. Guarda la animación por fotogramas para la tela y el pelo en Blender.')}</small>}
  {!!project.cameraViews?.length&&<small>{s('Saved cameras in the manifest','Cámaras guardadas en el manifiesto')} · {project.cameraViews.length}</small>}
  {!!project.director?.shots?.length&&<small>{s('Sequencer shots','Tomas de Sequencer')} · {project.director.shots.length}</small>}
  </>}
  <PropClipChoice clips={clips} busy={busy} s={s} changed={()=>warn('')}/>
  {!movie&&<small>{s('Hide studio characters and studio hair first. The ZIP excludes source videos, extra LODs and collision files.',
    'Oculta primero los personajes y el pelo de estudio. El ZIP excluye los vídeos originales, los LOD adicionales y los archivos de colisión.')}</small>}
  {blockers.length>0&&<section role="alert" className="exportSpace">
   <strong>{s('Before you export','Antes de exportar')}</strong>
   {blockers.map(({id,name,reasons},i)=><React.Fragment key={i}>
    {name&&<div><strong style={{overflowWrap:'anywhere'}}>{name}</strong>
     <button className="textButton" aria-label={s('Select ','Seleccionar ')+name} onClick={()=>selectItem(id)}>{s('Select','Seleccionar')}</button></div>}
    <span className="warning">{reasons.join(' ')}</span>
   </React.Fragment>)}
  </section>}
  {movie&&<details className="exportSpace">
   <summary>{s('Environment lighting','Luz de entorno')} · {hdr?.name||s('Optional HDR','HDR opcional')}</summary>
   <small>{s('Use a Radiance .hdr for the backdrop and reflections in this local render. The source file stays out of the scene ZIP.',
    'Usa un archivo .hdr para el fondo y los reflejos de este renderizado local. El ZIP de la escena no incluye el archivo.')}</small>
   <input aria-label="Cycles HDR" disabled={busy} type="file" accept=".hdr" style={{maxWidth:'100%'}} onChange={e=>{
    const file=e.target.files[0];e.target.value=''
    if(!file)return
    if(!file.size||file.size>hdrLimit){warn(s('Choose an HDR up to 64 MiB.','Elige un HDR de hasta 64 MiB.'));return}
    warn('');setHDR(file)
   }}/>
   {hdr&&<button className="textButton" disabled={busy} onClick={()=>setHDR(null)}>{s('Remove HDR','Quitar HDR')}</button>}
  </details>}
  {error&&<p role="alert" className="warning">{error}</p>}
  {movie?<CyclesAnimation {...{s,project,connected,busy,save,progress}} blocked={blockers.length>0||clips.blocked}/>:
   <button className="primary full" disabled={busy||blockers.length>0||clips.blocked} onClick={()=>save()}>
   {busy?<><LoaderCircle className="spin"/>{progress}</>:<><FileArchive/>{s('Download scene package','Descargar paquete de escena')}</>}
  </button>}
  {busy&&<button className="textButton" onClick={()=>current.current?.abort('cancel')}>{s('Cancel','Cancelar')}</button>}
 </div>
}
