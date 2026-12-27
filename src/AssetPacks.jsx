import {say} from './locale.js'
import React,{useContext,useEffect,useRef,useState} from 'react'
import {Download,FolderOpen,LoaderCircle,PackagePlus} from 'lucide-react'
import {translator} from './locale.js'
import {usePreferences} from './preferences.jsx'
import {api,asset,download,upload} from './storage.js'
import {editorHeaders} from './editorSession.js'
import {activeScope} from './workspaceSession.js'
import {isGarment} from './wardrobe.js'
import {setPart} from './model.js'
import {decodeTile} from './localTiles.js'
import {Presets} from './Presets.jsx'
import {encodePack,decodePack,garmentData,packExtension,packFileName,packFileLimit} from './assetPack.js'

const character=p=>!p.mode||p.mode==='character'
async function bytesOf(response){
 if(!response.ok)throw Error('Missing file')
 return new Uint8Array(await response.arrayBuffer())
}
function Choices({groups,picked,toggle,disabled}){
 return <div className="packList">{groups.filter(g=>g.items.length).map(g=><fieldset key={g.title} disabled={disabled}>
  <legend>{g.title}</legend>
  {g.items.map(item=><label key={item.id} className={item.blocked?'muted':''}>
   <input type="checkbox" checked={picked.has(item.id)} disabled={!!item.blocked} onChange={()=>toggle(item.id)}/>
   <span>{item.name}{(item.blocked||item.note)&&<small>{item.blocked||item.note}</small>}</span>
  </label>)}
 </fieldset>)}</div>
}
function usePicked(){
 const [picked,setPicked]=useState(()=>new Set())
 const toggle=id=>setPicked(old=>{const next=new Set(old);next.has(id)?next.delete(id):next.add(id);return next})
 return [picked,toggle,setPicked]
}

export default function AssetPacks({p,update}){
 const t=translator(usePreferences().language),presets=useContext(Presets)
 const [tab,setTab]=useState('make'),[materials,setMaterials]=useState([]),[busy,setBusy]=useState(false)
 const [scope]=useState(()=>activeScope),alive=useRef(true)
 useEffect(()=>{
  api('material-library').then(list=>{if(alive.current&&Array.isArray(list))setMaterials(list)}).catch(()=>{})
  return ()=>{alive.current=false}
 },[])
 const check=()=>{if(!alive.current||scope!==activeScope)throw Error(t('The workspace changed. Reopen asset packs.'))}
 const titles={hair:t('Hair presets'),pose:t('Pose presets'),garment:t('Garments'),material:t('Materials')}
 const shared={t,presets,materials,setMaterials,busy,setBusy,check,scope,titles,p,update}
 return <div className="assetPacks">
  <p>{t('A pack is one file of hair presets, pose presets, garments and materials that you can keep or send to someone else.')}</p>
  <div className="packTabs" role="group" aria-label={t('Asset packs')}>
   <button type="button" aria-pressed={tab==='make'} disabled={busy} onClick={()=>setTab('make')}><Download/>{t('Make a pack')}</button>
   <button type="button" aria-pressed={tab==='open'} disabled={busy} onClick={()=>setTab('open')}><FolderOpen/>{t('Open a pack')}</button>
  </div>
  {tab==='make'?<Make {...shared}/>:<Open {...shared}/>}
 </div>
}

function Make({t,presets,materials,busy,setBusy,check,scope,titles,p}){
 const [name,rename]=useState(''),[picked,toggle]=usePicked(),[error,warn]=useState(''),[done,setDone]=useState('')
 const garments=character(p)?p.files.filter(isGarment):[]
 const groups=[
  ...['hair','pose'].map(kind=>({title:titles[kind],items:presets.list.filter(x=>x.kind===kind).map(x=>({id:'preset:'+x.id,name:x.name,preset:x}))})),
  {title:titles.garment+' · '+p.name,items:garments.map(f=>({id:'garment:'+f.key,name:f.name,file:f,
   blocked:f.size>packFileLimit?t('Over 200 MB'):''}))},
  {title:titles.material,items:materials.map(m=>({id:'material:'+m.kind,name:m.name,material:m}))}
 ]
 const all=groups.flatMap(g=>g.items),chosen=all.filter(i=>picked.has(i.id)&&!i.blocked)
 async function save(){
  setBusy(true);warn('');setDone('')
  try{
   const items=[]
   for(const item of chosen){
    check()
    if(item.preset)items.push({kind:item.preset.kind,name:item.preset.name,data:item.preset.data})
    else if(item.file){
     const f=item.file
     items.push({kind:'garment',name:f.name.slice(0,80),data:garmentData(f),
      bytes:await bytesOf(await fetch(asset(f),{mode:'same-origin',redirect:'error'})).catch(()=>{throw Error(t('Missing file: ')+f.name)})})
    }else{
     const response=await fetch('/api/material-library?'+new URLSearchParams({action:'preview',kind:item.material.kind}),
      {headers:{...editorHeaders(),'X-Forma-Scope':scope},mode:'same-origin',redirect:'error',cache:'no-store'})
     items.push({kind:'material',name:item.name,bytes:await bytesOf(response).catch(()=>{throw Error(t('Missing file: ')+item.name)})})
    }
   }
   const blob=await encodePack({name,items})
   check()
   download(blob,packFileName(name)+packExtension)
   setDone(t('Pack saved to your downloads · {count} items',{count:items.length}))
  }catch(e){warn(t(e.message))}finally{setBusy(false)}
 }
 if(!all.length)return <p className="muted">{t('Nothing to pack yet. Save a hair or pose preset, add a garment to a character, or add a material in Settings.')}</p>
 return <>
  <Choices groups={groups} picked={picked} toggle={toggle} disabled={busy}/>
  <div className="row">
   <input maxLength={60} aria-label={t('Pack name')} placeholder={t('Pack name')} value={name} disabled={busy} onChange={e=>rename(e.target.value)}/>
   <button type="button" className="primary" disabled={busy||!chosen.length||!name.trim()} onClick={save}>
    {busy?<LoaderCircle className="spin"/>:<Download/>}{t(busy?'Packing…':'Download pack')}</button>
  </div>
  <small>{t('Hair presets name a style in the hair library. They work for anyone who has the same library installed.')}</small>
  {done&&<small role="status">{done}</small>}
  {error&&<small className="warning" role="alert">{error}</small>}
 </>
}

