import {translator} from './locale.js'
import React,{useEffect,useState} from 'react'
import {Check,Copy,Download,Gamepad2,LoaderCircle,Settings2} from 'lucide-react'
import {api,asset,download} from './storage.js'
import {included} from './model.js'
import {gameAssets,profileNames} from './gameProfiles.js'
import {usePreferences} from './preferences.jsx'
import {PropClipChoice,usePropClips} from './PropClipChoice.jsx'

const AssetInspector=React.lazy(()=>import('./AssetInspector.jsx'))

export default function GameAssetExport({project,open,notify,busy,setBusy,savedRevision,flush}){
 const preferences=usePreferences()
 const s=translator(preferences.language)
 const [settings,setSettings]=useState(null),[error,warn]=useState(''),[result,done]=useState(null)
 const choices=gameAssets(project)
 const [target,choose]=useState(project.active)
 const [preview,inspect]=useState(null)
 const item=choices.find(option=>option.instance===target)??choices[0]
 const clips=usePropClips(item?.kind==='prop'?project:null)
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
 const [author,sign]=useState(()=>{try{return localStorage.getItem('forma3d-author')||''}catch{return ''}})
 // USDZ and VRM copies are made in the browser and saved like any download.
 async function other(format){
  if(busy||!item)return
  setBusy(true);warn('');done(null)
  try{
   await flush()
   const bytes=new Uint8Array(await create())
   const name=(item.name||project.name||'Model').replace(/[\\/:*?"<>|]+/g,' ').trim().slice(0,80)||'Model'
   if(format==='vrm'){
    const {glbToVRM}=await import('./vrm.js')
    try{localStorage.setItem('forma3d-author',author.trim())}catch{}
    download(new Blob([glbToVRM(bytes,{name,author})],{type:'model/gltf-binary'}),name+'.vrm')
   }else{
    const {glbToUSDZ}=await import('./usd.js')
    download(new Blob([await glbToUSDZ(bytes)],{type:'model/vnd.usdz+zip'}),name+'.usdz')
   }
   notify(s('File saved to your downloads.'))
  }catch(e){warn(s(e.message))}finally{setBusy(false)}
 }
 const incompatible=item?.kind==='prop'&&(extra?.lods||extra?.collision)&&
  (clips.includeClips||options?.includeSpin&&included(project).some(f=>f.objectEdits?.spin))
 async function create(signal){
  if(item.kind==='prop'){
   const {exportObjectGLB}=await import('./objectExport.js')
   return exportObjectGLB(project,{profile,...options,includeClips:clips.includeClips,signal})
  }
  if(item.kind==='environment'){
   const {environmentGLB}=await import('./environmentExport.js')
   return environmentGLB(project.environment)
  }
  const res=await fetch(asset(item.body),{mode:'same-origin',redirect:'error',signal})
  if(!res.ok)throw Error(s('The animation is missing.'))
  return res.arrayBuffer()
 }
 async function save(){
  if(busy||!item||!settings||clips.blocked||incompatible)return
  setBusy(true);warn('');done(null)
  try{
   await flush()
   const revision=savedRevision(project)
   if(!revision)throw Error(s('Wait for the project to finish saving, then try again.'))
   const bytes=item.body?null:await create()
   if(savedRevision(project)!==revision)throw Error(s('The project changed. Reopen Export.'))
   const params=new URLSearchParams({project:project.id,instance:item.instance??'',revision,settings:settings.revision??''})
   const payload=new Blob(bytes?[bytes]:[],{type:'model/gltf-binary'})
   done(await api('handoff?'+params,'POST',payload))
  }catch(e){warn(e.message)}finally{setBusy(false)}
 }
 if(preview)return <React.Suspense fallback={<LoaderCircle className="spin"/>}>
  <AssetInspector preview={preview} kind={item.kind} profile={extra} scale={options.scale} close={()=>inspect(null)}/>
 </React.Suspense>
 return <div className="exportBlock gameExport">
  <div className="row">
   <h2>{profile?profileNames[profile]:s('Game asset')}</h2>
   <button className="textButton" disabled={busy} onClick={()=>open('gameSettings')}><Settings2/>{s('Game settings')}</button>
  </div>
  {!item?<p className="warning">{s('Use a visible object, environment, rigged walk or video take. For an assembled character, export a Blender scene.')}</p>:<>
   {project.mode==='scene'&&<label className="field">{s('Animation')}
    <select value={item.instance} disabled={busy} onChange={e=>{choose(e.target.value);done(null);warn('')}}>
     {choices.map(option=><option key={option.instance} value={option.instance}>{option.name}</option>)}
    </select>
   </label>}
   {item.kind==='prop'&&options&&<>
    {(extra?.lods||extra?.collision)&&<small>{s('Static object files')} · {[extra.lods&&'LOD 1 + 2',extra.collision&&s('Box collision')].filter(Boolean).join(' · ')}</small>}
    <p>{s('Combine visible parts in one GLB with their materials, size and pivots.')}</p>
    <small>{options.scale}× · {options.front} {s('front')} · {options.includeSpin?options.fps+' FPS · '+s('rotation loops enabled'):s('rotation loops off')}</small>
    <PropClipChoice clips={clips} busy={busy} s={s} changed={()=>{done(null);warn('')}}/>
   </>}
   {item.kind==='environment'&&<p>{project.environment?.kind==='terrain'
    ?s('Export terrain in metres with separate groups for ground, trees, rocks and grass.')
    :s('Export the room in metres with named floor and wall groups. A hinged door keeps its pivot and opening angle.')}</p>}
   {item.body&&<p>{s('Save only this animated body, with its original skeleton, timing and facial shapes. Scene placement and separate attachments stay here.')}</p>}
   {profile&&<small className="stageHint">{item.body?
    s('AIO Studio accepts objects and environments in Props. Walks and video takes can’t be imported there yet.'):
    profile==='aio'?
    s('For the Stage, import the GLB in AIO Studio → Props. Keep the matching .forma.json beside it.'):
    s('Exporting an object or environment for the Stage? Choose AIO Studio / Stage in Game settings.')}</small>}
   {settings&&<div className="gameDestination"><small>{s('Studio handoff folder')}</small><code>{settings.paths.handoff}</code></div>}
   {incompatible&&<p role="alert" className="warning">{s('LODs and collision require a static prop. Turn off imported animations and rotation loops, or disable extra object files in Game settings.')}</p>}
   {!result&&<button className="outline full" onClick={()=>inspect({create})} disabled={!settings||busy||clips.blocked}>{s('Inspect model')}</button>}
   <button className="primary full" onClick={save} disabled={!settings||busy||clips.blocked||incompatible}>{busy?<LoaderCircle className="spin"/>:<Gamepad2/>}
    {busy?s('Exporting…'):s('Save game asset')}</button>
   <small>{s('Creates a local GLB and a matching .forma.json. No upload.')}</small>
   <div className="otherFormats">
    <h3>{s('Other formats')}</h3>
    <button className="outline full" onClick={()=>other('usdz')} disabled={busy||clips.blocked}><Download/>{s('Download USDZ')}</button>
    <small>{s(item.body?'USDZ holds the body standing still, without its skeleton or movement.':'USDZ opens in Apple, Pixar and Omniverse tools. Parts keep their materials and movement.')}</small>
    {item.body&&<>
     <label className="field">{s('Author (required in a VRM file)')}
      <input value={author} maxLength={80} disabled={busy} onChange={e=>sign(e.target.value)}/>
     </label>
     <button className="outline full" onClick={()=>other('vrm')} disabled={busy||!author.trim()}><Download/>{s('Download VRM')}</button>
     <small>{s('VRM 1.0 holds the body and its skeleton as an avatar. The walk or take is left out.')}</small>
    </>}
   </div>
  </>}
  {result&&<div className="result" role="status">
   <strong><Check/>{s('Game asset saved')}</strong>
   {result.inspection&&<button className="outline full" onClick={()=>inspect({result})}>{s('Inspect game files')}</button>}
   <code>{result.path}</code>
   {result.materials&&<small>
    {s('Baked materials')} {result.materials.baked} · {s('Local tiles')} {result.materials.scans}
    {' · '}{s('Flat colors')} {result.materials.factor} · {s('Unchanged')} {result.materials.skipped}
   </small>}
   {!!result.companions?.length&&<small>{result.companions.map(file=>file.file).join(' · ')}</small>}
   {result.lodsSkipped&&<small className="warning">{s('Could not create two smaller, aligned LODs. The main model was saved.')}</small>}
   <button className="textButton" onClick={async()=>{try{await navigator.clipboard.writeText(result.path);notify(s('Path copied.'))}catch{notify(s('Select the path to copy it.'))}}}><Copy/>{s('Copy path')}</button>
  </div>}
  {error&&<p className="warning long" role="alert">{error}</p>}
 </div>
}
