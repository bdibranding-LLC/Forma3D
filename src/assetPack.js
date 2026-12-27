// A pack is one file of reusable building blocks: hair and pose presets
// (settings only), garments (settings plus the model) and material tiles.
// No paths, account details or project history travel in it.
import {validHairline,isAdjusted,originalLine} from './hairline.js'
import {isBeardStyle} from './beardStyles.js'
import {handSettings} from './slatePoses.js'
import {designRecord} from './garmentOptions.js'
import {validPlacement} from './sceneModel.js'
import {decodeTile,maxTileBytes} from './localTiles.js'

export const packExtension='.forma3dpack'
export const packSchema='forma3d/pack/1'
export const packKinds=['hair','pose','garment','material']
export const packLimit=256*1024**2,packFileLimit=200*1024**2,packItems=200,presetLimit=100
const magic=new TextEncoder().encode('FORMA3DPACK\n'),head=magic.length+4,manifestLimit=1024**2
const garmentKinds=['Top','Trousers','Footwear'],channels=['pants','shirt','jacket','shoes']
const hex=c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c)
const plain=v=>!!v&&typeof v==='object'&&!Array.isArray(v)
export const packLabel=name=>typeof name==='string'&&!!name.trim()&&name.length<=80&&!/[\\/\x00-\x1F]/.test(name)
function demand(ok,message='This pack has an item Forma3D cannot read.'){
 if(!ok)throw Error(message)
}

// Hair is stored by its library name, so the strands themselves stay with
// whoever installed that library.
export function hairData(value){
 demand(plain(value))
 const {hair,hairColor=null,hairline,hairFit,beard,mustache,beardColor}=value
 demand(typeof hair==='string'?/^[a-f0-9]{16}$/.test(hair):[1,2,3,4].includes(hair))
 demand(hairColor===null||hex(hairColor))
 const next={hair,hairColor:hairColor?.toLowerCase()??null}
 if(hairline!=null){
  demand(validHairline(hairline))
  if(isAdjusted(hairline))next.hairline={...originalLine,...hairline}
 }
 if(hairFit!=null){
  demand(typeof hair==='string'&&plain(hairFit)&&validPlacement(hairFit))
  next.hairFit={position:[...hairFit.position],rotation:[...hairFit.rotation],scale:hairFit.scale}
 }
 if(beard!==undefined){demand(isBeardStyle(beard));next.beard=beard}
 if(mustache!==undefined){demand(typeof mustache==='boolean');next.mustache=mustache}
 if(beardColor!=null){demand(hex(beardColor));next.beardColor=beardColor.toLowerCase()}
 return next
}
export function hairFrom(project){
 const template=project.source==='brandon',{hair}=project
 if(!hair)return null
 return hairData({hair,hairColor:project.hairColor??null,hairline:project.hairlines?.[hair],
  ...(template?{beard:project.beard,mustache:project.mustache,beardColor:project.beardColor}:
   project.hairFit?{hairFit:project.hairFit}:{})})
}
// Returns the project changes, or throws with a reason the user can act on.
export function applyHair(project,value,roots){
 const data=hairData(value),template=project.source==='brandon'
 demand(!project.mode||project.mode==='character','Open a character to use a hair preset.')
 if(typeof data.hair==='string')demand(roots?.has?.(data.hair)||roots?.includes?.(data.hair),'This hairstyle is not in your hair library.')
 else demand(template,'This hairstyle needs the studio character.')
 const hairlines={...project.hairlines}
 if(data.hairline)hairlines[data.hair]=data.hairline
 else delete hairlines[data.hair]
 const patch={hair:data.hair,hairColor:data.hairColor,hairlines,active:null}
 if(!template)patch.hairFit=data.hairFit??null
 else for(const key of ['beard','mustache','beardColor'])if(data[key]!==undefined)patch[key]=data[key]
 return patch
}

// A pose is the hand and arm settings of one or both sides.
export function poseData(value){
 const hands=handSettings(value)
 demand(hands&&Object.keys(hands).length>0)
 return hands
}

export function garmentData(value){
 demand(plain(value)&&garmentKinds.includes(value.kind)&&['glb','obj'].includes(value.type)&&validPlacement(value))
 const next={kind:value.kind,type:value.type,position:[...value.position],rotation:[...value.rotation],scale:value.scale}
 if(value.design!=null){
  demand(value.kind!=='Footwear')
  try{next.design=designRecord(value.design)}catch{demand(false)}
 }
 if(value.outfitColors!=null){
  demand(plain(value.outfitColors)&&Object.entries(value.outfitColors).every(([key,c])=>channels.includes(key)&&hex(c)))
  next.outfitColors={...value.outfitColors}
 }
 if(value.hiddenLayers!=null){
  demand(Array.isArray(value.hiddenLayers)&&value.hiddenLayers.every(k=>['shirt','jacket'].includes(k)))
  next.hiddenLayers=[...new Set(value.hiddenLayers)]
 }
 return next
}
function checkBytes(kind,data,bytes){
 if(kind==='material'){
  demand(bytes&&bytes.length<=maxTileBytes)
  decodeTile(bytes)
 }else if(kind==='garment'){
  demand(bytes?.length>12&&bytes.length<=packFileLimit)
  if(data.type==='glb')demand(new TextDecoder().decode(bytes.subarray(0,4))==='glTF')
 }else demand(!bytes)
}
function checkItem({kind,name,data,bytes}){
 demand(packKinds.includes(kind)&&packLabel(name))
 const clean=kind==='hair'?hairData(data):kind==='pose'?poseData(data):kind==='garment'?garmentData(data):undefined
 if(kind==='material')demand(data===undefined)
 checkBytes(kind,clean,bytes)
 return {kind,name:name.trim(),...(clean?{data:clean}:{})}
}
async function sha256(bytes){
 const hash=new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))
 return Array.from(hash,b=>b.toString(16).padStart(2,'0')).join('')
}

