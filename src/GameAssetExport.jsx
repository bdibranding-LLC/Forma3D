import React,{useEffect,useState} from 'react'
import {Check,Copy,Gamepad2,LoaderCircle,Settings2} from 'lucide-react'
import {api} from './storage.js'
import {gameAssets,profileNames} from './gameProfiles.js'
import {usePreferences} from './preferences.jsx'

export default function GameAssetExport({project,open,notify,busy,setBusy,savedRevision,flush}){
 const preferences=usePreferences()
 const s=(en,es)=>preferences.language==='es'?es:en
 const [settings,setSettings]=useState(null),[error,warn]=useState(''),[result,done]=useState(null)
 const choices=gameAssets(project)
 const [target,choose]=useState(project.active)
 const item=choices.find(option=>option.instance===target)??choices[0]
 useEffect(()=>{
  let live=true
  api('settings').then(data=>{
   if(!data.preferences?.gameProfiles)throw Error('Restart Forma3D to use Game asset exports.')
   if(live)setSettings(data)
  }).catch(e=>{if(live)warn(e.message)})
  return ()=>{live=false}
 },[])
 const profile=settings?.preferences.gameProfile
 const options=settings?.preferences.gameProfiles[profile]
 const extra=settings?.preferences.cleanupProfiles?.[profile]
 async function save(){
  if(busy||!item||!settings)return
  setBusy(true);warn('');done(null)
  try{
   await flush()
   const revision=savedRevision()
   if(!revision)throw Error(s('Wait for the project to finish saving, then try again.','Espera a que se guarde el proyecto y vuelve a intentarlo.'))
   let bytes
   if(item.kind==='prop'){
    const {exportObjectGLB}=await import('./objectExport.js')
    bytes=await exportObjectGLB(project,{profile,...options})
   }else if(item.kind==='environment'){
    const {environmentGLB}=await import('./environmentExport.js')
    bytes=await environmentGLB(project.environment)
   }
   const params=new URLSearchParams({project:project.id,instance:item.instance??'',revision,settings:settings.revision??''})
   const payload=new Blob(bytes?[bytes]:[],{type:'model/gltf-binary'})
   done(await api('handoff?'+params,'POST',payload))
  }catch(e){warn(e.message)}finally{setBusy(false)}
 }
 return <div className="exportBlock gameExport">
  <div className="row">
   <h2>{profile?profileNames[profile]:s('Game asset','Recurso de juego')}</h2>
   <button className="textButton" disabled={busy} onClick={()=>open('gameSettings')}><Settings2/>{s('Game settings','Ajustes de juego')}</button>
  </div>
  {!item?<p className="warning">{s('Use a visible object, environment, rigged walk or video take. For an assembled character, export a Blender scene.','Utiliza un objeto visible, entorno, caminata con esqueleto o toma de vídeo. Para un personaje compuesto, exporta una escena de Blender.')}</p>:<>
   {project.mode==='scene'&&<label className="field">{s('Animation','Animación')}
    <select value={item.instance} disabled={busy} onChange={e=>{choose(e.target.value);done(null);warn('')}}>
     {choices.map(option=><option key={option.instance} value={option.instance}>{option.name}</option>)}
    </select>
   </label>}
   {item.kind==='prop'&&options&&<>
    {(extra?.lods||extra?.collision)&&<small>{s('Static object files','Archivos del objeto estático')} · {[extra.lods&&'LOD 1 + 2',extra.collision&&s('Box collision','Colisión de caja')].filter(Boolean).join(' · ')}</small>}
    <p>{s('Combine visible parts in one GLB with their materials, size and pivots.','Combina las piezas visibles en un GLB con sus materiales, tamaños y pivotes.')}</p>
    <small>{options.scale}× · {options.front} {s('front','frente')} · {options.includeSpin?options.fps+' FPS · '+s('loops enabled','bucles activados'):s('static','estático')}</small>
   </>}
   {item.kind==='environment'&&<p>{project.environment?.kind==='terrain'
    ?s('Export terrain in metres with separate groups for ground, trees, rocks and grass.','Exporta el terreno en metros con grupos separados para suelo, árboles, rocas y hierba.')
    :s('Export the room in metres with named floor and wall groups. A hinged door keeps its pivot and opening angle.','Exporta la sala en metros con grupos para el suelo y las paredes. Las puertas abatibles conservan el pivote y el ángulo de apertura.')}</p>}
   {item.body&&<p>{s('Save only this animated body, with its original skeleton, timing and facial shapes. Scene placement and separate attachments stay here.','Guarda solo este cuerpo animado, con su esqueleto, tiempos y formas faciales. Se excluyen la ubicación y los accesorios independientes.')}</p>}
   {profile&&<small className="stageHint">{item.body?
    s('AIO Studio accepts objects and environments in Props. Walks and video takes can’t be imported there yet.',
      'Props de AIO Studio admite objetos y entornos. Aún no se pueden importar allí caminatas ni tomas de vídeo.'):
    profile==='aio'?
    s('For the Stage, import the GLB in AIO Studio → Props. Keep the matching .forma.json beside it.',
      'Para Stage, importa el GLB en AIO Studio → Props. Conserva el archivo .forma.json junto al GLB.'):
    s('Exporting an object or environment for the Stage? Choose AIO Studio / Stage in Game settings.',
      '¿Exportas un objeto o entorno para Stage? Elige AIO Studio / Stage en Ajustes de juego.')}</small>}
   {settings&&<div className="gameDestination"><small>{s('Studio handoff folder','Carpeta de entrega a Studio')}</small><code>{settings.paths.handoff}</code></div>}
   <button className="primary full" onClick={save} disabled={!settings||busy}>{busy?<LoaderCircle className="spin"/>:<Gamepad2/>}
    {busy?s('Exporting…','Exportando…'):s('Save game asset','Guardar recurso de juego')}</button>
   <small>{s('Creates a local GLB and a matching .forma.json. No upload.','Crea un GLB local y un archivo .forma.json correspondiente. Sin subir archivos.')}</small>
  </>}
  {result&&<div className="result" role="status">
   <strong><Check/>{s('Game asset saved','Recurso de juego guardado')}</strong>
   <code>{result.path}</code>
   {!!result.companions?.length&&<small>{result.companions.map(file=>file.file).join(' · ')}</small>}
   {result.lodsSkipped&&<small className="warning">{s('Could not create two smaller, aligned LODs. The main model was saved.','No se pudieron crear dos niveles menores alineados. Se guardó el modelo principal.')}</small>}
   <button className="textButton" onClick={async()=>{try{await navigator.clipboard.writeText(result.path);notify(s('Path copied.','Ruta copiada.'))}catch{notify(s('Select the path to copy it.','Selecciona la ruta para copiarla.'))}}}><Copy/>{s('Copy path','Copiar ruta')}</button>
  </div>}
  {error&&<p className="warning long" role="alert">{error}</p>}
 </div>
}
