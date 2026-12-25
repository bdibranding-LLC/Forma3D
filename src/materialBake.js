import {zlibSync} from 'fflate'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'
import {encodeRGB} from './skinPNG.js'
import {createSampler} from './pbrLibrary.js'
import {unwrap,paint} from './materialAtlas.js'

const types={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
const widths={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}
const inside=n=>Number.isSafeInteger(n)&&n>=0
const MAX_BYTES=200*1024*1024
const MAX_INDICES=300000

// Read only the attributes needed for ordinary static triangles. Strided
// input, byte offsets and normalized integer colours are common from Blender.
function attribute(doc,bin,id,allowed,type){
 const a=doc.accessors?.[id],view=doc.bufferViews?.[a?.bufferView]
 if(!a||!view||view.buffer!==0||view.extensions||a.sparse||a.extensions||
    !allowed.includes(a.componentType)||!type.includes(a.type)||!inside(a.count)||
    !a.count||a.count>MAX_INDICES)return null
 const ArrayType=types[a.componentType],unit=ArrayType.BYTES_PER_ELEMENT,k=widths[a.type]
 const offset=a.byteOffset??0,base=view.byteOffset??0,stride=view.byteStride??unit*k
 if(![offset,base,stride,view.byteLength].every(inside)||base+view.byteLength>bin.length||
    stride<unit*k||stride%unit||(base+offset)%unit||
    offset+(a.count-1)*stride+k*unit>view.byteLength)return null
 const raw=new ArrayType(bin.buffer,bin.byteOffset+base+offset,(a.count-1)*stride/unit+k)
 const scale=a.normalized?1/(2**(8*unit)-1):1
 if(k===1&&a.normalized)return null
 const data=[]
 for(let i=0;i<a.count;i++){
  const pos=i*stride/unit
  if(k===1)data.push(raw[pos])
  else{
   const value=[]
   for(let j=0;j<k;j++){
    const v=raw[pos+j]*scale
    if(!Number.isFinite(v))return null
    value.push(v)
   }
   data.push(value)
  }
 }
 return data
}

function readPart(doc,bin,p){
 const at=p.attributes
 if((p.mode??4)!==4||p.targets?.length||p.extensions||!at||
    Object.keys(at).some(k=>!['POSITION','NORMAL','TEXCOORD_0','TANGENT','COLOR_0'].includes(k)))return
 const points=attribute(doc,bin,at.POSITION,[5126],['VEC3'])
 if(!points)return
 const indices=p.indices==null?points.map((_,i)=>i):attribute(doc,bin,p.indices,[5121,5123,5125],['SCALAR'])
 if(!indices||indices.length%3||indices.some(i=>i>=points.length))return
 const normals=at.NORMAL==null?null:attribute(doc,bin,at.NORMAL,[5126],['VEC3'])
 const colors=at.COLOR_0==null?null:attribute(doc,bin,at.COLOR_0,[5121,5123,5126],['VEC3','VEC4'])
 if((at.NORMAL!=null&&normals?.length!==points.length)||(at.COLOR_0!=null&&colors?.length!==points.length))return
 return {p,points,indices,normals,colors}
}

// Append rather than reindexing existing views. Other primitives can share
// buffers, imagery or animation channels with these surfaces.
function output(doc,bin){
 const arrays=[bin]
 let length=bin.byteLength
 function append(data,target){
  const view=new Uint8Array(data.buffer,data.byteOffset,data.byteLength)
  const pad=(4-view.length%4)%4
  if(length+view.length+pad>MAX_BYTES)throw Error('The baked model exceeds 200 MB. Lower the texture size.')
  const id=doc.bufferViews.push({buffer:0,byteOffset:length,byteLength:view.length,target})-1
  arrays.push(view)
  if(pad)arrays.push(new Uint8Array(pad))
  length+=view.length+pad
  return id
 }
 function texture(data,size,name){
  const bufferView=append(encodeRGB(data,size,zlibSync))
  const source=(doc.images??=[]).push({name,bufferView,mimeType:'image/png'})-1
  return {index:(doc.textures??=[]).push({source,name})-1}
 }
 function accessor(data,type,bounds={}){
  const bufferView=append(data,type==='SCALAR'?34963:34962)
  return doc.accessors.push({bufferView,type,count:data.length/widths[type],
   componentType:type==='SCALAR'?5125:5126,...bounds})-1
 }
 function geometry({p,indices,points,normals,uv}){
  const expand=v=>{
   const out=new Float32Array(indices.length*3)
   for(let i=0;i<indices.length;i++)out.set(v[indices[i]],i*3)
   return out
  }
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(const i of indices)for(let k=0;k<3;k++){
   min[k]=Math.min(min[k],points[i][k]);max[k]=Math.max(max[k],points[i][k])
  }
  p.attributes={POSITION:accessor(expand(points),'VEC3',{min,max}),TEXCOORD_0:accessor(uv,'VEC2')}
  if(normals)p.attributes.NORMAL=accessor(expand(normals),'VEC3')
  // Omit obsolete tangents. Importers derive the tangent basis from the
  // new UVs and normals. Keep the original face order and winding.
  if(p.indices!=null)p.indices=accessor(Uint32Array.from({length:indices.length},(_,i)=>i),'SCALAR')
 }
 return {geometry,texture,finish(){
  const out=new Uint8Array(writeMotionGLB(doc,arrays,length))
  if(out.length>MAX_BYTES)throw Error('The baked model exceeds 200 MB. Lower the texture size.')
  return out
 }}
}

function scanColor(parts){
 let color=null,flat=true
 for(const {indices,colors} of parts)for(const i of indices){
  const value=colors?colors[i]:[1,1,1]
  color??=value
  if((color[3]??1)!==(value[3]??1))return null
  if(value.some(v=>v<0||v>1))return null
  for(let k=0;k<3;k++)if(value[k]!==color[k])flat=false
 }
 return {color,flat}
}

// Bake one set per material (not per instance). Skip the entire slot when
// one user depends on an unsupported attribute, skin, morph or texture.
export async function bakeMaterials(bytes,{library=[],size=2048,wear=1,signal,onMaterial}={}){
 signal?.throwIfAborted()
 if(!Number.isInteger(size)||size<32||size>4096||(size&(size-1))||!Number.isFinite(wear)||wear<0||wear>1)
  throw Error('Choose a power-of-two map size from 32 to 4096 and wear between 0 and 1.')
 const src=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes)
 if(src.length>MAX_BYTES)throw Error('Choose a GLB up to 200 MB.')
 const {json:doc,bin}=readMotionGLB(src.byteOffset||src.byteLength!==src.buffer.byteLength?Uint8Array.from(src).buffer:src.buffer)
 const groups=new Map()
 for(const mesh of doc.meshes??[])for(const p of mesh.primitives){
  const slot=p.material
  if(slot==null)continue
  if(!groups.has(slot))groups.set(slot,[])
  groups.get(slot).push(p)
 }
 const writer=output(doc,bin)
 let changed=false,pixels=16*1024*1024,remaining=MAX_INDICES*2,slots=groups.size
 for(const [slot,primitives] of groups){
  slots--
  signal?.throwIfAborted()
  const mat=doc.materials?.[slot],pbr=mat?.pbrMetallicRoughness??{}
  const name=mat?.name||'Material '+(slot+1)
  const skip=reason=>onMaterial?.({name,status:'skipped',reason})
  if(!mat||mat.extensions||doc.extensionsUsed?.includes('KHR_animation_pointer')){
   skip('material extensions');continue
  }
  if(pbr.baseColorTexture||pbr.metallicRoughnessTexture||mat.normalTexture||mat.occlusionTexture||mat.emissiveTexture){
   skip('already textured');continue
  }
  const factor=pbr.baseColorFactor??[1,1,1,1]
  const painted=primitives.some(p=>p.attributes?.COLOR_0!=null)
  const sampler=createSampler(name,library,{rawAlbedo:!painted&&factor.slice(0,3).every(v=>v===1)})
  if(!sampler&&!painted){
   skip('no colours or matching surface');continue
  }
  const count=primitives.reduce((n,p)=>n+(doc.accessors?.[p.indices??p.attributes?.POSITION]?.count??0),0)
  const vertices=primitives.reduce((n,p)=>n+(doc.accessors?.[p.attributes?.POSITION]?.count??0),0)
  if(Math.max(count,vertices)>Math.min(remaining,MAX_INDICES)){
   skip('triangle budget');continue
  }
  remaining-=Math.max(count,vertices)
  const parts=primitives.map(p=>readPart(doc,bin,p))
  if(parts.some(p=>!p)){skip('unsupported geometry');continue}
  const colors=scanColor(parts)
  if(!colors){skip('varying alpha or colour outside 0–1');continue}
  const {color,flat}=colors
  // Multiply sampled detail into the actual vertex colour before clamping
  // so a highlight can brighten a dark, constant tint. Alpha stays linear.
  const tint=factor.map((v,i)=>v*(i===3?(color[3]??1):flat&&!sampler?color[i]:1))
  if(flat&&!sampler){
   pbr.baseColorFactor=tint
   mat.pbrMetallicRoughness=pbr
   for(const {p} of parts)delete p.attributes.COLOR_0
   changed=true
   onMaterial?.({name,status:'factor'})
   continue
  }
  let limit=size
  // Reserve space for smaller slots towards the end of multi-material scenes.
  const reserve=Math.min(pixels/2,slots*Math.min(size,512)**2)
  while(limit>=32&&limit*limit>pixels-reserve)limit/=2
  const atlas=limit>=32&&unwrap(parts,limit)
  if(!atlas){skip('degenerate geometry or atlas capacity');continue}
  const n=atlas.size
  pixels-=n*n
  const bias=sampler&&!sampler.tile&&pbr.roughnessFactor!=null?pbr.roughnessFactor-sampler.roughness:0
  const maps=await paint(atlas,sampler,wear,bias,signal)
  signal?.throwIfAborted()
  pbr.baseColorFactor=tint
  pbr.baseColorTexture=writer.texture(maps.diffuse,n,name+' - Base color')
  if(sampler){
   mat.normalTexture=writer.texture(maps.normal,n,name+' - Normal')
   pbr.metallicRoughnessTexture=writer.texture(maps.surface,n,name+' - ORM')
   mat.occlusionTexture={...pbr.metallicRoughnessTexture}
   pbr.metallicFactor??=sampler.metallic
   pbr.roughnessFactor=1
  }
  mat.pbrMetallicRoughness=pbr
  for(const part of parts)writer.geometry(part)
  changed=true
  onMaterial?.({name,status:'baked',size:n,kind:sampler?.kind??null,scan:!!sampler?.tile})
 }
 return changed?writer.finish():src
}