function Open({t,presets,materials,setMaterials,busy,setBusy,check,titles,p,update}){
 const [pack,setPack]=useState(null),[picked,toggle,setPicked]=usePicked(),[error,warn]=useState(''),[report,setReport]=useState(null)
 const input=useRef()
 const kinds=Object.fromEntries(materials.map(m=>[m.kind,m]))
 function describe(item,i){
  const id=String(i)
  if(item.kind==='hair'||item.kind==='pose'){
   const same=presets.list.some(x=>x.kind===item.kind&&x.name.toLowerCase()===item.name.toLowerCase())
   return {id,name:item.name,item,replaces:same,note:same?t('Replaces your preset with this name'):''}
  }
  if(item.kind==='garment')return {id,name:item.name,item,note:t(item.data.kind)+' · '+t('added to {name}',{name:p.name}),
   blocked:character(p)?'':t('Open a character to add garments')}
  const tile=decodeTile(item.bytes),old=kinds[tile.kind]
  return {id,name:item.name,item,tile,replaces:!!old,note:old?t('Replaces your material “{name}”',{name:old.name}):''}
 }
 const entries=pack?pack.items.map(describe):[]
 const groups=Object.keys(titles).map(kind=>({title:titles[kind],items:entries.filter(e=>e.item.kind===kind)}))
 const chosen=entries.filter(e=>picked.has(e.id)&&!e.blocked)
 async function choose(file){
  if(!file)return
  setBusy(true);warn('');setReport(null);setPack(null)
  try{
   const next=await decodePack(file)
   check()
   setPack(next)
   // Anything that would replace what is already here starts unticked.
   setPicked(new Set(next.items.map(describe).filter(e=>!e.replaces&&!e.blocked).map(e=>e.id)))
  }catch(e){warn(t(e.message))}finally{setBusy(false);if(input.current)input.current.value=''}
 }
 async function add(){
  setBusy(true);warn('');setReport(null)
  const failed=[],parts=[]
  let added=0
  for(const {item,name,tile} of chosen){
   try{
    check()
    if(item.kind==='hair'||item.kind==='pose')presets.save(item.kind,name,item.data)
    else if(item.kind==='garment'){
     const type=item.data.type,fileName=name.toLowerCase().endsWith('.'+type)?name:name+'.'+type
     const {design,outfitColors,hiddenLayers,position,rotation,scale,kind}=item.data
     const part=await upload(new File([item.bytes],fileName),kind,3)
     check()
     parts.push({...part,position,rotation,scale,...(design?{design}:{}),...(outfitColors?{outfitColors}:{}),...(hiddenLayers?{hiddenLayers}:{})})
    }else setMaterials(await api('material-library?'+new URLSearchParams({action:'save',kind:tile.kind}),'POST',new Blob([item.bytes])))
    added++
   }catch(e){
    if(e.message===t('The workspace changed. Reopen asset packs.')){warn(say(e.message));break}
    failed.push(name+' · '+t(e.message))
   }
  }
  if(parts.length)update(q=>{
   let files=q.files
   for(const part of parts)files=setPart({...q,files},part)
   return {files}
  })
  setReport({added,failed})
  setPicked(new Set())
  setBusy(false)
 }
 return <>
  <input ref={input} hidden type="file" accept={packExtension} aria-label={t('Pack file')} onChange={e=>choose(e.target.files[0])}/>
  <button type="button" className="outline full" disabled={busy} onClick={()=>input.current.click()}><FolderOpen/>{t(pack?'Choose another pack':'Choose a pack file')}</button>
  {pack&&<>
   <strong>{pack.name}</strong>
   <Choices groups={groups} picked={picked} toggle={toggle} disabled={busy}/>
   <button type="button" className="primary full" disabled={busy||!chosen.length} onClick={add}>
    {busy?<LoaderCircle className="spin"/>:<PackagePlus/>}{t(busy?'Adding…':'Add {count} selected',{count:chosen.length})}</button>
  </>}
  {report&&<small role="status">{t('Added {count} items',{count:report.added})}</small>}
  {report?.failed.map(line=><small key={line} className="warning" role="alert">{t('Could not add')} · {line}</small>)}
  {error&&<small className="warning" role="alert">{error}</small>}
 </>
}
