import React,{useEffect,useMemo,useRef,useState,useSyncExternalStore} from 'react'
import {ArrowLeft,Bookmark,Check,Eye,EyeOff,Footprints,Gem,Layers,Link2,Plus,Shirt,Star,Trash2,Upload,X} from 'lucide-react'
import {setPart} from './model'
import {upload} from './storage'
import {createFavoriteStore} from './hairFavorites'
import {applyItem,isGarment,layersOf,necklaceDefaults,surfaces,toggleLayer,wardrobeItem} from './wardrobe'
import {ColorRow} from './OutfitColors.jsx'
import {withOutfitColor} from './outfitColors'
import {Transform} from './Inspector'
import NecklaceEditor,{PendantHandle} from './NecklaceEditor'
import PiercingEditor,{PiercingIcon} from './PiercingEditor'
import {changePiercing,maxPiercings,newPiercing,piercingLimits,piercingName,splitPiercing,styleNames,validPiercing} from './piercings'
import WristEditor,{WristIcon} from './WristEditor'
import {availableWrist,newWristPiece,validWristPiece,validWristwear,wristKinds,wristName,wristStyles} from './wristwear'
import RingEditor,{RingIcon} from './RingEditor'
import {availableFinger,fingerName,newRing,ringStyles,validRing,validRings} from './rings'
import Viewport from './Viewport'
import GarmentDesigner from './GarmentDesigner.jsx'
import './wardrobe.css'

const favorites=createFavoriteStore(globalThis.window,'forma.wardrobeFavorites.v1',key=>typeof key==='string'&&key.length<=100)
const names={jacket:'Zip hoodie',shirt:'Crew shirt',pants:'Pants',shoes:'Footwear'}
const icons={jacket:Shirt,shirt:Shirt,pants:Layers,shoes:Footprints,chain:Link2,pendant:Gem}
const layerName=(file,k)=>k==='jacket'&&!/zip|hoodie/i.test(file.name)?'Jacket':names[k]
const categories={look:'Look',piercing:'Piercing',watch:'Watch',bracelet:'Bracelet',necklace:'Necklace',ring:'Ring'}
const categoryOf=i=>i.file?.kind||categories[i.type]
const wristId=piece=>'wrist-'+piece.id
const ringId=piece=>'ring-'+piece.id
function itemDetail(item){
 if(item.type==='look')return 'Saved outfit'
 if(item.type==='ring')return fingerName(item.ring)+' · '+ringStyles[item.ring.style]
 if(item.type==='piercing')return piercingName(item.piercing)+' · '+styleNames[item.piercing.style]
 if(wristKinds.includes(item.type))return wristName(item.wristPiece)+' · '+wristStyles[item.type][item.wristPiece.style]
 return item.necklace.length+' cm · Curb chain'
}

// Offset a duplicate slightly, so the two pieces are individually visible.
function nearby(piece,pieces){
 const [lo,hi]=piercingLimits.y
 const step=['nostril','septum'].includes(piece.site)?2.5:4
 const same=pieces.filter(p=>p.site===piece.site&&(p.side===piece.side||piece.side==='both'||p.side==='both'))
 for(let distance=0;distance<=hi-lo;distance+=step){
  for(const y of [piece.y+distance,piece.y-distance]){
   if(y>=lo&&y<=hi&&!same.some(p=>Math.abs(y-p.y)<step-.01&&Math.abs(piece.x-p.x)<step-.01))return {...piece,y}
  }
 }
 return piece
}
function EyeButton({name,on,toggle}){
 const label=(on?'Hide ':'Show ')+name
 return <button className="icon" onClick={toggle} aria-pressed={on} aria-label={label} title={label}>{on?<Eye/>:<EyeOff/>}</button>
}
function SaveItem({type,save,close}){
 const [name,setName]=useState('')
 const ref=useRef()
 useEffect(()=>{const d=ref.current;d.showModal();return()=>d.close()},[])
 const title=type==='look'?'Save look':'Save variation'
 const examples={look:'Indigo & sand',piercing:'Left helix · Gold',necklace:'Gold curb · Onyx',watch:'Diver · Navy',bracelet:'Beads · Jade',ring:'Signet · Onyx'}
 return <dialog ref={ref} aria-label={title} onCancel={close}>
  <form className="modalInner" onSubmit={e=>{e.preventDefault();if(name.trim())save(name)}}>
   <div className="row"><h2>{title}</h2><button className="icon" type="button" aria-label="Cancel" onClick={close}><X/></button></div>
   <label className="field">Name<input autoFocus required maxLength={60} value={name} placeholder={examples[type]} onChange={e=>setName(e.target.value)}/></label>
   <small>{type==='look'?'Saves clothing, layer visibility, colors, fit and jewelry.':type==='necklace'?
    'Saves the chain and pendant together in Library.':'Saves this '+type+', its placement and finish in Library.'}</small>
   <button className="primary" disabled={!name.trim()}><Check/>Save</button>
  </form>
 </dialog>
}

