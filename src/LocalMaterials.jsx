import React,{useEffect,useMemo,useRef,useState} from 'react'
import {api} from './storage.js'
import {editorHeaders} from './editorSession.js'
import {normalConvention,swatchHeight,swatchWidth} from './materialPreview.js'
import {materialSwatches} from './materialSwatches.js'
import {activeScope} from './workspaceSession.js'
import {decodeTile,encodeTile,maxTileBytes} from './localTiles.js'
import {pbrKinds} from './pbrLibrary.js'
import {stock,scanBytes} from './scanLibrary.js'

// Decode local files one at a time. Only the interleaved RGB or grey samples
// are sent to the workspace, without image metadata or source paths.
async function readMap(file,key,tile,s){
 const canvas=document.createElement('canvas')
 let bitmap
 try{
  if(file.size>128*1024**2)throw Error()
  const bytes=new Uint8Array(await file.slice(0,24).arrayBuffer())
  const png=[137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)
  if(png){
   const header=new DataView(bytes.buffer)
   if(header.getUint32(16)!==header.getUint32(20)||header.getUint32(16)>8192)throw Error()
  }else if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)throw Error()
  bitmap=await createImageBitmap(file,{colorSpaceConversion:key==='color'?'default':'none'})
  if(!bitmap.width||bitmap.width!==bitmap.height||bitmap.width>8192)throw Error()
  const size=tile.size??=Math.min(2048,bitmap.width)
  canvas.width=canvas.height=size
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  ctx.imageSmoothingQuality='high'
  ctx.drawImage(bitmap,0,0,size,size)
  const pixels=ctx.getImageData(0,0,size,size).data
  const grey=key==='roughness'||key==='ao'
  const map=new Uint8Array(size*size*(grey?1:3))
  for(let i=0,j=0;i<pixels.length;i+=4){
   if(grey)map[j++]=Math.round(.2126*pixels[i]+.7152*pixels[i+1]+.0722*pixels[i+2])
   else{
    map[j++]=pixels[i]
    map[j++]=pixels[i+1]
    map[j++]=pixels[i+2]
   }
  }
  tile[key]=map
 }catch{
  throw Error(file.name+' · '+s('Choose a square PNG or JPEG up to 8192 px and 128 MB.','Elige un PNG o JPEG cuadrado de hasta 8192 px y 128 MB.'))
 }finally{
  bitmap?.close()
  canvas.width=canvas.height=0
 }
}

async function readCurrent(kind,scope,s){
 const response=await fetch('/api/material-library?'+new URLSearchParams({action:'preview',kind}),{
  headers:{...editorHeaders(),'X-Forma-Scope':scope},mode:'same-origin',redirect:'error',cache:'no-store'
 })
 if(!response.ok)throw Error(s('Reopen the material library in the updated editor.','Vuelve a abrir la biblioteca en el editor actualizado.'))
 return decodeTile(new Uint8Array(await response.arrayBuffer()))
}

function Swatch({tile,label,canvas}){
 return <figure>
  <canvas width={swatchWidth} height={swatchHeight} ref={canvas} aria-label={label+' · '+tile.name}/>
  <figcaption><strong>{label} · {tile.name}</strong><small>{tile.size} × {tile.size} px · {tile.scale} m</small></figcaption>
 </figure>
}

