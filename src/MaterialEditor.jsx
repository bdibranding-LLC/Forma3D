import {say} from './locale.js'
import {translator} from './locale.js'
import React,{useLayoutEffect,useRef,useState} from 'react'
import {Palette,Scan,ImagePlus} from 'lucide-react'
import {editMaterial,editObject,addTexturedCopy} from './objectModel.js'
import {materialLimit,replaceMaterialTexture} from './objectMaterials.js'
import {usePreferences} from './preferences.jsx'
import {api,asset} from './storage.js'
import {activeScope} from './workspaceSession.js'
import PaintTool from './PaintTool.jsx'

function TexturePicker({file,slot,update,select,s}){
 const input=useRef()
 const [busy,setBusy]=useState(false)
 const [error,warn]=useState('')
 async function replace(image){
  if(!image||busy)return
  warn('')
  setBusy(true)
  const scope=activeScope
  try{
   if(!['image/png','image/jpeg'].includes(image.type)||image.size>20*1024*1024)
    throw Error(s('Choose a PNG or JPEG up to 20 MB.'))
   const bitmap=await createImageBitmap(image)
   const large=Math.max(bitmap.width,bitmap.height)>8192
   bitmap.close()
   if(large)throw Error(s('Use an image up to 8192 × 8192.'))
   if(!input.current||scope!==activeScope)return
   const response=await fetch(asset(file),{mode:'same-origin',redirect:'error'})
   if(!response.ok)throw Error(s('Could not read this model.'))
   const bytes=replaceMaterialTexture(await response.arrayBuffer(),slot.index,new Uint8Array(await image.arrayBuffer()),image.type)
   if(!input.current||scope!==activeScope)return
   const {key}=await api('assets/glb','POST',new Blob([bytes],{type:'model/gltf-binary'}))
   if(!input.current||scope!==activeScope)return
   update(old=>addTexturedCopy(old,file.key,{key,size:bytes.length}))
   select({key,index:slot.index})
  }catch(e){warn(say(e.message))}
  finally{setBusy(false)}
 }
 if(!slot.uv)return <small>{s('A base color texture requires UVs on every surface.')}</small>
 return <div className="materialTexture">
  <button className="outline full" disabled={busy} onClick={()=>input.current.click()}><ImagePlus/>
   {busy?s('Making a copy…'):slot.texture?s('Replace texture'):s('Add texture')}
  </button>
  <input hidden type="file" ref={input} accept="image/png,image/jpeg" onChange={e=>{
   replace(e.target.files[0]);e.target.value=''
  }}/>
  <small>{s('PNG or JPEG · Saves a new GLB. Select the previous model to restore its texture.')}</small>
  {error&&<small role="alert">{error}</small>}
 </div>
}

export default function MaterialEditor({file,update,t,slots,selection,select}){
 const {language}=usePreferences()
 const s=translator(language)
 const edits=file.objectEdits??{}
 const slot=slots.find(item=>item.index===selection?.index)
 const local=slot?edits.materials?.[slot.index]:null
 const value=slot?local??{}:edits
 const limit=slot&&!local&&Object.keys(edits.materials??{}).length>=materialLimit
 const panel=useRef()
 useLayoutEffect(()=>{
  if(selection?.picked&&slot)panel.current?.scrollIntoView({block:'nearest'})
 },[selection,slot])
 function change(patch){
  if(limit)return
  update(old=>slot?editMaterial(old,file.key,slot.index,patch):editObject(old,file.key,patch))
 }
 function choose(index){select(index?{key:file.key,index}:null)}
 function color(key,label,base){
  const current=value[key]??base
  return <label className="row">{label}
   <span className="objectTint">{slot||value[key]?current.toUpperCase():t('Original')}
    <input type="color" value={current} aria-label={label} onChange={e=>change({[key]:e.target.value})}/>
   </span>
  </label>
 }
 function slider(key,label,base,max=1){
  const n=value[key]??base
  const text=max===1?Math.round(n*100)+'%':Number(n.toFixed(2))+'×'
  const reset=t('Reset {setting}',{setting:label})
  return <div key={key}>
   <div className="row"><label htmlFor={'object-'+key}>{label}</label>
    {value[key]==null?<span className="muted">{slot?text:t('Original')}</span>:
     <button className="textButton" title={reset} aria-label={reset} onClick={()=>change({[key]:undefined})}>{text}</button>}
   </div>
   <input type="range" id={'object-'+key} min="0" max={max} step=".01" value={n}
    aria-valuetext={!slot&&value[key]==null?t('Original'):text} onChange={e=>change({[key]:e.target.valueAsNumber})}/>
  </div>
 }
 const reset={color:undefined,roughness:undefined,metalness:undefined}
 const modified=slot?!!local:Object.keys(reset).some(k=>edits[k]!=null)
 return <section ref={panel} className="objectGroup materialEditor">
  <div className="row"><strong><Palette/>{t('Material')}</strong>
   <button className="textButton" disabled={!modified} onClick={()=>change(slot?null:reset)}>{t('Reset material')}</button>
  </div>
  <PaintTool {...{file,update}} index={slot?.index}/>
  {slots.length>0&&<>
   <div className="materialSlot">
    <select aria-label={s('Material slot')} value={slot?.index??''} onChange={e=>choose(e.target.value)}>
     <option value="">{s('All materials')}</option>
     {slots.map(item=><option key={item.index} value={item.index}>
      {Number(item.index)+1} · {item.name||t('Material')}{edits.materials?.[item.index]?' *':''}
     </option>)}
    </select>
    {slot&&<button className="icon" aria-label={s('Highlight')} title={s('Highlight')} onClick={()=>choose(slot.index)}><Scan/></button>}
   </div>
   {!slot&&<small>{s('Click a surface to edit its material. Individual settings override shared values.')}</small>}
  </>}
  {limit?<small>{s('Reset another slot to edit more materials.')}</small>:<>
   {slot&&<div className="materialPresets" role="group" aria-label={s('Finish presets')}>
    <button className="outline" onClick={()=>change({roughness:.9,metalness:0,intensity:0})}>{s('Matte')}</button>
    <button className="outline" onClick={()=>change({roughness:.26,metalness:1,intensity:0})}>{s('Metal')}</button>
    <button className="outline" onClick={()=>change({roughness:.28,metalness:0,emissive:value.color??slot.color,intensity:3})}>{s('Neon')}</button>
   </div>}
   {color('color',slot?s('Base color'):t('Texture tint'),slot?.color??'#ffffff')}
   {slider('roughness',t('Roughness'),edits.roughness??slot?.roughness??.5)}
   {slider('metalness',t('Metalness'),edits.metalness??slot?.metalness??0)}
   {slot&&<>
    {color('emissive',s('Emissive color'),slot.emissive)}
    {slider('intensity',s('Glow strength'),slot.intensity,8)}
    <TexturePicker key={slot.index} {...{file,slot,update,select,s}}/>
   </>}
  </>}
 </section>
}
