import React,{useState} from 'react'
import {Box,Download,Folder,ImagePlus,Layers,Palette,Rotate3D,Scan,Square,Play,X} from 'lucide-react'
import {usePreferences} from './preferences.jsx'
import {translator} from './locale.js'
import {asset} from './storage.js'
import {included,isMesh,isPhoto} from './model.js'
import {editObject} from './objectModel.js'
import {FileList,ImportButton,Transform} from './Inspector.jsx'
import GenerateModel from './GenerateModel.jsx'
import Viewport from './Viewport.jsx'
import './object.css'

function ObjectRail({drawer,open,p,add,t,...props}){
 const groups=[
  [Layers,'Objects',p.files.filter(isMesh),'Import model','.glb,.obj'],
  [ImagePlus,'Reference photos',p.files.filter(isPhoto),'Add photos','.png,.jpg,.jpeg,.webp']
 ]
 return <aside className={'rail objectRail'+(drawer?' drawer':'')}>
  <div className="workflowTitle"><h2><Box/>{t('Object mode')}</h2>
   {drawer&&<button aria-label={t('Close workflow')} className="icon" onClick={()=>open(null)}><X/></button>}
  </div>
  {groups.map(([Icon,name,files,label,accept])=><section key={name}>
   <div className="row"><strong><Icon/>{t(name)}</strong><span className="muted">{files.length}</span></div>
   <FileList {...props} p={p} files={files}/>
   <ImportButton label={label} accept={accept} loading={props.loading} add={files=>{open(null);add(files)}}/>
  </section>)}
  <div className="railFooter"><button onClick={()=>open('files')}><Folder/>{t('Project files')}</button></div>
 </aside>
}

function VectorField({label,value,onChange,min,max}){
 return <div>
  <small>{label}</small>
  <div className="vector">{value.map((n,i)=><label key={i}>{'XYZ'[i]}
   <input type="number" step=".01" min={min} max={max} value={n} aria-label={label+' '+'XYZ'[i]}
    onChange={e=>onChange(value.map((v,k)=>i===k?Math.min(max,Math.max(min,Number(e.target.value))):v))}/>
  </label>)}</div>
 </div>
}

function Material({edits,change,t}){
 const {color,roughness,metalness}=edits
 return <section className="objectGroup">
  <div className="row"><strong><Palette/>{t('Material')}</strong>
   <button className="textButton" disabled={!color&&roughness==null&&metalness==null}
    onClick={()=>change({color:undefined,roughness:undefined,metalness:undefined})}>{t('Reset material')}</button>
  </div>
  <label className="row">{t('Texture tint')}
   <span className="objectTint">{color?.toUpperCase()||t('Original')}
    <input type="color" value={color||'#ffffff'} onChange={e=>change({color:e.target.value})}/>
   </span>
  </label>
  {['roughness','metalness'].map(key=>{
   const label=t(key==='roughness'?'Roughness':'Metalness')
   const value=edits[key]
   return <div key={key}>
    <div className="row"><label htmlFor={'object-'+key}>{label}</label>
     {value==null?<span className="muted">{t('Original')}</span>:<button className="textButton" title={t('Reset {setting}',{setting:label})} aria-label={t('Reset {setting}',{setting:label})}
      onClick={()=>change({[key]:undefined})}>{Math.round(value*100)+'%'}</button>}
    </div>
    <input type="range" id={'object-'+key} min="0" max="1" step=".01" value={value??(key==='roughness'?0.5:0)}
     aria-valuetext={value==null?t('Original'):Math.round(value*100)+'%'} onChange={e=>change({[key]:e.target.valueAsNumber})}/>
   </div>
  })}
 </section>
}

