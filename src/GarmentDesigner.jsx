import React,{useEffect,useState} from 'react'
import GarmentControls from './GarmentControls.jsx'
import {garmentGLB} from './garmentDesign.js'
import {download} from './storage.js'
import {usePreferences} from './preferences.jsx'

const areas={Upper:['upper','superior'],Middle:['middle','media'],Lower:['lower','inferior']}

export default function GarmentDesigner({file,on,update,modeTo,p}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const [message,status]=useState(''),[busy,wait]=useState(false)
 useEffect(()=>status(''),[file,p.move,p.files,p.pose])
 function change(design){
  update(old=>({files:old.files.map(f=>f.key===file.key?{...f,design}:f)}))
  modeTo('3D model')
 }
 async function inspect(save){
  const canvas=document.querySelector('.wardrobe canvas[aria-label^="3D model."]')
  const group=canvas?.garmentForExport?.(file.key)
  if(!group)return status(s('Wait for the 3D model to load.','Espera a que cargue el modelo 3D.'))
  wait(true)
  try{
   if(save){
    const bytes=await garmentGLB(group)
    download(new Blob([bytes],{type:'model/gltf-binary'}),file.name.replace(/\.[^.]+$/,'')+' fitted.glb')
    return
   }
   const result=canvas.checkGarmentClipping(file.key)
   if(!result?.targets||!result.sampled)return status(s('Show a body or another garment for comparison.',
    'Muestra un cuerpo u otra prenda para comparar.'))
   const {intersections,sampled}=result
   status(intersections?
    s('Possible clipping in '+intersections+' of '+sampled+' samples','Posible cruce en '+intersections+' de '+sampled+' muestras')+
      ' · '+result.areas.map(k=>s(...areas[k])).join(', '):
    s('No clipping detected in '+sampled+' samples.','Sin cruces en '+sampled+' muestras.'))
  }catch(error){status(error.message)}
  finally{wait(false)}
 }
 return <GarmentControls value={file.design} onChange={change} s={s}>
  <small>{s('Check the current pose against visible layers. Open meshes and small overlaps can be missed.',
   'Comprueba la pose actual con las capas visibles. Pueden omitirse mallas abiertas y cruces pequeños.')}</small>
  <button className="outline full" disabled={busy||!on} onClick={()=>inspect(false)}>{s('Check pose clipping','Comprobar cruces en la pose')}</button>
  {message&&<small role="status">{message}</small>}
  <small>{s('Download visible layers in this pose. Blender copies use the original garment cut.',
   'Descarga las capas visibles en esta pose. Las copias de Blender usan el corte original.')}</small>
  <button className="outline full" disabled={busy||!on} onClick={()=>inspect(true)}>{s('Download garment GLB','Descargar prenda GLB')}</button>
 </GarmentControls>
}
