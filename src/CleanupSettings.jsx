import React from 'react'
import {modelKinds,textureLimits,turns} from './cleanupProfiles.js'
import {profileNames} from './gameProfiles.js'

export default function CleanupSettings({p,set,s}){
 const id=p.gameProfile,profile=p.cleanupProfiles[id]
 function update(key,value){
  set('cleanupProfiles',{...p.cleanupProfiles,[id]:{...profile,[key]:value}})
 }
 function toggle(key,label,help){
  return <label className="prefLine">
   <span><b>{label}</b>{help&&<small>{help}</small>}</span>
   <input type="checkbox" role="switch" aria-label={label} checked={profile[key]??profile.enabled} onChange={e=>update(key,e.target.checked)}/>
  </label>
 }
 const names={prop:s('Objects','Objetos'),character:s('Characters','Personajes'),head:s('Heads','Cabezas')}
 return <>
  <h3>{s('Model cleanup','Limpieza de modelos')} · {profileNames[id]}</h3>
  {toggle('imports',s('Clean imported GLBs','Limpiar GLB importados'),
   s('Blender prepares a local copy for review. You can keep the original. Clothing and accessories keep their placement.',
     'Blender prepara una copia local para revisar. Puedes conservar el original. La ropa y los accesorios mantienen su posición.'))}
  {toggle('enabled',s('Clean generated models on import','Limpiar modelos generados al importar'),
   s('Use local Blender for Meshy and Tripo3D. Review changes before adding a copy. The original stays available.',
   'Usa Blender local con Meshy y Tripo3D. Revisa los cambios antes de añadir una copia. Se conserva el original.'))}
  <details className="cleanupOptions">
   <summary>{s('Size, geometry and textures','Tamaño, geometría y texturas')}</summary>
   <small>{s('Use 0 to keep the source height or triangle count. Set height in metres, from 0.001 to 1,000. Rigs, animation and shape keys stay untouched.',
    'Usa 0 para conservar la altura o los triángulos. Indica la altura en metros, de 0,001 a 1000. Se conservan los esqueletos, las animaciones y las formas faciales.')}</small>
   {modelKinds.map(kind=>{
    const target=profile[kind],edit=(key,value)=>update(kind,{...target,[key]:value})
    return <fieldset key={kind}><legend>{names[kind]}</legend>
     <div className="gameOptions">
      {['height','triangles'].map(key=><label key={key}>
       {key==='height'?s('Height (m)','Altura (m)'):s('Target triangles','Triángulos objetivo')}
       <input type="number" value={target[key]??''} min="0" max={key==='height'?1000:10000000} step={key==='height'?'any':1}
        onChange={e=>edit(key,e.target.value===''?null:e.target.valueAsNumber)}/>
      </label>)}
      <label className="cleanupFloor"><input type="checkbox" checked={target.ground} onChange={e=>edit('ground',e.target.checked)}/>{s('Pivot at base','Pivote en la base')}</label>
     </div>
    </fieldset>
   })}
   <label className="prefLine"><span><b>{s('Source rotation','Rotación de origen')}</b>
    <small>{s('Correct the source to face +Z. The export front is applied separately.','Corrige el frente a +Z. El eje de exportación se aplica por separado.')}</small></span>
    <select value={profile.yaw} onChange={e=>update('yaw',Number(e.target.value))}>
     {turns.map(value=><option key={value} value={value}>{value}°</option>)}
    </select></label>
   {toggle('loose',s('Remove loose edges and vertices','Eliminar aristas y vértices sueltos'))}
   {toggle('normals',s('Recalculate normals','Recalcular normales'),
    s('Replaces custom shading normals. Compare the surface with the original.','Sustituye las normales de sombreado. Compara la superficie con el original.'))}
   {toggle('weld',s('Merge duplicate vertices','Unir vértices duplicados'))}
   {toggle('islands',s('Remove tiny floating pieces','Eliminar piezas flotantes diminutas'),
     s('Review small details such as buttons and jewelry.','Revisa los detalles como botones y joyas.'))}
   {toggle('materials',s('Name materials','Nombrar materiales'))}
   <label className="prefLine"><b>{s('Maximum texture side','Tamaño máximo de textura')}</b>
    <select value={profile.texture} onChange={e=>update('texture',Number(e.target.value))}>
     {textureLimits.map(value=><option key={value} value={value}>{value?value+' px':s('Keep original','Conservar original')}</option>)}
    </select></label>
  </details>
  <details className="cleanupOptions">
   <summary>{s('Extra files for static objects','Archivos extra para objetos estáticos')}</summary>
   <small>{s('Game export uses Blender to build separate GLBs from the final object. Turn off rotation loops for moving parts.',
    'Al exportar, Blender crea archivos GLB separados a partir del objeto final. Desactiva los bucles de giro para piezas móviles.')}</small>
   {toggle('lods',s('Two levels of detail','Dos niveles de detalle'))}
   {toggle('collision',s('Box collision mesh','Malla de colisión de caja'))}
  </details>
 </>
}
