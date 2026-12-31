import {BufferAttribute,BufferGeometry} from 'three'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'

// Rigging and facial retargeting only change geometry. Keep the generated
// PNGs byte-for-byte across both operations, even in a headless worker.
const lipSurface=m=>m.name==='Lips'&&m.extras?.formaLipSurface===1
const atlas=m=>m.name==='FaceSkin'&&m.extras?.formaAtlas===1||lipSurface(m)
const invalid='The Portrait texture set is incomplete. Generate a new Portrait body.'

// The first three PNGs are the shared atlas. Paint in 3D keeps that base
// for editing and appends a baked color image for each painted material.
// Three can reorder and clone materials when rigging, so carry the binding
// with the layer record only while its texture is detached.
function transferPaintMaps(json,count,{detach}){
 const used=new Set()
 for(const mat of json.materials){
  const paint=mat.extras?.formaPaint
  const pbr=mat.pbrMetallicRoughness
  if(!paint){
   if(detach&&pbr?.baseColorTexture&&(pbr.baseColorTexture.index!==0||!atlas(mat)))throw Error(invalid)
   continue
  }
  const ref=detach?pbr?.baseColorTexture:paint.bakedTexture
  const i=ref?.index
  if(paint.version!==1||!Array.isArray(paint.layers)||!paint.layers.length||
   (atlas(mat)?paint.base?.index!==0:paint.base!==null)||
   !Number.isInteger(i)||i<3||i>=count)throw Error(invalid)
  used.add(i)
  if(detach){
   paint.bakedTexture=ref
   delete pbr.baseColorTexture
  }else{
   (mat.pbrMetallicRoughness??={}).baseColorTexture=ref
   // Projected surfaces use the GLB default wrap, not the atlas clamp.
   if(!atlas(mat))delete json.textures[i].sampler
   delete paint.bakedTexture
  }
 }
 if(used.size!==count-3)throw Error(invalid)
}

// The face normal map is attached after export. Bake its tangent frame
// too, so the portable rig does not depend on the receiving viewer's
// tangent generator. Work only on the face range of the merged body.
function skinTangents(json,bin,part){
 const a=part.attributes
 const unpack=(id,width)=>{
  const acc=json.accessors[id],v=json.bufferViews[acc?.bufferView]
  const ArrayType={5121:Uint8Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}[acc?.componentType]
  if(!v||!ArrayType||acc.sparse||v.byteStride&&v.byteStride!==ArrayType.BYTES_PER_ELEMENT*width)return
  return new ArrayType(bin.buffer,bin.byteOffset+(v.byteOffset??0)+(acc.byteOffset??0),acc.count*width)
 }
 const positions=unpack(a.POSITION,3),normals=unpack(a.NORMAL,3),uv=unpack(a.TEXCOORD_0,2)
 const indices=unpack(part.indices,1)
 if(!indices?.length||!positions||!normals||!uv)return
 let lo=Infinity,hi=0
 for(const i of indices){lo=Math.min(lo,i);hi=Math.max(hi,i)}
 const g=new BufferGeometry()
 g.setIndex(new BufferAttribute(indices.map(i=>i-lo),1))
 for(const [name,data,size] of [['position',positions,3],['normal',normals,3],['uv',uv,2]]){
  g.setAttribute(name,new BufferAttribute(data.subarray(lo*size,(hi+1)*size),size))
 }
 g.computeTangents()
 const t=g.attributes.tangent
 const values=new Float32Array(4*positions.length/3)
 for(let i=0;i<values.length;i+=4){values[i]=1;values[i+3]=1}
 for(let i=0;i<t.count;i++){
  const x=t.getX(i),y=t.getY(i),z=t.getZ(i)
  if(x*x+y*y+z*z<.9||!Number.isFinite(x+y+z))continue
  const k=(lo+i)*4
  values[k]=x;values[k+1]=y;values[k+2]=z;values[k+3]=t.getW(i)
 }
 return new Uint8Array(values.buffer)
}

export function addSkinMaps(bytes,images){
 if(!images)return bytes
 const {json,bin}=readMotionGLB(bytes)
 if(json.images?.length||json.textures?.length||images.length<3)throw Error(invalid)
 const materials=json.materials.filter(atlas)
 if(!materials.length)throw Error(invalid)
 const arrays=[bin]
 let length=bin.length
 for(const mesh of json.meshes)for(const part of mesh.primitives){
  if(part.attributes.TANGENT!==undefined||!materials.includes(json.materials[part.material]))continue
  const frame=skinTangents(json,bin,part)
  if(!frame)continue
  const bufferView=json.bufferViews.push({buffer:0,byteOffset:length,byteLength:frame.byteLength,target:34962})-1
  part.attributes.TANGENT=json.accessors.push({bufferView,componentType:5126,type:'VEC4',count:frame.byteLength/16})-1
  arrays.push(frame)
  length+=frame.byteLength
 }
 json.images=images.map((png,i)=>{
  const bufferView=json.bufferViews.push({buffer:0,byteOffset:length,byteLength:png.length})-1
  const padding=new Uint8Array((4-png.length%4)%4)
  arrays.push(png,padding)
  length+=png.length+padding.length
  return {name:['BaseColor','Normal','Roughness'][i],bufferView,mimeType:'image/png'}
 })
 json.samplers=[{magFilter:9729,minFilter:9987,wrapS:33071,wrapT:33071}]
 json.textures=images.map((_,source)=>({source,sampler:0}))
 for(const mat of materials){
  mat.pbrMetallicRoughness={baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:1,metallicRoughnessTexture:{index:2}}
  mat.normalTexture={index:1}
  if(mat.extras?.formaNasalCavity===1)mat.occlusionTexture={index:2}
 }
 transferPaintMaps(json,images.length,{detach:false})
 return writeMotionGLB(json,arrays,length)
}

export function separateSkinMaps(bytes){
 const {json,bin}=readMotionGLB(bytes)
 const materials=json.materials?.filter(atlas)
 if(!materials?.length||!json.images?.length)return {geometry:bytes}
 if(json.images.length<3||json.textures?.length!==json.images.length)throw Error(invalid)
 transferPaintMaps(json,json.images.length,{detach:true})
 const images=json.images.map(({bufferView,mimeType,uri},i)=>{
  const view=json.bufferViews[bufferView]
  if(!Number.isInteger(bufferView)||!view||view.buffer!==0||uri!=null||mimeType!=='image/png'||json.textures[i]?.source!==i||
    !Number.isInteger(view.byteOffset)||!Number.isInteger(view.byteLength)||
    !(view.byteOffset>=0&&view.byteLength>8&&view.byteOffset+view.byteLength<=bin.length))throw Error(invalid)
  return bin.subarray(view.byteOffset,view.byteOffset+view.byteLength)
 })
 delete json.images;delete json.textures;delete json.samplers
 for(const mat of materials){
  delete mat.normalTexture
  if(mat.extras?.formaNasalCavity===1)delete mat.occlusionTexture
  mat.pbrMetallicRoughness={metallicFactor:0,roughnessFactor:1}
 }
 return {geometry:writeMotionGLB(json,[bin],bin.length),images}
}