export async function encodePack({name,items}){
 demand(packLabel(name),'Name the pack.')
 demand(Array.isArray(items)&&items.length>0&&items.length<=packItems,'Choose between 1 and 200 items.')
 const files=[],list=[]
 for(const item of items){
  const entry=checkItem(item)
  if(item.bytes){
   entry.file={bytes:item.bytes.length,sha256:await sha256(item.bytes)}
   files.push(item.bytes)
  }
  list.push(entry)
 }
 const manifest=new TextEncoder().encode(JSON.stringify({schema:packSchema,name:name.trim(),items:list}))
 demand(manifest.length<=manifestLimit,'This pack lists too much. Choose fewer items.')
 const size=new Uint8Array(4)
 new DataView(size.buffer).setUint32(0,manifest.length,true)
 const blob=new Blob([magic,size,manifest,...files],{type:'application/octet-stream'})
 demand(blob.size<=packLimit,'A pack can hold up to 256 MB. Choose fewer items.')
 return blob
}

// Everything is checked before anything is handed to the editor.
export async function decodePack(blob){
 const bad='Choose a Forma3D pack file.'
 demand(blob?.size>head&&blob.size<=packLimit,blob?.size>packLimit?'This pack is over 256 MB.':bad)
 const start=new Uint8Array(await blob.slice(0,head).arrayBuffer())
 demand(magic.every((b,i)=>start[i]===b),bad)
 const length=new DataView(start.buffer).getUint32(magic.length,true)
 demand(length>0&&length<=manifestLimit&&head+length<=blob.size,bad)
 let manifest
 try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await blob.slice(head,head+length).arrayBuffer()))}
 catch{demand(false,bad)}
 demand(plain(manifest)&&typeof manifest.schema==='string'&&manifest.schema.startsWith('forma3d/pack/'),bad)
 demand(manifest.schema===packSchema,'This pack was made by a newer Forma3D. Update Forma3D to open it.')
 demand(packLabel(manifest.name)&&Array.isArray(manifest.items)&&manifest.items.length>0&&manifest.items.length<=packItems)
 let offset=head+length
 const items=[]
 for(const entry of manifest.items){
  demand(plain(entry))
  let bytes
  if(entry.file!==undefined){
   const size=entry.file?.bytes
   demand(Number.isSafeInteger(size)&&size>0&&size<=packFileLimit&&offset+size<=blob.size&&typeof entry.file.sha256==='string')
   bytes=new Uint8Array(await blob.slice(offset,offset+size).arrayBuffer())
   demand(await sha256(bytes)===entry.file.sha256,'This pack is damaged. Ask for a fresh copy.')
   offset+=size
  }
  items.push({...checkItem({...entry,bytes}),...(bytes?{bytes}:{})})
 }
 demand(offset===blob.size,'This pack is damaged. Ask for a fresh copy.')
 return {name:manifest.name.trim(),items}
}

// Saved hair and pose presets live beside the projects in the workspace.
export function presetList(db){
 const out=[]
 for(const item of Array.isArray(db?.presets)?db.presets:[]){
  try{
   if(typeof item?.id!=='string'||!['hair','pose'].includes(item.kind))continue
   out.push({id:item.id,...checkItem({kind:item.kind,name:item.name,data:item.data})})
  }catch{}
 }
 return out
}
export function addPreset(db,kind,name,data,id=crypto.randomUUID()){
 demand(['hair','pose'].includes(kind))
 const entry={id,...checkItem({kind,name,data})},list=presetList(db)
 const same=list.find(p=>p.kind===kind&&p.name.toLowerCase()===entry.name.toLowerCase())
 demand(same||list.filter(p=>p.kind===kind).length<presetLimit,'You have 100 presets of this kind. Remove one first.')
 // Saving under a name that exists replaces that preset.
 return {...db,presets:same?list.map(p=>p===same?{...entry,id:same.id}:p):[...list,entry]}
}
export function removePreset(db,id){
 const presets=presetList(db).filter(p=>p.id!==id)
 const {presets:old,...rest}=db
 return presets.length?{...rest,presets}:rest
}
export const packFileName=name=>name.trim().replace(/[^\w .()-]+/g,'').trim().replace(/\s+/g,'-').slice(0,60)||'pack'
