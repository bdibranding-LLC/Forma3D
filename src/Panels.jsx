import React,{useEffect,useRef,useState} from 'react'
import {Box,Check,ChevronDown,Copy,Download,FileArchive,Folder,LoaderCircle,Plus,Trash2,UserRound,X} from 'lucide-react'
import {character,steps,included,exportBeard,exportParts,chapter,hairStyles,promptFor,isMesh} from './model'
import {objectProject,objectArchive} from './objectModel.js'
import {House,Layers3,Mountain} from 'lucide-react'
import {environmentProject} from './environmentModel.js'
import {sceneProject,sceneFiles,visibleInstances,libraryProjects,addInstance} from './sceneModel.js'
import {buildScene} from './sceneBuild.js'
import {beardStyles} from './beardStyles'
import {faceSettings} from './sculpt.js'
import {asset,api,buildCharacter,download,readable} from './storage'
import {Budget,FileList,Transform} from './Inspector'
import {selectedHair} from './hair'
import {colorName,hasGroom,parseHairColor} from './hairColor'
import {skinName} from './skinTone.js'
import {editedLine,getHairline} from './hairline'
import {supported} from './headLock'
import {piercingSummary} from './piercings'
import {wristSummary} from './wristwear'
import {ringSummary} from './rings'
import companyMark from './bdibranding-symbol-offwhite.svg?no-inline'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {exportStem} from './exportName.js'
import {RenderOptions} from './RenderTools'
import {lightingFor} from './renderSettings.js'
import GameAssetExport from './GameAssetExport.jsx'
import {PortableExport} from './PortableProject.jsx'
import ScenePackage from './ScenePackage.jsx'