function GarmentEditor({p,file,channel,update,show,modeTo}){
 const on=file.enabled&&!file.hiddenLayers?.includes(channel)
 const paired=layersOf(file).length===2
 const name=layerName(file,channel)
 const choose=value=>{update(old=>({files:old.files.map(f=>f.key===file.key?
  {...withOutfitColor({...f,enabled:true},channel,value),enabled:f.enabled}:f)}));modeTo('3D model')}
 return <>
  <div className="row"><h1>{name}</h1><EyeButton name={name+' in model'} on={on} toggle={show}/></div>
  <small className="wardFile">{file.name}</small>
  {!on&&<div className="wardNotice">Layer hidden<button className="textButton" onClick={show}>Show layer</button></div>}
  <div className="wardFabric"><strong>Fabric color</strong>
   <ColorRow file={file} channel={channel} choose={choose}/>
  </div>
  {paired&&<p className="wardHelp">Fit moves the hoodie and shirt together. Color and visibility are independent.</p>}
  {['Top','Trousers'].includes(file.kind)&&<GarmentDesigner key={file.key} {...{file,on,update,modeTo,p}}/>}
  <Transform p={p} file={file} title={paired?'Shared fit':'Fit '+name.toLowerCase()} update={patch=>{update(patch);modeTo('3D model')}}/>
 </>
}

