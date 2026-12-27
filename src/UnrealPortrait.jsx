import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {Download,LoaderCircle} from 'lucide-react'
import {activeScope} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import {download} from './storage.js'
import {usePreferences} from './preferences.jsx'
import {exportStem} from './exportName.js'

export default function UnrealPortrait({project,body,busy,setBusy,connected,flush,savedRevision}){
 const preferences=usePreferences(),s=translator(preferences.language)
 const [error,warn]=useState('')
 const controller=useRef()
 useEffect(()=>()=>controller.current?.abort(),[])
 const hair=body.bodySettings.hair!=='bald'
 async function save(){
  if(busy)return
  const scope=activeScope,request=new AbortController()
  controller.current=request
  setBusy(true);warn('')
  try{
   await flush()
   const revision=savedRevision(project)
   if(!revision||scope!==activeScope)throw Error(s('Save the character and reopen Export.'))
   const query=new URLSearchParams({project:project.id,key:body.key,revision})
   const result=await fetch('/api/unreal-portrait?'+query,{method:'POST',mode:'same-origin',redirect:'error',
    headers:{...editorHeaders(),'X-Forma-Scope':scope},signal:request.signal})
   if(!result.ok)throw Error((await result.json()).error)
   if(result.headers.get('Content-Type')!=='application/zip')throw Error(s('Restart Forma3D to use Unreal character export.'))
   const zip=await result.blob()
   request.signal.throwIfAborted()
   if(scope!==activeScope||revision!==savedRevision(project))throw Error(s('Character changed. Reopen Export.'))
   download(zip,exportStem(project.name,preferences)+'-Unreal.zip')
  }catch(e){if(!request.signal.aborted)warn(say(e.message))}finally{setBusy(false)}
 }
 return <div className="exportBlock">
  <h2>{s('Unreal character')}</h2>
  <strong>{body.name}</strong>
  <p>{s('52-bone FBX with fingers in A-pose, facial morph targets, face textures and import instructions.')}</p>
  <small>{s('Unreal Engine 5.7 · Extract the ZIP and run ImportForma.py in Tools → Execute Python Script to import the body and build its materials. See Import.txt for plugin setup and optional groom binding.')}</small>
  <small>{hair?s('Includes an Alembic groom and scalp for hair binding.'):s('Bald head. No groom included.')}</small>
  <small>{s('Uses only the saved Portrait body at its original size. Separate parts, project edits and animations stay here.')}</small>
  {connected===false&&<p role="alert" className="warning">{s('Select Blender 5.2 in Settings.')}</p>}
  <button className="primary full" onClick={save} disabled={busy||!connected}>
   {busy?<LoaderCircle className="spin"/>:<Download/>}
   {busy?s('Building in Blender…'):s('Download Unreal ZIP')}
  </button>
  {error&&<p role="alert" className="warning long">{error}</p>}
 </div>
}
