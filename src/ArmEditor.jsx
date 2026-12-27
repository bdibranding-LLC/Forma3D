import {say} from './locale.js'
import {PresetBar,attempt} from './Presets.jsx'
import {poseData} from './assetPack.js'
import {translator} from './locale.js'
import React,{useEffect,useRef,useState} from 'react'
import {Download,LoaderCircle,Play} from 'lucide-react'
import {api,asset} from './storage.js'
import {activeScope} from './workspaceSession.js'
import {usePreferences} from './preferences.jsx'
import {armSettings} from './slatePoses.js'
import {armTarget,localWalker,nativeWalker,updateArms} from './armProjects.js'
import {previewArms,scanPlayer} from './scanPreview.js'
import ArmControls from './SlateArms.jsx'
import './scanMotion.css'

export default function ArmEditor(props){
 const file=armTarget(props.p)
 if(!file)return null
 return <Performance key={(props.itemId??props.p.id)+file.key} {...props} file={file}/>
}

function Performance({p,file,itemId,clock,getModels,modelRef,loading,mode,modeTo,update,addPerformance,recorded}){
 const {language}=usePreferences(),s=translator(language)
 const current=armSettings(file.armMotion)
 const walk=localWalker(file),native=nativeWalker(file)
 const [value,change]=useState(()=>current??{body:native?'native':walk&&file.walkCycle?'walk':'idle'})
 const [busy,setBusy]=useState(false),[error,warn]=useState('')
 const pending=useRef(null)
 const dirty=JSON.stringify(current)!==JSON.stringify(armSettings(value))
 const needModel=file.studio&&!itemId&&mode!=='3D model'
 const playhead=current&&(clock??(mode==='Motion'?{
  time:()=>scanPlayer(file.key)?.time()??0,seek:t=>scanPlayer(file.key)?.seek(t)
 }:null))
 useEffect(()=>()=>pending.current?.abort(),[])
 useEffect(()=>{
  if(dirty)return previewArms(file,itemId,value,recorded)
 },[dirty,file,itemId,value,recorded])
 async function apply(){
  if(pending.current)return
  const controller=pending.current=new AbortController(),scope=activeScope
  const signal=controller.signal
  function check(){
   signal.throwIfAborted()
   if(scope!==activeScope)throw Error(s('Reopen this workspace.'))
  }
  setBusy(true);warn('')
  try{
   const {armAsset}=await import('./armAssets.js')
   check()
   let bytes
   if(!file.studio){
    const response=await fetch(asset(file),{signal,redirect:'error'})
    if(!response.ok)throw Error(s('Could not load the body.'))
    bytes=await response.arrayBuffer()
   }
   check()
   const data=await armAsset({bytes,project:p,file,value,signal,models:getModels??(()=>modelRef.current?.())})
   check()
   const {key}=await api('assets/glb','POST',new Blob([data],{type:'model/gltf-binary'}))
   check()
   const next={key,size:data.byteLength}
   if(!itemId&&!current)addPerformance(file,next,value)
   else{
    update(old=>updateArms(old,itemId,file.key,next,value))
    if(!itemId)modeTo('Motion')
   }
  }catch(e){
   if(!signal.aborted)warn(say(e.message))
  }finally{
   if(!signal.aborted){pending.current=null;setBusy(false)}
  }
 }
 const actions={
  idle:s('At ease'),still:s('Still body'),
  ...(native?{native:s('Brandon walk')}:{}),
  ...(walk?{walk:s('Walk in place')}:{})
 }
 const header=<>
  {recorded?<small>{s('The recording drives the body. Hand keys follow the playhead.')}</small>:
   <label>{s('Body motion')}
    <select value={value.body} onChange={e=>change({...value,body:e.target.value})}>
     {Object.entries(actions).map(([id,label])=><option key={id} value={id}>{label}</option>)}
    </select>
   </label>}
  <PresetBar kind="pose" label={s('Pose presets')} current={attempt(()=>poseData(value.hands))}
   apply={hands=>{change({...value,hands});warn('')}}/>
  {!current&&<small>{file.studio?
   s('Includes the visible Studio outfit.'):
   native?s('Fits two cycles of the saved walk to the 8 s performance.'):
   walk?s('Includes this body and its built-in outfit.'):
   s('Use a rigged humanoid or an upright A or T pose with separate fingers. For a closer fit, use Auto-rig body first.')}</small>}
 </>
 return <div className="scanEditor armPanel">
  {current&&<div className="row"><strong>{s('Performance##acting')}</strong><small>{s('8 s loop')}</small></div>}
  <fieldset className="scanInputs" disabled={busy}>
   <ArmControls {...{value,header,s}} clock={playhead} change={v=>{change(v);warn('')}}>
    {!current&&<div className="armBuild">
     <small>{itemId?s('Changes only this scene copy.'):
      s('Creates a separate 8 s performance and keeps the original.')}</small>
     {needModel?<button type="button" className="outline full" onClick={()=>modeTo('3D model')}>
      {s('Show character in 3D')}</button>:
      <button type="button" className="primary full" disabled={loading||busy} onClick={apply}>
       {busy?<LoaderCircle className="spin"/>:<Play/>}
       {busy?s('Building…'):itemId?s('Animate character'):s('Create performance')}
      </button>}
    </div>}
   </ArmControls>
  </fieldset>
  {current&&dirty&&<>
   <button className="textButton" disabled={busy} onClick={()=>{change(current);warn('')}}>{s('Discard changes')}</button>
   <button className="primary full" disabled={loading||busy} onClick={apply}>
    {busy?<LoaderCircle className="spin"/>:<Play/>}
    {busy?s('Building…'):s('Apply performance')}
   </button>
  </>}
  {current&&!itemId&&mode!=='Motion'&&<button className="outline full" onClick={()=>{
   update({stage:5,active:file.key});modeTo('Motion')
  }}><Play/>{s('Preview motion')}</button>}
  {current&&<a className="textButton" href={asset(file)} download={file.name}>
   <Download/>{s('Download animated GLB')}</a>}
  {error&&<small className="warning" role="alert">{error}</small>}
 </div>
}
