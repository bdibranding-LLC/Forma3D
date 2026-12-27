import {translator} from './locale.js'
import React from 'react'
import {usePreferences} from './preferences.jsx'
import {profileNames} from './gameProfiles.js'
import {cleanupRecord} from './cleanupProfiles.js'

export default function CleanupReport({value,expanded=false}){
 const {language}=usePreferences(),s=translator(language)
 const data=cleanupRecord(value)
 if(!data)return null
 const {before,after,applied,skipped}=data
 const steps={
  eyes:s('Forma3D eyes and individual lashes'),
  height:s('height'),ground:s('base pivot'),yaw:s('rotation')+' '+data.yaw+'°',
  weld:s('vertices merged'),normals:s('normals'),loose:s('loose geometry'),
  islands:s('small pieces'),triangles:s('triangle budget'),
  materials:s('materials'),texture:s('textures'),protected:s('protected rig')
 }
 const number=n=>n.toLocaleString(language,{maximumFractionDigits:4})
 const dimensions=item=>item.size.map(number).join(' × ')
 const texture=item=>item.texture?number(item.texture)+' px':'—'
 return <details className="cleanupReport" open={expanded}>
  <summary>{s('Cleanup report')} · {profileNames[data.profile]}</summary>
  <dl>
   <dt>{s('Triangles')}</dt><dd>{number(before.triangles)} → {number(after.triangles)}</dd>
   <dt>{s('Size in metres (X × Y × Z)')}</dt><dd>{dimensions(before)} → {dimensions(after)}</dd>
   <dt>{s('Largest texture side')}</dt><dd>{before.texture||after.texture?
    texture(before)+' → '+texture(after):s('No textures')}</dd>
  </dl>
  <small>{applied.length?s('Applied')+' · '+applied.map(name=>steps[name]).join(', '):s('No changes applied.')}</small>
  {!!skipped.length&&<small className="warning">{s('Skipped or incomplete')+' · '+skipped.map(name=>steps[name]).join(', ')}</small>}
 </details>
}