export function Modal({open,title,children}){
 const t=translator(usePreferences().language)
 const dialog=useRef()
 useEffect(()=>{const d=dialog.current;d.showModal();return()=>d.close()},[])
 return <dialog ref={dialog} onCancel={e=>{e.preventDefault();open(null)}} onClick={e=>{if(e.target===dialog.current)open(null)}} aria-label={t(title)}>
  <div className="modalInner"><div className="row"><h1>{t(title)}</h1><button className="icon" aria-label={t('Close dialog')} onClick={()=>open(null)}><X/></button></div>{children}</div>
 </dialog>
}
export function CreateDialog({open,projects,create,assets,p}){
 const t=translator(usePreferences().language)
 const [name,rename]=useState(''),[base,select]=useState('import')
 const [mode,setMode]=useState(p.mode||'character')
 const [useCurrent,include]=useState(false)
 const object=mode==='object',scene=mode==='scene',environment=mode==='environment',available=libraryProjects([p]).length>0
 const [kind,chooseKind]=useState('room')
 const duplicate=projects.some(c=>c.name.toLowerCase()===name.trim().toLowerCase())
 function submit(e){
  e.preventDefault()
  if(!name.trim()||duplicate)return
  const project=scene?sceneProject(name.trim()):environment?environmentProject(name.trim(),kind):object?objectProject(name.trim()):character(name.trim(),base)
  if(scene&&available&&useCurrent)Object.assign(project,addInstance(project,p))
  create(project)
 }
 return <Modal open={open} title="New project">
 <form onSubmit={submit}>
  <div className="genProviders projectModes">
   {[['character',UserRound,'Character mode'],['object',Box,'Object mode'],['environment',Mountain,'Environment mode'],['scene',Layers3,'Scene mode']].map(([key,Icon,label])=>
    <button type="button" key={key} aria-pressed={key===mode} onClick={()=>setMode(key)}><Icon/>{t(label)}</button>)}
  </div>
  <label className="field">{t('Project name')}<input required maxLength={64} value={name} autoFocus onChange={e=>rename(e.target.value)} placeholder={t('Enter a name')}/></label>
  {duplicate&&<small className="warning">{t('A project already has this name.')}</small>}
  {environment?<><strong>{t('Starting point')}</strong>
    <div className="bases">
     <button type="button" aria-pressed={kind==='room'} onClick={()=>chooseKind('room')}><House/><span>{t('Room')}<small>{t('Set the dimensions, openings and finishes of a cutaway room.')}</small></span></button>
     <button type="button" aria-pressed={kind==='terrain'} onClick={()=>chooseKind('terrain')}><Mountain/><span>{t('Terrain')}<small>{t('Shape a landscape with hills, trees and a level clearing.')}</small></span></button>
    </div></>:scene?<><p>{t('Arrange characters, objects and environments from your library in one 3D scene.')}</p>
   {available&&<label className="genCheck"><input type="checkbox" checked={useCurrent} onChange={e=>include(e.target.checked)}/>{t('Start with {name}',{name:p.name})}</label>}</>:
   object?<p>{t('Generate an object from a photo, or assemble GLB and OBJ files in an empty scene.')}</p>:assets.template?<><strong>{t('Starting point')}</strong>
  <div className="bases">
   <button type="button" aria-pressed={base==='import'} onClick={()=>select('import')}><Box/><span>{t('Blank character')}<small>{t('Start with a concept sheet and assemble your own GLB or OBJ parts.')}</small></span></button>
   <button type="button" aria-pressed={base==='brandon'} onClick={()=>select('brandon')}><img src="/portraits/2-37.png" alt=""/><span>{t('Brandon template')}<small>{t('Keep the v48 face and rig. Customize hair, shirt, parts and movement.')}</small></span></button>
  </div></>:<p>{t('Start with a blank character and assemble your own GLB or OBJ parts.')}</p>}
 <div className="actions"><button type="button" onClick={()=>open(null)}>{t('Cancel')}</button><button disabled={!name.trim()||duplicate} className="primary"><Plus/>{t(scene?'Create scene':environment?'Create environment':object?'Create object project':'Create character')}</button></div>
 </form>
 </Modal>
}
export function FilesDialog(props){
 const t=translator(usePreferences().language)
 const {p,update,open,projects,notify}=props
 const [name,rename]=useState(p.name),[removing,ask]=useState(null)
 const duplicate=projects.some(c=>c.id!==p.id&&c.name.toLowerCase()===name.trim().toLowerCase())
 const file=p.files.find(f=>f.key===p.active)
 return <Modal open={open} title="Project settings">
 <div className="brandCredit">
  <img src={companyMark} alt="bdibranding" width="66" height="66"/>
  <div><strong>bdibranding LLC</strong><span>{t('Design and development')}</span></div>
 </div>
 <div className="rename"><input maxLength={64} aria-label={t('Project name')} value={name} onChange={e=>rename(e.target.value)}/><button disabled={!name.trim()||duplicate||p.name===name.trim()} className="outline" onClick={()=>{update({name:name.trim()});notify(t('Project renamed.'))}}>{t('Rename')}</button></div>
 {duplicate&&<small className="warning">{t('A project already has this name.')}</small>}
 {p.mode==='environment'?<div className="row"><strong>{t('Environment mode')}</strong><span className="muted">{p.environment.width} × {p.environment.depth} m</span></div>:
  p.mode==='scene'?<div className="row"><strong>{t('Scene mode')}</strong><span className="muted">{t('{count} visible items',{count:visibleInstances(p).length})}</span></div>:<>
 <div className="row"><strong>{t(p.mode==='object'?'Object mode':p.source==='brandon'?'Brandon v48 template':'Custom assembly')}</strong><span className="muted">{included(p).length} {t(included(p).length===1?'part visible':'parts visible')}</span></div>
 <p>{t('Select a file to inspect it. Hidden parts stay in the project and are excluded from the Blender scene.')}</p>
 {p.files.length?<div>{p.files.map(f=><div key={f.key} className="managedFile"><FileList {...props} files={[f]}/><button className="icon" aria-label={t('Remove {name}',{name:f.name})} onClick={()=>ask(f.key)}><Trash2/></button>
 {removing===f.key&&<div className="confirm">{t(f.kind==='Piercing'?'Remove this mesh and its worn copies?':'Remove from this project?')}<button onClick={()=>ask(null)}>{t('Cancel')}</button><button className="warning" onClick={()=>{update({files:p.files.filter(x=>x.key!==f.key),active:p.active===f.key?null:p.active,
   ...(f.kind==='Piercing'?{piercings:(p.piercings||[]).filter(item=>item.piercingKey!==f.key)}:{}),
   ...(p.necklace?.shape==='import'&&p.necklace.pendantKey===f.key?{necklace:{...p.necklace,pendant:false,shape:'disc',pendantKey:undefined}}:{})});ask(null)}}>{t('Remove')}</button></div>}
 </div>)}</div>:<div className="noFiles">{t(p.mode==='object'?'Add an object or a reference photo to see it here.':'Add files from a workflow step to see them here.')}</div>}
 {file&&isMesh(file)&&<Transform {...props} file={file}/>}
 </>}
 <Budget {...props}/>
 </Modal>
}
async function saveArchive(p,hairInfo,preferences){
 const {zipSync,strToU8}=await import('fflate')
 const doc=['scene','environment'].includes(p.mode)?{...p}:p.mode==='object'?objectArchive(p):{...p,steps:steps.map((s,i)=>({title:s.title,complete:p.done.includes(i),tutorial:preferences.localOnly?undefined:chapter(s.time),instructions:promptFor({...p,stage:i}),checklist:s.tasks.map((name,k)=>({name,checked:!!p.tasks[i+'-'+k]}))}))}
 if(hairInfo)doc.hairInfo=hairInfo
 if(hasGroom(p))doc.hairline=getHairline(p)
 const files={'project.json':strToU8(JSON.stringify(doc,null,2))}
 const environments=p.mode==='environment'?[p]:p.mode==='scene'?p.instances.map(i=>i.project).filter(c=>c.mode==='environment'):[]
 if(environments.length){
  const {environmentGLB}=await import('./environmentExport.js')
  const recipes=new Map()
  const paths=[]
  for(const e of environments){
   const key=JSON.stringify(e.environment)
   if(!recipes.has(key)){
    const path='environments/'+e.environment.kind+'-'+(recipes.size+1)+'.glb'
    files[path]=await environmentGLB(e.environment)
    recipes.set(key,path)
   }
   paths.push({projectId:e.id,settings:e.environment,file:recipes.get(key)})
  }
  files['environments/index.json']=strToU8(JSON.stringify(paths,null,2))
 }
 if(doc.steps)files['workflow.txt']=strToU8(doc.steps.map(s=>[(s.complete?'[x] ':'[ ] ')+s.title,s.tutorial,s.instructions,...s.checklist.map(t=>(t.checked?'  [x] ':'  [ ] ')+t.name)].join('\n')).join('\n\n'))
 const assets=new Map((p.mode==='scene'?sceneFiles(p):p.files).map(f=>[f.key,f]))
 for(const item of p.wardrobeItems||[]){
  for(const f of item.piercingFiles||[])assets.set(f.key,f)
  for(const f of item.pieces||[])assets.set(f.key,f)
  if(item.charm)assets.set(item.charm.key,item.charm)
 }
 for(const f of assets.values()){
  const r=await fetch(asset(f));if(!r.ok)throw Error(translator(preferences.language)('Could not read {name}',{name:f.name}))
  files['assets/'+f.key]=new Uint8Array(await r.arrayBuffer())
 }
 download(new Blob([zipSync(files,{level:0})],{type:'application/zip'}),exportStem(p.name,preferences)+'-workflow.zip')
}
export function ExportDialog({p,open,job,onJob,notify,moves,library,assets,modeTo,renderRequest,savedRevision,flush}){
 const preferences=usePreferences()
 const t=translator(preferences.language)
 const [format,setFormat]=useState(preferences.exportFormat)
 const [busy,setBusy]=useState(false),[connected,status]=useState(null)
 useEffect(()=>{api('health').then(r=>status(r.blender)).catch(()=>status(false))},[])
 const base=p.source==='brandon',parts=exportParts(p),pending=['running','queued'].includes(job?.status)
 const scene=p.mode==='scene',environment=p.mode==='environment',count=scene?visibleInstances(p).length:environment?1:parts.length
 const cut=selectedHair(library,p),empty=!base&&!count&&!cut
 useEffect(()=>{
  if(format==='png'&&!empty)modeTo('3D model')
 },[format,empty,modeTo])
 const hairInfo=cut?{label:cut.label,tags:[...new Set([cut.family,cut.presentation,cut.length,...cut.types,...cut.tags])]}:undefined
 const hairName=cut?.label||(base?hairStyles.find(([id])=>id===p.hair)?.[1]:null)
 const beard=exportBeard(p)
 const {mustache,beardColor,sculpt}=faceSettings(p)
 const beardName=beardStyles.find(style=>style.id===beard)?.label
 const hairColor=hasGroom(p)?parseHairColor(p.hairColor):null
 const hairline=editedLine(p)?getHairline(p):null
 async function build(){
  onJob({status:'queued'})
  try{
   let next=scene||environment?await buildScene(p):await buildCharacter(p,{name:p.name,source:p.source,move:p.move,hair:p.hair,hairFit:p.hairFit,hairInfo,hairColor,hairline,beard,...faceSettings(p),shirt:p.shirt,parts})
   onJob(next)
   while(['queued','running'].includes(next.status)){
    await new Promise(r=>setTimeout(r,1100))
    next=await api('build/'+next.id);onJob(next)
   }
   notify(t(next.status==='done'?'{name} saved to the exports folder.':'Blender export failed. Open Export for details.',{name:p.name}))
  }catch(e){onJob({status:'error',error:e.message})}
 }
 const object=p.mode==='object'
 return <Modal title={scene?'Export scene':environment?'Export environment':object?'Export object':'Export character'} open={open}>
  {environment?<div className="exportIntro"><Mountain/><span><strong>{p.name}</strong><small>{t(p.environment.kind==='room'?'Room':'Terrain')} · {p.environment.width} × {p.environment.depth} m</small></span></div>:
   scene?<div className="exportIntro"><Layers3/><span><strong>{p.name}</strong><small>{t('{count} visible items',{count})}</small></span></div>:
   <div className="exportIntro"><Box/><span><strong>{p.name}</strong><small>{[object?t('Object mode'):base?'Brandon v48':t('Custom assembly'),hairName,beardName,base&&readable(moves.find(m=>m.id===p.move)?.name||'')].filter(Boolean).join(' · ')}<br/>{parts.length} {t(parts.length===1?'visible imported part':'visible imported parts')}</small></span></div>}
  <label className="field">{t('Export format')}
   <select value={format} onChange={e=>setFormat(e.target.value)} disabled={busy}>
    <option value="blend">{t('Blender scene (.blend)')}</option>
    <option value="portable">{preferences.language==='es'?'Proyecto portátil':'Portable project'} (.forma3d)</option>
    {scene&&<option value="scene">{preferences.language==='es'?'Paquete de escena Unreal':'Unreal scene package'} (.zip)</option>}
    <option value="game">{preferences.language==='es'?'Recurso de juego':'Game asset'} (.glb + .forma.json)</option>
    <option value="png">{t('Rendered image (.png)')}</option>
    <option value="zip">{t('Workflow package (.zip)')}</option>
   </select>
  </label>
  {format==='game'&&<GameAssetExport project={p} {...{open,notify,busy,setBusy,savedRevision,flush}}/>}
  {format==='portable'&&<PortableExport project={p} {...{busy,setBusy}}/>}
  {format==='scene'&&scene&&<ScenePackage project={p} {...{busy,setBusy,notify,flush,savedRevision}}/>}
  {(format==='png'||format==='blend')&&<>
   {empty&&<p className="warning">{t(scene?'Show at least one scene item to export.':!object&&assets.hair?'Choose a library hairstyle or add a GLB or OBJ mesh to enable Blender export.':'Add a GLB or OBJ mesh to enable Blender export.')}</p>}
   {connected===false&&<p className="warning">{t('Blender is unavailable. Check the local installation.')}</p>}
   {!supported(p)&&<p className="warning">{t('Restore the saved head revision before exporting this character.')}</p>}
  </>}
  {format==='png'&&!empty&&<div className="exportBlock">
   <RenderOptions request={renderRequest} lighting={lightingFor(p)} disabled={!connected||!supported(p)} close={()=>open(null)}/>
  </div>}
  {format==='blend'&&<div className="exportBlock"><h2>{t('Blender scene')}</h2>
  {p.necklace?.enabled&&base&&<p>{t(p.necklace.pendant?'Curb chain and pendant':'Curb chain')} · {t('Check clearance during movement in Blender.')}</p>}
  {piercingSummary(p)&&<p>{piercingSummary(p)} · {t('Attached to the character')}</p>}
  {wristSummary(p)&&<p>{wristSummary(p)} · {t('Fitted to the wrists')}</p>}
  {ringSummary(p)&&<p>{ringSummary(p)} · {t('Fitted to the fingers')}</p>}
  {parts.filter(f=>f.hiddenLayers?.length).map(f=><small key={f.key}>{f.name} · {t('{layer} hidden',{layer:f.hiddenLayers[0]})}</small>)}
  {sculpt?.skinTone&&<div className="exportTone"><i style={{backgroundColor:sculpt.skinTone}}/>{t('Skin tone')} · {skinName(sculpt.skinTone)} {sculpt.skinTone.toUpperCase()}</div>}
  {hairColor&&<div className="exportTone"><i style={{backgroundColor:hairColor}}/>{t('Hair color')} · {colorName(hairColor)} {hairColor.toUpperCase()}</div>}
  {beardColor&&<div className="exportTone"><i style={{backgroundColor:beardColor}}/>{t('Facial hair')} · {colorName(beardColor)} {beardColor.toUpperCase()}</div>}
  {beard&&beard!=='shaved'&&!mustache&&<p>{t('Mustache off')}</p>}
  {hairline&&<p>{t('Hairline (mm)')} · {t('Height')} {hairline.height} · {t('Left')} {hairline.left} · {t('Right')} {hairline.right} · {t('Peak')} {hairline.peak}</p>}
  {environment?<p>{t('Save the environment as editable geometry in Blender.')}</p>:
   scene?<p>{t('Save the visible characters and objects together in an editable Blender scene. Studio characters can require substantial disk space.')}</p>:
   <p>{t(base?'Save a new .blend with the selected hair, beard, shirt and action. Each full copy uses about 770 MB.':'Save a new .blend with your visible parts, transforms, lights and camera.')} {t(object?'Objects keep their material edits, pivots and rotation loops.':'Imported pieces remain separate and need rigging in Blender.')}</p>}
  {cut&&<p>{t('Includes editable hair curves. Check the hairline and shoulder clearance in Blender.')}</p>}
  <button className="primary full" onClick={build} disabled={!supported(p)||pending||!connected||empty}>{pending?<><LoaderCircle className="spin"/>{t(job.status==='queued'?'Queued…':'Building scene…')}</>:<><Box/>{t('Save Blender copy')}</>}</button>
  {pending&&<small>{t('You can close this panel while Blender works.')}</small>}
  {job?.status==='done'&&<div className="result"><strong><Check/>{t('Saved Blender copy')}</strong><code>{job.path}</code><button className="textButton" onClick={async()=>{try{await navigator.clipboard.writeText(job.path);notify(t('Path copied.'))}catch{notify(t('Select the path to copy it.'))}}}><Copy/>{t('Copy path')}</button></div>}
  {job?.status==='error'&&<p className="warning long">{t(job.error)}</p>}</div>}
  {format==='zip'&&<div className="exportBlock"><h2>{t('Workflow package')}</h2><p>{environment?t('Includes the environment settings and a self-contained GLB.'):scene?t('Includes the scene layout and imported files for all items, including hidden ones.'):object?t('Includes project settings, original meshes, hidden objects and reference photos.'):t('Download the brief, settings, review notes, step prompts and all uploaded files, including hidden parts.')}{!environment&&!object&&(scene||assets.template||assets.hair)&&' '+t('Local templates and libraries stay in Forma3D.')}</p>
  <button className="primary full" disabled={busy} onClick={async()=>{setBusy(true);try{await saveArchive(p,hairInfo,preferences)}catch(e){notify(e.message)}finally{setBusy(false)}}}><FileArchive/>{t(busy?'Packing…':'Download ZIP')}</button></div>}
 </Modal>
}
