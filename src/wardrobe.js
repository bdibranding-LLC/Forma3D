import {outfitChannels} from './outfitColors.js'
import {validPiercings,validPiercing,maxPiercings} from './piercings.js'
import {wristKinds,validWristwear,validWristPiece} from './wristwear.js'
import {validRing,validRings} from './rings.js'

export const necklaceDefaults=Object.freeze({
 enabled:true,surface:'shirt',length:65,width:4,clearance:2,metal:'#e6b660',roughness:.24,
 pendant:true,shape:'disc',size:18,position:0,stone:'#181822',bezel:'#e6b660',
 loopX:0,loopY:0,turn:0
})
export const dimensions={
 length:[42,75,.5],width:[2,8,.5],clearance:[0,10,.5],roughness:[.05,.85,.01],
 size:[10,34,1],position:[-30,30,1],loopX:[-50,50,1],loopY:[0,100,1],turn:[-180,180,1]
}
export const isGarment=f=>f.stage===3&&['glb','obj'].includes(f.type)&&['Top','Trousers','Footwear'].includes(f.kind)
export const layersOf=f=>outfitChannels({...f,enabled:true})
export const hiddenTop=f=>f.kind==='Top'&&['shirt','jacket'].every(k=>f.hiddenLayers?.includes(k))
export function toggleLayer(f,key){
 const layers=layersOf(f)
 if(!layers.includes(key))return f
 if(layers.length===1){
  const {wardrobeHidden,...piece}=f
  return f.enabled?{...piece,enabled:false,wardrobeHidden:true}:{...piece,enabled:true}
 }
 if(!f.enabled)return {...f,enabled:true,hiddenLayers:layers.filter(k=>k!==key)}
 const {hiddenLayers=[],...rest}=f
 const next=layers.filter(k=>hiddenLayers.includes(k)!==(k===key))
 return next.length?{...rest,hiddenLayers:next}:rest
}
export function surfaces(p){
 const top=p.files.find(f=>f.kind==='Top'&&f.enabled&&f.fitBody!==false&&!hiddenTop(f)&&isGarment(f))
 const layers=top?layersOf(top).filter(k=>!top.hiddenLayers?.includes(k)):['shirt']
 return [...layers,'skin']
}
export function validNecklace(n){
 return n&&typeof n==='object'&&!Array.isArray(n)&&
   typeof n.enabled==='boolean'&&typeof n.pendant==='boolean'&&
   ['shirt','skin','jacket'].includes(n.surface)&&['disc','oval','bar','import'].includes(n.shape)&&
   ['stone','bezel','metal'].every(k=>typeof n[k]==='string'&&/^#[a-f0-9]{6}$/i.test(n[k]))&&
   Object.entries(dimensions).every(([k,[lo,hi]])=>Number.isFinite(n[k])&&n[k]>=lo&&n[k]<=hi)&&
   (n.shape!=='import'||typeof n.pendantKey==='string'&&/^[a-f0-9-]{36}\.(glb|obj)$/.test(n.pendantKey))
}
// A hidden support temporarily falls back to skin. Keep the preferred layer
// in the project so revealing the garment restores contact automatically.
export function effectiveNecklace(p){
 if(p.source!=='brandon'||!p.necklace?.enabled)return null
 const n={...necklaceDefaults,...p.necklace}
 if(!validNecklace(n))return null
 if(!surfaces(p).includes(n.surface))n.surface='skin'
 return n
}
export function wardrobeItem(p,name,type='look',piece){
 const meta={id:crypto.randomUUID(),name:name.trim().slice(0,60),type,source:p.source}
 if(type==='ring'){
  if(p.source!=='brandon'||!validRing(piece))throw Error('Check the ring before saving.')
  return structuredClone({...meta,ring:piece})
 }
 if(wristKinds.includes(type)){
  if(p.source!=='brandon'||!validWristPiece(piece)||piece.kind!==type)throw Error('Check the '+type+' before saving.')
  return structuredClone({...meta,wristPiece:piece})
 }
 const piercings=type==='piercing'?[piece]:type==='look'?p.piercings||[]:[]
 const imported=new Set(piercings.filter(v=>v?.style==='import').map(v=>v.piercingKey))
 if(imported.size)meta.piercingFiles=p.files.filter(f=>f.kind==='Piercing'&&imported.has(f.key))
 if(type==='piercing'){
  if(!validPiercing(piece))throw Error('Check the piercing before saving.')
  return structuredClone({...meta,piercing:piece})
 }
 const necklace=p.necklace?{...p.necklace}:null
 const item={...meta,necklace}
 if(type==='look'){
  if(p.source==='brandon'){
   item.piercings=piercings
   item.wristwear=p.wristwear||[]
   item.rings=p.rings||[]
  }
  item.pieces=p.files.filter(f=>isGarment(f)&&(f.enabled||f.wardrobeHidden))
  item.shirt=p.shirt??null
 }
 if(necklace?.shape==='import')item.charm=p.files.find(f=>f.kind==='Pendant'&&f.key===necklace.pendantKey)
 return structuredClone(item)
}
// Store only the wardrobe subset. Preserve uploads, new file references,
// head, pose and every other current project field when a look is recalled.
export function applyItem(p,item){
 if(item.source!==p.source)throw Error('This look needs a compatible character.')
 if(item.type==='ring'){
  const ring=item.ring
  if(p.source!=='brandon'||!validRing(ring))throw Error('Check this saved ring.')
  const list=p.rings||[]
  const existing=list.find(r=>r.side===ring.side&&r.finger===ring.finger)
  const next={...structuredClone(ring),enabled:true,id:existing?.id??crypto.randomUUID()}
  return {rings:existing?list.map(r=>r===existing?next:r):[...list,next]}
 }
 if(wristKinds.includes(item.type)){
  const piece=item.wristPiece
  if(p.source!=='brandon'||!validWristPiece(piece)||piece.kind!==item.type)throw Error('Check this saved '+item.type+'.')
  // Replace only the corresponding slot. Keep its identity for selection
  // and undo, even if the saved variation belongs to a different project.
  const list=p.wristwear||[]
  const existing=list.find(w=>w.side===piece.side&&w.kind===piece.kind)
  const next={...structuredClone(piece),enabled:true,id:existing?.id??crypto.randomUUID()}
  return {wristwear:existing?list.map(w=>w===existing?next:w):[...list,next]}
 }
 const patch={}
 let files=p.files
 for(const file of item.piercingFiles||[]){
  if(file.kind==='Piercing'&&!files.some(f=>f.key===file.key))files=[...files,{...file,enabled:false}]
 }
 if(item.type==='piercing'){
  if(p.source!=='brandon'||!validPiercing(item.piercing))throw Error('Check this saved piercing.')
  if(p.piercings?.length>=maxPiercings)throw Error('Remove a piercing before adding another.')
  patch.piercings=[...p.piercings||[],{...structuredClone(item.piercing),enabled:true,id:crypto.randomUUID()}]
 }else patch.necklace=item.necklace?{...item.necklace}:null
 if(item.type==='look'){
  // A missing field in an older look leaves the corresponding jewelry alone.
  if(validPiercings(item.piercings))patch.piercings=structuredClone(item.piercings)
  if(p.source==='brandon'&&validWristwear(item.wristwear))patch.wristwear=structuredClone(item.wristwear)
  if(p.source==='brandon'&&validRings(item.rings))patch.rings=structuredClone(item.rings)
  const remaining=new Map(item.pieces.map(f=>[f.key,f]))
  files=files.map(f=>{
   if(!isGarment(f))return f
   const piece=remaining.get(f.key)
   remaining.delete(f.key)
   return piece|| (f.enabled?{...f,enabled:false}:f)
  }).concat([...remaining.values()])
  patch.shirt=item.shirt
 }
 if(item.charm&&!files.some(f=>f.key===item.charm.key))files=[...files,item.charm]
 if(files!==p.files)patch.files=files
 return patch
}
