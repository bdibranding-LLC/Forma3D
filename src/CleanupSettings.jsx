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
 const names={prop:s('Objects'),character:s('Characters'),head:s('Heads')}
 return <>
  <h3>{s('Model cleanup')} · {profileNames[id]}</h3>
  {toggle('imports',s('Clean imported GLBs'),
   s('Blender prepares a local copy for review. You can keep the original. Clothing and accessories keep their placement.'))}
  {toggle('enabled',s('Clean generated models on import'),
   s('Use local Blender for Meshy and Tripo3D. Review changes before adding a copy. The original stays available.'))}
  <details className="cleanupOptions">
   <summary>{s('Size, geometry and textures')}</summary>
   <small>{s('Use 0 to keep the source height or triangle count. Set height in metres, from 0.001 to 1,000. Rigs, animation and shape keys stay untouched.')}</small>
   {modelKinds.map(kind=>{
    const target=profile[kind],edit=(key,value)=>update(kind,{...target,[key]:value})
    return <fieldset key={kind}><legend>{names[kind]}</legend>
     <div className="gameOptions">
      {['height','triangles'].map(key=><label key={key}>
       {key==='height'?s('Height (m)'):s('Target triangles')}
       <input type="number" value={target[key]??''} min="0" max={key==='height'?1000:10000000} step={key==='height'?'any':1}
        onChange={e=>edit(key,e.target.value===''?null:e.target.valueAsNumber)}/>
      </label>)}
      <label className="cleanupFloor"><input type="checkbox" checked={target.ground} onChange={e=>edit('ground',e.target.checked)}/>{s('Pivot at base')}</label>
     </div>
    </fieldset>
   })}
   <label className="prefLine"><span><b>{s('Source rotation')}</b>
    <small>{s('Correct the source to face +Z. The export front is applied separately.')}</small></span>
    <select value={profile.yaw} onChange={e=>update('yaw',Number(e.target.value))}>
     {turns.map(value=><option key={value} value={value}>{value}°</option>)}
    </select></label>
   {toggle('loose',s('Remove loose edges and vertices'))}
   {toggle('normals',s('Recalculate normals'),
    s('Replaces custom shading normals. Compare the surface with the original.'))}
   {toggle('weld',s('Merge duplicate vertices'))}
   {toggle('islands',s('Remove tiny floating pieces'),
     s('Review small details such as buttons and jewelry.'))}
   {toggle('materials',s('Name materials'))}
   <label className="prefLine"><b>{s('Maximum texture side')}</b>
    <select value={profile.texture} onChange={e=>update('texture',Number(e.target.value))}>
     {textureLimits.map(value=><option key={value} value={value}>{value?value+' px':s('Keep original')}</option>)}
    </select></label>
  </details>
  <details className="cleanupOptions">
   <summary>{s('Extra files for static objects')}</summary>
   <small>{s('Game export uses Blender to build separate GLBs from the final object. Turn off rotation loops for moving parts.')}</small>
   {toggle('lods',s('Two levels of detail'))}
   {toggle('collision',s('Box collision mesh'))}
  </details>
 </>
}