function ObjectEditor({p,file,update,t,playing,play,canPlay,reviewImport,loading}){
 const edits=file.objectEdits||{}
 function change(patch){update(old=>editObject(old,file.key,patch))}
 return <>
  <div className="row objectName"><h1 title={file.name}>{file.name}</h1>
   <a className="icon" href={asset(file)} download={file.name} title={t(file.cleanup?'Download cleaned copy':'Download original')} aria-label={t(file.cleanup?'Download cleaned copy':'Download original')}><Download/></a>
  </div>
  <small>{file.type.toUpperCase()} · {(file.size/1048576).toFixed(1)} MB{!file.enabled&&' · '+t('Hidden')}</small>
  <Transform p={p} update={update} file={file} title="Transform" reviewImport={reviewImport} loading={loading}/>
  <section className="objectGroup">
   <div className="row"><strong><Scan/>{t('Shape')}</strong>
    <button className="textButton" disabled={!edits.size} onClick={()=>change({size:undefined})}>{t('Reset shape')}</button>
   </div>
   <VectorField label={t('Stretch by axis')} value={edits.size||[1,1,1]} min={.01} max={100} onChange={size=>change({size})}/>
  </section>
  <Material edits={edits} change={change} t={t}/>
  <section className="objectGroup">
   <div className="row"><strong><Rotate3D/>{t('Pivot & motion')}</strong>
    <button className="textButton" disabled={!edits.pivot&&!edits.spin} onClick={()=>change({pivot:undefined,spin:undefined})}>{t('Reset')}</button>
   </div>
   <VectorField label={t('Local pivot (m)')} value={edits.pivot||[0,0,0]} min={-10000} max={10000} onChange={pivot=>change({pivot})}/>
   <label className="field">{t('Rotation loop')}
    <select value={edits.spin||''} onChange={e=>{change({spin:e.target.value||undefined});if(e.target.value&&file.enabled)play(true)}}>
     <option value="">{t('Off')}</option>
     {['x','y','z'].map(axis=><option key={axis} value={axis}>{t('{axis} axis',{axis:axis.toUpperCase()})}</option>)}
    </select>
   </label>
   {canPlay&&<>
    <button className="outline full" onClick={()=>play(!playing)}>{playing?<Square/>:<Play/>}{t(playing?'Stop preview':'Preview rotation')}</button>
    <small>{t('Each loop takes 6 seconds. Blender keeps the animation. PNGs use the starting pose.')}</small>
   </>}
  </section>
 </>
}

export default function ObjectWorkspace(props){
 const t=translator(usePreferences().language)
 const {p,open,drawer,mode,modeTo,update,loading,add}=props
 const [playing,play]=useState(false)
 const [dragging,drag]=useState(false)
 const visible=included(p),canPlay=visible.some(f=>f.objectEdits?.spin)
 const photo=mode==='Portrait'
 const current=p.files.find(f=>f.key===p.active)
 const file=photo?null:current&&isMesh(current)?current:visible[0]
 const selected=photo?(current&&isPhoto(current)?current:p.files.find(isPhoto)):file
 function switchView(next){
  const first=next==='Portrait'?p.files.find(isPhoto):visible[0]
  if(next!==mode)update({active:first?.key||null})
  modeTo(next)
 }
 return <main className={'objectWorkspace'+(dragging?' dropping':'')}
   onDragOver={e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();if(!document.querySelector('dialog[open]'))drag(true)}}}
   onDragLeave={e=>{if(!e.currentTarget.contains(e.relatedTarget))drag(false)}}
   onDrop={e=>{e.preventDefault();drag(false);if(!document.querySelector('dialog[open]'))add([...e.dataTransfer.files])}}>
  {drawer&&<button className="shade" aria-label={t('Dismiss')} onClick={()=>open(null)}/>}
  <ObjectRail {...props} t={t}/>
  <Viewport {...props} modeTo={switchView} spinPreview={playing&&canPlay}/>
  <aside className="inspector objectInspector">
   <div className="scroll" key={selected?.key}>
    {file?<ObjectEditor p={p} file={file} update={update} t={t} playing={playing} play={play} canPlay={canPlay} reviewImport={props.reviewImport} loading={loading}/>:
     <div className="objectStart">
      <h1>{t(selected?'Reference photo':'Create an object')}</h1>
      {selected&&<strong className="photoName">{selected.name}</strong>}
      <p>{t('Use one clear photo or up to four angles of the same object. Keep the full object in view.')}</p>
     </div>}
    {!file&&<div className="objectActions">
     <GenerateModel {...props} primary/>
      <small>{t('Meshy and Tripo3D require an API key and credits. Review your photos before sending.')}</small>
      <div className="objectOffline"><strong>{t('Already have a model?')}</strong>
       <ImportButton label="Import a 3D object" accept=".glb,.obj" add={add} loading={loading}/>
       <small>{t('Self-contained GLB or plain OBJ')} · {t('up to 200 MB')}</small>
      </div>
    </div>}
   </div>
   {file&&<div className="objectGenerate"><GenerateModel {...props}/></div>}
  </aside>
 </main>
}
