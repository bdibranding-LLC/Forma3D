import React,{useEffect,useMemo,useState} from 'react'
import {included} from './model.js'
import {scanPropClips} from './propClips.js'

export function usePropClips(project){
 const files=useMemo(()=>{
  const sources=project?.mode==='scene'?project.instances.filter(i=>i.enabled).map(i=>i.project):[project]
  const models=sources.filter(p=>p?.mode==='object').flatMap(included).filter(f=>f.type==='glb')
  return [...new Map(models.map(f=>[f.key,f])).values()]
 },[project])
 const [saved,set]=useState(null),[keep,setKeep]=useState(true)
 useEffect(()=>{
  if(!files.length)return
  const controller=new AbortController(),{signal}=controller
  scanPropClips(files,signal).then(report=>{
   if(!signal.aborted)set({files,...report})
  }).catch(()=>{
   if(!signal.aborted)set({files,supported:[],skipped:[],failed:files.map(f=>f.name)})
  })
  return ()=>controller.abort()
 },[files])
 const result=saved?.files===files?saved:null
 return {pending:!!files.length&&!result,keep,setKeep,...result,
  includeClips:keep&&!!result?.supported.length,
  blocked:!!files.length&&(!result||(keep&&!!result.failed.length))}
}

export function PropClipChoice({clips,s,busy,changed}){
 const {pending,supported=[],skipped=[],failed=[],keep,setKeep}=clips
 if(pending)return <small role="status">{s('Checking imported clips…','Comprobando clips importados…')}</small>
 if(!supported.length&&!skipped.length&&!failed.length)return null
 return <div className="exportSpace">
  {(supported.length>0||failed.length>0)&&<label><input type="checkbox" checked={keep} disabled={busy}
   onChange={e=>{setKeep(e.target.checked);changed?.()}}/> {s('Keep imported animations','Conservar animaciones importadas')}</label>}
  {supported.length>0&&<small>{s('Position, rotation and scale','Posición, rotación y escala')} · {supported.join(' · ')}</small>}
  {skipped.length>0&&<span role="alert" className="warning long">
   {s('These clips will be skipped. Only complete rigid transform clips are supported.',
    'Se omitirán estos clips. Solo se admiten clips completos de transformación rígida.')} {skipped.join(' · ')}
  </span>}
  {failed.length>0&&<span role="alert" className="warning long">
   {s('Could not check animations. Reopen Export or turn off imported animations.',
    'No se pudieron comprobar las animaciones. Vuelve a abrir Exportar o desactiva las animaciones importadas.')} {failed.join(' · ')}
  </span>}
 </div>
}
