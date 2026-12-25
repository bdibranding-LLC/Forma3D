import React from 'react'
import {usePreferences} from './preferences.jsx'
import {profileNames} from './gameProfiles.js'
import {cleanupRecord} from './cleanupProfiles.js'

export default function CleanupReport({value,expanded=false}){
 const {language}=usePreferences(),s=(en,es)=>language==='es'?es:en
 const data=cleanupRecord(value)
 if(!data)return null
 const {before,after,applied,skipped}=data
 const steps={
  eyes:s('Forma3D eyes and individual lashes','ojos Forma3D y pestañas individuales'),
  height:s('height','altura'),ground:s('base pivot','pivote'),yaw:s('rotation','rotación')+' '+data.yaw+'°',
  weld:s('vertices merged','vértices unidos'),normals:s('normals','normales'),loose:s('loose geometry','geometría suelta'),
  islands:s('small pieces','piezas pequeñas'),triangles:s('triangle budget','presupuesto de triángulos'),
  materials:s('materials','materiales'),texture:s('textures','texturas'),protected:s('protected rig','esqueleto protegido')
 }
 const number=n=>n.toLocaleString(language,{maximumFractionDigits:4})
 const dimensions=item=>item.size.map(number).join(' × ')
 const texture=item=>item.texture?number(item.texture)+' px':'—'
 return <details className="cleanupReport" open={expanded}>
  <summary>{s('Cleanup report','Informe de limpieza')} · {profileNames[data.profile]}</summary>
  <dl>
   <dt>{s('Triangles','Triángulos')}</dt><dd>{number(before.triangles)} → {number(after.triangles)}</dd>
   <dt>{s('Size in metres (X × Y × Z)','Tamaño en metros (X × Y × Z)')}</dt><dd>{dimensions(before)} → {dimensions(after)}</dd>
   <dt>{s('Largest texture side','Lado mayor de textura')}</dt><dd>{before.texture||after.texture?
    texture(before)+' → '+texture(after):s('No textures','Sin texturas')}</dd>
  </dl>
  <small>{applied.length?s('Applied','Aplicado')+' · '+applied.map(name=>steps[name]).join(', '):s('No changes applied.','No se aplicaron cambios.')}</small>
  {!!skipped.length&&<small className="warning">{s('Skipped or incomplete','Omitido o incompleto')+' · '+skipped.map(name=>steps[name]).join(', ')}</small>}
 </details>
}