function MaterialComparison({original,proposed,s,children}){
 const [metres,setMetres]=useState(proposed.scale),[reverse,setReverse]=useState(false)
 const left=useRef(null),right=useRef(null),renderer=useRef(null)
 const request=useMemo(()=>({original,proposed,metres,reverse}),[original,proposed,metres,reverse])
 const [result,finish]=useState(null)
 useEffect(()=>{
  const fail=key=>finish({key,error:true})
  renderer.current=materialSwatches((key,pair)=>{
   try{
    for(const [index,{current:canvas}] of [left,right].entries()){
     canvas.getContext('2d').putImageData(new ImageData(pair[index],swatchWidth,swatchHeight),0,0)
    }
    finish({key})
   }catch{fail(key)}
  },fail)
  return ()=>renderer.current.dispose()
 },[])
 useEffect(()=>renderer.current.update(request),[request])
 const pending=result?.key!==request
 const widths=[...new Set([original.scale,proposed.scale,1,proposed.scale*2])].sort((a,b)=>a-b)
 return <div className="materialComparison">
  <div className="swatchPair" aria-busy={pending} data-error={!!result?.error}>
   <Swatch tile={original} label={s('Current','Actual')} canvas={left}/>
   <Swatch tile={proposed} label={s('Proposed','Propuesta')} canvas={right}/>
  </div>
  {!pending&&result.error&&<small role="alert">{s('Could not display the material samples.','No se pudieron mostrar las muestras de material.')}</small>}
  <div className="probeRow">
   <label>{s('Sample width','Ancho de muestra')}
    <select value={metres} onChange={e=>setMetres(Number(e.target.value))}>
     {widths.map(m=><option key={m} value={m}>{m} m</option>)}
    </select>
   </label>
   <label>{s('Side light','Luz lateral')}
    <select value={reverse?'below':'above'} onChange={e=>setReverse(e.target.value==='below')}>
     <option value="above">{s('Upper left','Superior izquierda')}</option>
     <option value="below">{s('Lower left','Inferior izquierda')}</option>
    </select>
   </label>
  </div>
  {children}
 </div>
}

function FileButton({accept,label,choose}){
 const input=useRef(null)
 return <>
  <input type="file" hidden ref={input} accept={accept} aria-label={label} onChange={e=>{
   const file=e.target.files[0]
   e.target.value=''
   if(file)choose(file)
  }}/>
  <button type="button" className="outline" onClick={()=>input.current.click()}>{label}</button>
 </>
}

