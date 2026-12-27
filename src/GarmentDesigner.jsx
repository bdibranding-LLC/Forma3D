import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useEffect,useState} from 'react'
import GarmentControls from './GarmentControls.jsx'
import {garmentGLB} from './garmentDesign.js'
import {download} from './storage.js'
import {usePreferences} from './preferences.jsx'

const areas={Upper:['upper##garment area'],Middle:['middle##garment area'],Lower:['lower##garment area']}

export default function GarmentDesigner({file,on,update,modeTo,p}){
 const {language}=usePreferences(),s=translator(language)
 const [message,status]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>status(''),[file,p.move,p.files,p.pose])
 function change(design){
  update(old=>({files:old.files.map(f=>f.key===file.key?{...f,design}:f)}))
  modeTo('3D model')
 }
 async function inspect(save){
  const canvas=document.querySelector('.wardrobe canvas[aria-label^="3D model."]')
  const group=canvas?.garmentForExport?.(file.key)
  if(!group)return status(s('Wait for the 3D model to load.'))
  wait(true)
  try{
   if(save){
    const bytes=await garmentGLB(group)
    download(new Blob([bytes],{type:'model/gltf-binary'}),file.name.replace(/\.[^.]+$/,'')+' fitted.glb')
    return
   }
   const result=canvas.checkGarmentClipping(file.key)
   if(!result?.targets||!result.sampled)return status(s('Show a body or another garment for comparison.'))
   const {intersections,sampled}=result
   status(intersections?
    s('Possible clipping in {found} of {sampled} samples',{found:intersections,sampled})+
      ' · '+result.areas.map(k=>s(...areas[k])).join(', '):
    s('No clipping detected in {sampled} samples.',{sampled}))
  }catch(error){status(say(error.message))}
  finally{wait(false)}
 }
 return <GarmentControls value={file.design} onChange={change} s={s}>
  <small>{s('Check the current pose against visible layers. Open meshes and small overlaps can be missed.')}</small>
  <button className="outline full" disabled={busy||!on} onClick={()=>inspect(false)}>{s('Check pose clipping')}</button>
  {message&&<small role="status">{message}</small>}
  <small>{s('Download visible layers in this pose. Blender copies use the original garment cut.')}</small>
  <button className="outline full" disabled={busy||!on} onClick={()=>inspect(true)}>{s('Download garment GLB')}</button>
 </GarmentControls>
}
