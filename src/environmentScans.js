import {RepeatWrapping,Texture,SRGBColorSpace} from 'three'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'
import {scanBytes,scanKind} from './scanLibrary.js'

const channels={map:'color',normalMap:'normal',roughnessMap:'roughness'}
export async function previewScans(group,active){
 const materials=new Map()
 group.traverse(mesh=>{
  const kind=scanKind(mesh.name)
  if(!mesh.isMesh||!kind)return
  if(!materials.has(kind))materials.set(kind,[])
  materials.get(kind).push(mesh.material)
 })
 for(const [kind,list] of materials){
  const loaded=[]
  try{
   for(const [key,map] of Object.entries(channels)){
    const bytes=await scanBytes(kind,map)
    if(!active())return
    const image=await createImageBitmap(new Blob([bytes],{type:'image/jpeg'}),{colorSpaceConversion:'none'})
    const texture=new Texture(image)
    texture.wrapS=texture.wrapT=RepeatWrapping
    texture.flipY=false
    texture.anisotropy=4
    if(key==='map')texture.colorSpace=SRGBColorSpace
    texture.needsUpdate=true
    loaded.push([key,texture])
    if(!active())return
   }
   for(const m of list){
    Object.assign(m,Object.fromEntries(loaded))
    m.roughness=1
    m.needsUpdate=true
   }
   loaded.length=0
  }finally{
   for(const [,texture] of loaded){texture.image.close();texture.dispose()}
  }
 }
}
export function disposeScans(group){
 const textures=new Set()
 group.traverse(m=>{for(const key of Object.keys(channels))if(m.material?.[key])textures.add(m.material[key])})
 for(const t of textures){t.image?.close?.();t.dispose()}
}

// Preserve the source JPEGs. The binary path is shared with Node export
// workers, which have neither an image canvas nor a GPU.
export async function scanGLB(bytes){
 const {json,bin}=readMotionGLB(bytes)
 const payload=[bin],cache=new Map()
 let offset=bin.length
 json.images=[];json.textures=[]
 async function image(kind,map){
  const id=kind+map
  if(!cache.has(id)){
   const data=await scanBytes(kind,map)
   const bufferView=json.bufferViews.push({buffer:0,byteOffset:offset,byteLength:data.length})-1
   const source=json.images.push({name:id,mimeType:'image/jpeg',bufferView})-1
   const padding=new Uint8Array((4-data.length%4)%4)
   payload.push(data,padding)
   offset+=data.length+padding.length
   cache.set(id,{index:json.textures.push({source})-1})
  }
  return cache.get(id)
 }
 for(const mat of json.materials){
  const kind=scanKind(mat.name)
  if(!kind)continue
  const p=mat.pbrMetallicRoughness
  p.baseColorTexture=await image(kind,'color')
  p.roughnessFactor=1
  p.metallicRoughnessTexture=await image(kind,'roughness')
  mat.normalTexture=await image(kind,'normal')
  mat.occlusionTexture=await image(kind,'ao')
 }
 return new Uint8Array(writeMotionGLB(json,payload,offset))
}