export default function LocalMaterials({s}){
 const [library,setLibrary]=useState(null),[busy,setBusy]=useState(true)
 const [error,setError]=useState(''),[notice,setNotice]=useState('')
 const [kind,setKind]=useState('wood'),[scale,setScale]=useState('1'),[name,setName]=useState('')
 const [files,setFiles]=useState({}),[directX,setDirectX]=useState(false)
 const [confirmation,ask]=useState(null),keep=useRef(null)
 const candidate=useMemo(()=>normalConvention(confirmation?.tile,confirmation?.fromImages&&directX),[confirmation,directX])
 const [scope]=useState(()=>activeScope),mounted=useRef(false)
 const kinds={wood:s('Wood','Madera'),plaster:s('Plaster','Yeso'),metal:'Metal',denim:s('Denim','Mezclilla'),
  leather:s('Leather','Cuero'),cloth:s('Cloth','Tela'),rock:s('Rock','Roca'),concrete:s('Concrete','Hormigón'),
  grass:s('Grass','Césped'),soil:s('Soil','Suelo'),skin:s('Skin','Piel')}
 const maps={color:s('Base color','Color base'),normal:s('Normal','Normales'),roughness:s('Roughness','Rugosidad'),ao:s('Ambient occlusion','Oclusión ambiental')}
 const checkWorkspace=()=>{
  if(!mounted.current||scope!==activeScope)throw Error(s('Reopen settings in the current workspace.','Vuelve a abrir los ajustes del espacio de trabajo actual.'))
 }
 async function run(task){
  setBusy(true)
  setError('')
  setNotice('')
  try{await task()}catch(e){setError(e.message)}finally{setBusy(false)}
 }
 async function refresh(){
  checkWorkspace()
  const current=await api('material-library')
  checkWorkspace()
  setLibrary(current)
  return current
 }
 useEffect(()=>{
  mounted.current=true
  run(refresh)
  return ()=>{mounted.current=false}
 },[])
 useEffect(()=>{
  if(confirmation&&!busy)keep.current?.focus()
 },[confirmation,busy])

 async function change({target,tile,current:confirmed,fromImages},processed){
  const current=(await refresh()).find(item=>item.kind===target)
  checkWorkspace()
  ask(null)
  if(!tile&&!current)return
  if(current&&JSON.stringify(current)!==JSON.stringify(confirmed)){
   const previous=tile?await readCurrent(target,scope,s):null
   checkWorkspace()
   ask({target,tile,current,fromImages,original:previous})
   return
  }
  if(confirmed&&!current)throw Error(s('The original material was removed. Try again.','Se eliminó el material original. Inténtalo de nuevo.'))
  const action=tile?'save':'remove'
  const data=tile?new Blob([encodeTile(processed??normalConvention(tile,fromImages&&directX))]):new Blob()
  const result=await api('material-library?'+new URLSearchParams({action,kind:target}),'POST',data)
  checkWorkspace()
  setLibrary(result)
  setNotice(tile?s('Material imported','Material importado')+' · '+tile.name:s('Material removed','Material eliminado')+' · '+current.name)
  if(fromImages)resetImages()
 }
 function resetImages(){
  setFiles({})
  setName('')
  setDirectX(false)
 }
 function importTile(file){
  run(async()=>{
   let tile
   try{
    if(file.size>maxTileBytes)throw Error()
    tile=decodeTile(new Uint8Array(await file.arrayBuffer()))
   }catch{throw Error(s('Choose a valid Forma3D .tile file.','Elige un archivo .tile válido de Forma3D.'))}
   await change({target:tile.kind,tile})
  })
 }
 function importImages(){
  run(async()=>{
   const tile={name:name.trim(),kind,scale:Number(scale)}
   if(!tile.name||/[\\/\x00-\x1F]/.test(tile.name))throw Error(s('Enter a name without slashes.','Escribe un nombre sin barras.'))
   if(!(tile.scale>=.001&&tile.scale<=1000))throw Error(s('Choose a width from 0.001 to 1000 m.','Elige un ancho entre 0,001 y 1000 m.'))
   for(const key of Object.keys(maps))if(files[key]){
    checkWorkspace()
    await readMap(files[key],key,tile,s)
   }
   await change({target:kind,tile,fromImages:true})
  })
 }
 function useScan(entry){
  run(async()=>{
   const {kind,name,scale}=entry,tile={kind,name,scale}
   for(const key of Object.keys(maps)){
    checkWorkspace()
    const bytes=await scanBytes(kind,key)
    await readMap(new File([bytes],name+'.jpg',{type:'image/jpeg'}),key,tile,s)
   }
   checkWorkspace()
   await change({target:kind,tile})
  })
 }
 function select(key,file){
  if(key==='color'&&(!name||name===stem(files.color)))setName(stem(file))
  if(key==='normal')setDirectX(false)
  setFiles({...files,[key]:file})
  setNotice('')
  setError('')
 }
 function stem(file){
  return file?.name.replace(/\.[^.]+$/,'').slice(0,80)||''
 }
 const convention=files.normal&&<label className="prefLine">
  <span><b>{s('DirectX normal map','Normales DirectX')}</b><small>{s('Flip green for DirectX. Leave off for OpenGL.','Invierte el canal verde para DirectX. Desactívalo para OpenGL.')}</small></span>
  <input type="checkbox" role="switch" disabled={busy} checked={directX} onChange={e=>setDirectX(e.target.checked)}/>
 </label>
 return <details className="cleanupOptions">
  <summary>{s('Local PBR materials','Materiales PBR locales')}{library?.length?' · '+library.length:''}</summary>
  <small>{s('Texture baking uses one local scan per surface type. Missing types use procedural detail. Imports and removals take effect immediately in this workspace. Source images stay unchanged.',
   'El horneado usa un escaneo local por tipo de superficie. Si falta alguno, se genera el detalle. Las importaciones y eliminaciones se aplican de inmediato en este espacio. Las imágenes originales se conservan.')}</small>
  {library?<fieldset disabled={busy||!!confirmation}>
   {library.map(item=><div key={item.kind} className="prefLine">
    <span><b>{kinds[item.kind]} · {item.name}</b>
     <small>{item.size} × {item.size} px · {item.scale} m · {Object.keys(maps).filter(k=>k==='color'||item[k]).map(k=>maps[k]).join(' · ')}</small>
    </span>
    <button type="button" className="outline" aria-label={s('Remove ','Eliminar ')+item.name}
     onClick={()=>{setNotice('');setError('');ask({target:item.kind,current:item})}}>{s('Remove','Eliminar')}</button>
   </div>)}
   <div className="probeRow">
    <FileButton accept=".tile" label={s('Import .tile','Importar .tile')} choose={importTile}/>
   </div>
   <details>
    <summary>{s('Scanned surfaces · 2K','Superficies escaneadas · 2K')}</summary>
    <small>{s('Free CC0 materials from Poly Haven. Choose a scan for texture baking.','Materiales libres CC0 de Poly Haven. Elige un escaneo para hornear texturas.')}</small>
    {stock.map(tile=><div key={tile.id} className="prefLine">
     <span><b>{tile.name}</b><small>{kinds[tile.kind]} · {tile.scale} m</small></span>
     <button type="button" className="outline" aria-label={s('Use ','Usar ')+tile.name} onClick={()=>useScan(tile)}>{s('Use scan','Usar')}</button>
    </div>)}
   </details>
   <details>
    <summary>{s('Create from images','Crear a partir de imágenes')}</summary>
    <small>{s('Choose a square PNG or JPEG for base color. Optional maps resize to match, up to 2048 px. Use separate grayscale images for roughness and ambient occlusion.',
     'Elige un PNG o JPEG cuadrado para el color base. Los mapas opcionales se ajustan al mismo tamaño, hasta 2048 px. Usa imágenes en escala de grises separadas para rugosidad y oclusión ambiental.')}</small>
    <div className="gameOptions">
     <label>{s('Surface','Superficie')}<select value={kind} onChange={e=>setKind(e.target.value)}>
      {pbrKinds.map(k=><option key={k} value={k}>{kinds[k]}</option>)}
     </select></label>
     <label>{s('Name','Nombre')}<input value={name} maxLength={80} onChange={e=>setName(e.target.value)}/></label>
     <label>{s('Tile width (m)','Ancho (m)')}<input type="number" step="any" min=".001" max="1000" value={scale} onChange={e=>setScale(e.target.value)}/></label>
    </div>
    {Object.entries(maps).map(([key,label])=><div className="prefLine" key={key}>
     <span><b>{label}</b><small>{files[key]?.name||(key==='color'?s('Required','Obligatorio'):s('Optional','Opcional'))}</small></span>
     {files[key]?<button type="button" className="outline" aria-label={s('Clear ','Quitar ')+label.toLowerCase()} onClick={()=>select(key,null)}>{s('Clear','Quitar')}</button>:
      <FileButton accept="image/png,image/jpeg" label={s('Choose ','Elegir ')+label.toLowerCase()} choose={file=>select(key,file)}/>}
    </div>)}
    {!confirmation?.fromImages&&convention}
    <div className="probeRow">
     <button type="button" disabled={!files.color} onClick={importImages}>{s('Import material','Importar material')}</button>
    </div>
   </details>
  </fieldset>:!busy&&<button type="button" className="outline" onClick={()=>run(refresh)}>{s('Retry','Reintentar')}</button>}
  {candidate&&<MaterialComparison original={confirmation.original} proposed={candidate} s={s}>
   {confirmation.fromImages&&convention}
  </MaterialComparison>}
  {confirmation&&<div className="probeRow" role="alert">
   <small>{kinds[confirmation.target]} · {confirmation.tile
    ?s('Replace “'+confirmation.current.name+'” with “'+confirmation.tile.name+'”?','¿Reemplazar «'+confirmation.current.name+'» por «'+confirmation.tile.name+'»?')
    :s('Remove “'+confirmation.current.name+'” from this workspace?','¿Eliminar «'+confirmation.current.name+'» de este espacio?')}</small>
   <button type="button" disabled={busy} onClick={()=>run(()=>change(confirmation,candidate))}>
    {confirmation.tile?s('Replace','Reemplazar'):s('Confirm removal','Confirmar eliminación')}
   </button>
   <button type="button" className="outline" ref={keep} disabled={busy} onClick={()=>ask(null)}>{s('Keep current','Conservar actual')}</button>
  </div>}
  {busy&&<small role="status">{s('Checking local materials…','Comprobando materiales locales…')}</small>}
  {error&&<small role="alert" className="warning">{error}</small>}
  {notice&&<small role="status" className="positive">{notice}</small>}
 </details>
}