function SavedList({items,choose,remove,empty}){
 const [search,filter]=useState(''),[starred,onlyStars]=useState(false)
 const [category,setCategory]=useState('')
 const {keys,temporary}=useSyncExternalStore(favorites.subscribe,favorites.snapshot)
 const categories=[...new Set(items.map(categoryOf))]
 const options=items.filter(i=>(!category||categoryOf(i)===category)&&(!starred||keys.includes(i.id))&&
  [i.name,i.detail,categoryOf(i)].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
 return <>
  <div className="wardSearch"><input type="search" aria-label="Search wardrobe" placeholder="Search saved items" value={search} onChange={e=>filter(e.target.value)}/>
   <button className="icon" aria-pressed={starred} aria-label="Favorites only" title="Favorites only" onClick={()=>onlyStars(!starred)}><Star fill={starred?'currentColor':'none'}/></button></div>
  {temporary&&<small>Favorites last until reload in this browser.</small>}
  {(category||categories.length>1)&&<select aria-label="Filter category" value={category} onChange={e=>setCategory(e.target.value)}>
   <option value="">All categories</option>{categories.map(k=><option key={k}>{k}</option>)}
  </select>}
  {!options.length&&<p>{items.length?'No matches. Try another search or filter.':empty}</p>}
  {options.map(i=><div key={i.id} className="wardSaved">
   <button className="wardLabel" onClick={()=>choose(i)}>
    {i.type==='piercing'&&<i className="wardTile"><PiercingIcon piece={i.piercing}/></i>}
    {i.type==='ring'&&<i className="wardTile"><RingIcon piece={i.ring}/></i>}
    {wristKinds.includes(i.type)&&<i className="wardTile"><WristIcon piece={i.wristPiece}/></i>}
    <span>{i.name}<small>{i.detail}</small></span>
   </button>
   <button className="icon" aria-label={'Favorite '+i.name} title="Favorite" onClick={()=>favorites.toggle(i.id)} aria-pressed={keys.includes(i.id)}><Star fill={keys.includes(i.id)?'currentColor':'none'}/></button>
   {i.local&&<button className="icon" title="Remove saved item" aria-label={'Remove '+i.name} onClick={()=>remove(i)}><Trash2/></button>}
  </div>)}
 </>
}

export default function Wardrobe(props){
 const {p,projects,close,modeTo,update,notify,add,loading}=props
 const base=p.source==='brandon'
 const pieces=base&&Array.isArray(p.piercings)?p.piercings.filter(validPiercing):[]
 const wrists=base&&validWristwear(p.wristwear)?p.wristwear:[]
 const rings=base&&validRings(p.rings)?p.rings:[]
 const freeFinger=availableFinger(rings)
 const full=pieces.length>=maxPiercings
 const [section,switchTo]=useState('Worn'),[tab,sectionTo]=useState('Placement')
 const [selection,pick]=useState(p.necklace?'chain':pieces[0]?.id??(wrists[0]?wristId(wrists[0]):rings[0]&&ringId(rings[0])))
 const [focus,frame]=useState(base&&p.necklace?.enabled?{view:'Chest'}:!p.necklace&&pieces.length?{view:'Piercing'}:
  !p.necklace&&wrists.length?{view:'Wrist',frame:0}:!p.necklace&&rings.length?{view:'Ring',frame:0}:null)
 const [saving,saveAs]=useState(null),[busy,importing]=useState(false)
 const [kind,setKind]=useState('Top'),[preview,tryOn]=useState(null)
 const [drag,move]=useState(null)
 const [moving,place]=useState(null),[uncovered,uncover]=useState({navel:true})
 const input=useRef(),worn=useRef(),editor=useRef()
 const n={...necklaceDefaults,...p.necklace,...drag}
 const files=p.files.filter(isGarment)
 const rows=files.filter(f=>f.enabled||f.wardrobeHidden&&!files.some(other=>other.kind===f.kind&&other.enabled)).flatMap(file=>
  layersOf(file).map(channel=>({id:file.key+channel,name:layerName(file,channel),file,channel,
   visible:file.enabled&&!file.hiddenLayers?.includes(channel),color:file.outfitColors?.[channel]})))
 if(base&&p.necklace){
  rows.push({id:'chain',channel:'chain',name:'Curb chain',visible:n.enabled,color:n.metal},
   {id:'pendant',channel:'pendant',name:'Pendant',visible:n.enabled&&n.pendant,color:n.shape==='import'?n.bezel:n.stone})
 }
 const counts=new Map()
 for(const piece of pieces){
  const label=piercingName(piece),number=(counts.get(label)||0)+1
  counts.set(label,number)
  rows.push({id:piece.id,channel:'piercing',name:number===1?label:label+' '+number,
   visible:piece.enabled,color:piece.metal,piece,detail:styleNames[piece.style]+' · '+piece.size+' mm'})
 }
 for(const wrist of wrists){
  rows.push({id:wristId(wrist),channel:wrist.kind,name:wristName(wrist),visible:wrist.enabled,
   color:wrist.metal,wrist,detail:wristStyles[wrist.kind][wrist.style]})
 }
 for(const ring of rings){
  rows.push({id:ringId(ring),channel:'ring',name:fingerName(ring),visible:ring.enabled,
   color:ring.metal,ring,detail:ringStyles[ring.style]+' · '+ring.width+' mm'})
 }
 const order=['jacket','chain','pendant','piercing','watch','bracelet','ring','shirt','pants','shoes']
 rows.sort((a,b)=>order.indexOf(a.channel)-order.indexOf(b.channel))
 const selected=rows.find(r=>r.id===selection)||rows[0]
 const saved=[...new Map([...projects.filter(other=>other.id!==p.id&&base&&other.source===p.source),p].flatMap(other=>
  (other.wardrobeItems||[]).filter(i=>i.type!=='piercing'||base&&validPiercing(i.piercing))
   .filter(i=>i.type!=='ring'||base&&validRing(i.ring))
   .filter(i=>!wristKinds.includes(i.type)||base&&validWristPiece(i.wristPiece)&&i.wristPiece.kind===i.type)
   .map(i=>[i.id,{...i,detail:other.id===p.id?itemDetail(i):other.name+' · '+itemDetail(i),local:other.id===p.id}]))).values()]
 const items=section==='Looks'?saved.filter(i=>i.type==='look'):[
  ...saved.filter(i=>i.type==='necklace'||i.type==='piercing'||i.type==='ring'||wristKinds.includes(i.type)),...files.map(f=>({id:f.key,name:f.name,detail:f.kind+(f.enabled?' · Worn':''),file:f}))]
 function camera(view){modeTo('3D model');frame(old=>({view,frame:(old?.frame||0)+1}))}
 function rowView(row){
  if(row?.piece)return 'Piercing'
  if(row?.wrist)return 'Wrist'
  if(row?.ring)return 'Ring'
  if(row?.channel==='shoes')return 'Feet'
  return row?.file||!row?'Fit':'Chest'
 }
 function select(row){
  pick(row.id);tryOn(null);switchTo('Worn');place(null)
  sectionTo(row.id==='pendant'?'Pendant':'Placement')
  camera(rowView(row))
 }
 function change(patch){
  update(old=>({necklace:{...necklaceDefaults,...old.necklace,...patch}}))
  modeTo('3D model')
 }
 function toggle(row){
  if(row.file)update(old=>({files:setPart(old,toggleLayer(row.file,row.channel))}))
  else if(row.piece)edit(row.piece,{enabled:!row.piece.enabled})
  else if(row.wrist)editWrist(row.wrist,{enabled:!row.wrist.enabled})
  else if(row.ring)editRing(row.ring,{enabled:!row.ring.enabled})
  else change(row.id==='chain'?{enabled:!n.enabled}:{pendant:!row.visible,enabled:true})
  modeTo('3D model')
 }
 function create(){
  change({enabled:true,surface:surfaces(p).includes('shirt')?'shirt':'skin'})
  select({id:'chain'})
 }
 const piece=selected?.piece
 const wrist=selected?.wrist
 const ring=selected?.ring
 function addRing(){
  if(!freeFinger)return
  const item=newRing(freeFinger.side,freeFinger.finger)
  update({rings:[...rings,item]})
  select({id:ringId(item),ring:item})
 }
 function editRing(target,delta){
  update(old=>{
   const next=old.rings.map(r=>r.id===target.id?{...r,...delta}:r)
   return validRings(next)?{rings:next}:{}
  })
  if(delta.side&&target.side!==delta.side||delta.finger&&target.finger!==delta.finger)camera('Ring')
  else modeTo('3D model')
 }
 function removeRing(){
  update({rings:rings.filter(r=>r.id!==ring.id)})
  const next=rows.find(r=>r.ring&&r!==selected)||rows.find(r=>r!==selected)
  if(next)select(next)
  else {pick(null);camera('Fit')}
  notify('Ring removed. Use Undo to restore it.')
 }
 function addWrist(kind){
  const side=availableWrist(wrists,kind)
  if(!side)return
  const item=newWristPiece(kind,side)
  update({wristwear:[...wrists,item]})
  select({id:wristId(item),wrist:item})
 }
 function editWrist(target,delta){
  update(old=>({wristwear:old.wristwear.map(item=>item.id===target.id?{...item,...delta}:item)}))
  if(delta.side&&target.side!==delta.side)camera('Wrist')
  else modeTo('3D model')
 }
 function removeWrist(){
  update({wristwear:wrists.filter(item=>item.id!==wrist.id)})
  const next=rows.find(row=>row.wrist&&row.wrist!==wrist)||rows.find(row=>row!==selected)
  if(next)select(next)
  else {pick(null);camera('Fit')}
  notify(wristName(wrist)+' removed. Use Undo to restore it.')
 }
 function addPiece(template){
  if(full)return
  const item=nearby(template,pieces)
  update(old=>({piercings:[...old.piercings||[],item]}))
  select({id:item.id,piece:item})
 }
 function edit(target,delta){
  update(old=>({piercings:old.piercings.map(item=>item.id===target.id?changePiercing(item,delta):item)}))
  if((delta.site&&target.site!==delta.site)||(delta.side&&target.side!==delta.side))camera('Piercing')
  else modeTo('3D model')
  if(delta.site||delta.side||'enabled' in delta||'anchor' in delta)place(null)
 }
 function split(){
  if(full)return
  const pair=splitPiercing(piece)
  update(old=>({piercings:old.piercings.flatMap(item=>item.id===piece.id?pair:item)}))
  select({id:pair[0].id,piece:pair[0]})
 }
 function remove(){
  update(old=>({piercings:old.piercings.filter(i=>i.id!==piece.id)}))
  const next=rows.find(r=>r.piece&&r.id!==piece.id)||rows.find(r=>r.id!==piece.id)
  if(next)select(next)
  else {place(null);pick(null);camera('Fit')}
  notify('Piercing removed. Use Undo to restore it.')
 }
 async function importPiece(file){
  importing(true)
  try{
   const {validatePiercingUpload}=await import('./piercingImport.js')
   // Convert a compressed GLB first, so the checks read ordinary mesh data.
   if(/\.glb$/i.test(file.name))file=await (await import('./glbImport.js')).plainGLB(file)
   await validatePiercingUpload(file)
   const added={...await upload(file,'Piercing',3),enabled:false}
   update(old=>{
    if(!old.piercings?.some(i=>i.id===piece.id))return {}
    return {files:[...old.files,added],piercings:old.piercings.map(item=>item.id===piece.id?
     changePiercing(item,{style:'import',piercingKey:added.key,enabled:true}):item)}
   })
   modeTo('3D model')
  }catch(e){notify(e.message)}finally{importing(false)}
 }
 async function importCharm(file){
  importing(true)
  try{
   const charm={...await upload(file,'Pendant',3),enabled:false}
   update(old=>({files:[...old.files,charm],necklace:{...necklaceDefaults,...old.necklace,
    enabled:true,pendant:true,shape:'import',pendantKey:charm.key,loopX:0,loopY:0,turn:0}}))
   select({id:'pendant'})
  }catch(e){notify(e.message)}finally{importing(false)}
 }
 function save(name){
  const item=wardrobeItem(p,name,saving,piece||wrist||ring)
  update({wardrobeItems:[item,...p.wardrobeItems||[]]})
  notify('Saved “'+item.name+'” in '+(saving==='look'?'Looks.':'Library.'))
  saveAs(null)
 }
 function choose(item){
  if(item.type==='piercing'&&full){notify('Remove a piercing before adding another.');return}
  place(null);tryOn(item);camera(item.type==='ring'?'Ring':wristKinds.includes(item.type)?'Wrist':item.type==='piercing'?'Piercing':item.type==='necklace'?'Chest':'Fit')
 }
 const tryPiercing=preview?.type==='piercing'
 // Keep the fresh ID of a try-on stable until it is applied or cancelled.
 const patch=useMemo(()=>preview?.file?{files:setPart(p,{...preview.file,enabled:true,wardrobeHidden:undefined,hiddenLayers:undefined})}:
  preview&&!(tryPiercing&&full)?applyItem(p,preview):null,[p,preview,tryPiercing,full])
 const tryWrist=wristKinds.includes(preview?.type)
 const currentWrist=tryWrist?patch.wristwear.find(w=>w.kind===preview.type&&w.side===preview.wristPiece.side):!preview?wrist:null
 const tryRing=preview?.type==='ring'
 const currentRing=tryRing?patch.rings.find(r=>r.side===preview.ring.side&&r.finger===preview.ring.finger):!preview?ring:null
 function cancelPreview(){
  if(preview)camera(rowView(selected))
  tryOn(null);place(null)
 }
 function apply(){
  update(patch)
  if(preview.file)pick(preview.file.key+layersOf(preview.file)[0])
  else if(tryPiercing)pick(patch.piercings.at(-1).id)
  else if(tryWrist)pick(wristId(currentWrist))
  else if(tryRing)pick(ringId(currentRing))
  else pick(preview.type==='necklace'?'chain':null)
  tryOn(null);switchTo('Worn');sectionTo('Placement')
 }
 const current=tryPiercing?patch?.piercings.at(-1):!preview?piece:null
 const picking=!!current?.enabled&&moving===current.id&&props.mode==='3D model'
 const showSkin=!!current&&(tryPiercing?current.site==='navel':!!uncovered[current.site])
 function setPicking(enable){
  if(enable)modeTo('3D model')
  place(enable?piece.id:null)
 }
 // When a model pick or a piece change opens the controls on a small
 // screen, keep the model in view above the selected piece's editor.
 useEffect(()=>{
  if(!current&&!currentWrist&&!currentRing||section!=='Worn'&&!tryPiercing&&!tryWrist&&!tryRing)return
  if(section==='Worn')worn.current?.querySelector('.chosen')?.scrollIntoView({block:'nearest'})
  if(window.matchMedia('(max-width:760px)').matches)editor.current?.scrollIntoView({block:'start'})
 },[current?.id,currentWrist?.id,currentRing?.id,section,tryPiercing,tryWrist,tryRing])
 useEffect(()=>{if(!picking)place(null)},[picking])
 const chain=selected&&!selected.file&&!piece&&!wrist&&!ring
 const variation=wrist?.kind||(ring?'ring':piece?'piercing':chain?'necklace':null)
 return <main className={'wardrobe'+(current||currentWrist||currentRing?' piercingActive':'')}>
  <aside className="wardRail">
   <button className="textButton wardBack" onClick={close}><ArrowLeft/>Body & outfit</button>
   <h2>Wardrobe</h2>
   <div className="wardTabs">{['Worn','Library','Looks'].map(label=><button key={label} aria-pressed={section===label} onClick={()=>{cancelPreview();switchTo(label)}}>{label}</button>)}</div>
   <div className="wardItems" ref={worn}>
    {section==='Worn'?<>
     {base&&<div className="wardNewJewelry" role="group" aria-label="Create jewelry">
      {!p.necklace&&<button className="outline full" aria-label="Create necklace" onClick={create}><Plus/>Necklace</button>}
      <button className="outline full" aria-label="Create piercing" disabled={full} onClick={()=>addPiece(newPiercing())}><Plus/>Piercing</button>
      <button className="outline full" aria-label="Create ring" title="One ring per finger" disabled={!freeFinger} onClick={addRing}><Plus/>Ring</button>
      {wristKinds.map(type=><button key={type} className="outline full" aria-label={'Create '+type} disabled={!availableWrist(wrists,type)}
       title={'One '+type+' per wrist'} onClick={()=>addWrist(type)}><Plus/>{categories[type]}</button>)}
     </div>}
     {rows.map(row=>{
      const Icon=icons[row.channel]
      const label=row.ring?'Ring · '+row.name:row.name
      return <div key={row.id} className={'wardRow'+(row.id==='pendant'?' child':'')+(selected.id===row.id?' chosen':'')}>
       <button className="wardLabel" aria-pressed={selected.id===row.id} onClick={()=>select(row)} title={row.file?.name}
        aria-label={row.wrist||row.ring?label:undefined} aria-description={row.wrist||row.ring?(row.visible?row.detail:row.detail+' · Hidden'):undefined}>
        <i className="wardTile">{row.piece?<PiercingIcon piece={row.piece}/>:row.wrist?<WristIcon piece={row.wrist}/>:row.ring?<RingIcon piece={row.ring}/>:<Icon/>}<i style={{background:row.color||'#eeeae4'}}/></i>
        <span>{row.name}<small>{!row.visible?'Hidden':row.detail||(row.id==='chain'?n.length+' cm':row.id==='pendant'?n.shape==='import'?'Imported':n.shape:row.file.kind)}</small></span>
       </button>
       <EyeButton name={label} on={row.visible} toggle={()=>toggle(row)}/>
      </div>
     })}
     {base&&!rows.some(r=>r.file?.kind==='Top'&&r.file.fitBody!==false&&r.visible)&&<small>Original shirt visible</small>}
     {!rows.length&&<p>Open Library to add clothes.</p>}
     {full&&<small>Remove a piece to add more. This look holds {maxPiercings} piercings or pairs.</small>}
    {!freeFinger&&<small>All ten fingers have rings. Remove one to free its position.</small>}
     {base&&p.necklace&&<button className="textButton wardCreate" onClick={()=>{update({necklace:null});pick(null);camera('Fit');notify('Necklace removed. Saved variations remain in Library.')}}>Remove necklace</button>}
     {!base&&<small>Jewelry fitting requires the Brandon rig. Import accessories using Body & outfit.</small>}
    </>:<>
     <SavedList key={section} items={items} choose={choose} empty={section==='Looks'?'Save your first outfit below.':'Import a garment or save a jewelry variation.'}
      remove={i=>{update({wardrobeItems:p.wardrobeItems.filter(x=>x.id!==i.id)});cancelPreview();notify('Removed saved item. Use Undo to restore it.')}}/>
     {section==='Library'&&<div className="wardImport">
      <select aria-label="Clothing type" value={kind} onChange={e=>setKind(e.target.value)}>
       {['Top','Trousers','Footwear'].map(k=><option key={k}>{k}</option>)}
      </select>
      <button className="outline full" disabled={loading} onClick={()=>input.current.click()}><Upload/>Import clothing</button>
      <input type="file" hidden ref={input} accept=".glb,.obj" onChange={async e=>{
       const file=e.target.files[0];e.target.value=''
       if(file){await add([file],kind);switchTo('Worn');tryOn(null);pick(null);camera('Fit')}
      }}/>
      <small>Use a self-contained GLB or plain OBJ. Replaces the fitted slot when added.</small>
     </div>}
    </>}
   </div>
   <button className="outline full" disabled={!!preview} onClick={()=>saveAs('look')}><Bookmark/>Save look</button>
  </aside>
  <Viewport {...props} preview={patch?{...p,...patch}:drag?{...p,necklace:n}:p} wardrobeFocus={focus}
   wristControl={currentWrist?{piece:currentWrist,frame:focus?.frame||0}:null}
   ringControl={currentRing?{piece:currentRing,frame:focus?.frame||0}:null}
   piercingControl={current?{piece:current,picking,showSkin,onPick:delta=>{if(picking)edit(piece,delta)},onCancel:()=>setPicking(false)}:null}
   pendantControl={chain&&!preview&&tab!=='Finish'&&n.enabled&&n.pendant?
    handle=><PendantHandle handle={handle} n={n} preview={move} commit={change}/>:null}/>
  <aside className="inspector wardEditor" ref={editor}>
   <div className="scroll" key={preview?.id||selected?.id||'none'}>
    {preview?<><h1 className="wardFile">{preview.name}</h1>
     <p className="hint">Trying on · {preview.detail}</p>
     <p className="wardHelp">{tryRing?
      'Apply to '+(rings.some(r=>r.id===currentRing.id)?'replace the ring on the ':'wear this ring on the ')+fingerName(currentRing).toLowerCase()+'. Your other jewelry stays in place.':tryWrist?
      'Apply to '+(wrists.some(w=>w.id===currentWrist.id)?'replace the ':'wear this ')+wristName(currentWrist).toLowerCase()+'. Your other jewelry stays in place.':tryPiercing?
      full?'Remove a piercing before adding another.':'Apply to add an independent copy. Your other jewelry stays in place.':
      'Apply to replace '+(preview.file?'this clothing slot':preview.type==='look'?'your current outfit':'your chain and pendant')+'. Only applied changes are saved and exported.'}</p>
     {tryPiercing&&showSkin&&<small>Clothing is hidden for this preview only.</small>}
     <div className="wardTabs"><button onClick={cancelPreview}>Cancel</button><button className="primary" onClick={apply} disabled={!patch}>Apply</button></div>
    </>:ring?
     <RingEditor piece={ring} pieces={rings} focus={()=>camera('Ring')} change={delta=>editRing(ring,delta)} remove={removeRing}/>:wrist?
     <WristEditor piece={wrist} pieces={wrists} focus={()=>camera('Wrist')} change={delta=>editWrist(wrist,delta)} remove={removeWrist}/>:piece?
     <PiercingEditor {...{piece,p,full,showSkin,picking,setPicking,split,remove,importPiece,busy}}
      focus={()=>camera('Piercing')} change={delta=>edit(piece,delta)}
      setSkin={show=>uncover({...uncovered,[piece.site]:show})}
      reset={()=>edit(piece,{...newPiercing(piece.site,piece.style),id:piece.id,enabled:piece.enabled,side:piece.side,anchor:undefined})}
      duplicate={()=>addPiece({...piece,id:crypto.randomUUID(),enabled:true})}/>:
    selected?chain?
     <NecklaceEditor {...{p,n,change,tab,busy,importCharm}} focus={()=>camera('Chest')} select={t=>{sectionTo(t);pick(t==='Pendant'?'pendant':'chain')}}/>:
     <GarmentEditor {...{p,update,modeTo}} file={selected.file} channel={selected.channel} show={()=>toggle(selected)}/>:
     <><h1>Dress your character</h1><p className="hint">Add clothing from Library{base?' or create jewelry':''}.</p></>}
   </div>
   {!preview&&<div className="action"><button className="primary full" disabled={busy} onClick={()=>variation?saveAs(variation):close()}>
    {variation?<><Bookmark/>Save variation</>:<><Check/>Done</>}
   </button></div>}
  </aside>
  {saving&&<SaveItem type={saving} save={save} close={()=>saveAs(null)}/>}
 </main>
}
