// Build one of the two attributed HSRD-100 LOD0 demos from the original
// OBJ and PNG. Sharp is an offline packing tool only, never an editor dependency.
// node tools/prepare_scan.mjs <extracted directory> <pose ID>
import {readFile,writeFile} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {createRequire} from 'node:module'
import assert from 'node:assert/strict'
import {BufferGeometry,BufferAttribute} from 'three'
import {writeMotionGLB} from '../src/motionGLB.js'
import {refineScan} from './scan_surface.mjs'
import {strandBuilder,scanLocks} from './scan_hair.mjs'
import {scanCurls} from './scan_curls.mjs'

const dir=resolve(process.argv[2]),id=process.argv[3]
const subjects={'HSR0015-Body-023':[.077,1.413],'HSR0042-Body-018':[.048,1.558]}
assert(Object.hasOwn(subjects,id))
const [center,chin]=subjects[id]
const sharp=createRequire(join(dir,'package.json'))('sharp')
sharp.cache(false)
const stem=join(dir,id)
const input=await readFile(stem+'.obj','utf8')
const points=new Float32Array(3*500100),uv=new Float32Array(2*800000)
const triangles=new Uint32Array(3*1000200),corners=new Uint32Array(triangles.length)
const N=16384,tile=128,pad=8
let n=0,k=0,l=0,minY=Infinity
for(const line of input.split('\n')){
 if(line.startsWith('v ')){
  const [,x,y,z]=line.split(' ',4)
  points[n++]=center-Number(x);points[n++]=Number(z);points[n++]=Number(y)
  minY=Math.min(minY,+z)
 }else if(line.startsWith('vt ')){
  const [,s,t]=line.split(' ',3)
  uv[k++]=s*N;uv[k++]=(1-t)*N
 }else if(line.startsWith('f ')){
  const indices=line.trim().split(/[ /]/)
  assert.equal(indices.length,7)
  for(let i=1;i<=5;i+=2){
   triangles[l]=Number(indices[i])-1
   corners[l++]=Number(indices[i+1])-1
  }
 }
}
assert(n<=points.length&&k<=uv.length&&l<=corners.length&&l>2999000&&Number.isFinite(minY))
for(let i=1;i<n;i+=3)points[i]-=minY
const {mask,roughness,shade}=refineScan(points.subarray(0,n),triangles.subarray(0,l),id.startsWith('HSR0015')?0:1)
let sole=Infinity
for(let i=1;i<n;i+=3)sole=Math.min(sole,points[i])
for(let i=1;i<n;i+=3)points[i]-=sole
// Compute normal vectors on welded 3D positions before splitting UV seams.
const mesh=new BufferGeometry()
mesh.setAttribute('position',new BufferAttribute(points.subarray(0,n),3))
mesh.setIndex(new BufferAttribute(triangles.subarray(0,l),1))
mesh.computeVertexNormals()
const normals=mesh.attributes.normal.array
mesh.computeBoundingBox()
console.log(id,l/3,'triangles',mesh.boundingBox)

// Allocate native-resolution texels for the head and neck. Keep a scaled
// version of the whole chart for the clothes. Each triangle uses a single
// rectangle with gutters so bilinear filtering stays inside its source.
const bins=new Map(),binForFace=new Uint32Array(l/3)
for(let i=0;i<l;i+=3){
 const a=3*triangles[i],b=3*triangles[i+1],c=3*triangles[i+2]
 if((points[a+1]+points[b+1]+points[c+1])/3<chin)continue
 if((points[a+2]+points[b+2]+points[c+2])/3<.019)continue
 const p=2*corners[i],q=2*corners[i+1],r=2*corners[i+2]
 const x=(uv[p]+uv[q]+uv[r])/3,y=(uv[p+1]+uv[q+1]+uv[r+1])/3
 const key=1+Math.floor(x/tile)+128*Math.floor(y/tile)
 let rect=bins.get(key)
 if(!rect){rect={key,x:N,y:N,r:0,b:0};bins.set(key,rect)}
 rect.x=Math.min(rect.x,uv[p],uv[q],uv[r])
 rect.y=Math.min(rect.y,uv[p+1],uv[q+1],uv[r+1])
 rect.r=Math.max(rect.r,uv[p],uv[q],uv[r])
 rect.b=Math.max(rect.b,uv[p+1],uv[q+1],uv[r+1])
 binForFace[i/3]=key
}
const boxes=[...bins.values()]
for(const rect of boxes){
 rect.x=Math.max(0,Math.floor(rect.x)-pad);rect.y=Math.max(0,Math.floor(rect.y)-pad)
 rect.w=Math.min(N,Math.ceil(rect.r)+pad)-rect.x
 rect.h=Math.min(N,Math.ceil(rect.b)+pad)-rect.y
}
boxes.sort((a,b)=>b.h-a.h||b.w-a.w)
const edge=8192
function pack(body){
 let x=body+2*pad,y=0,h=0
 for(const box of boxes){
  if(x+box.w>edge){y+=h;x=y<body+2*pad?body+2*pad:0;h=0}
  if(x+box.w>edge||y+box.h>edge)return false
  box.u=x;box.v=y;x+=box.w;h=Math.max(h,box.h)
 }
 return true
}
let body=5120
while(body>=2048&&!pack(body))body-=512
console.log('Head tiles',boxes.length,'area',boxes.reduce((s,b)=>s+b.w*b.h,0),'body atlas',body)
assert(body>=2048)
const src=await sharp(stem+'_u0_v0_diffuse.png',{limitInputPixels:N*N}).removeAlpha().raw().toBuffer({resolveWithObject:true})
assert.equal(src.info.width,N);assert.equal(src.info.height,N);assert.equal(src.info.channels,3)
const low=await sharp(src.data,{raw:{width:N,height:N,channels:3},limitInputPixels:N*N}).resize(body,body)
 .extend({top:pad,left:pad,right:pad,bottom:pad,extendWith:'copy'}).raw().toBuffer()
const out=Buffer.alloc(edge*edge*3)
function copy(data,width,x,y,u,v,w,h){
 for(let i=0;i<h;i++){
  const srcIndex=3*((i+y)*width+x)
  data.copy(out,3*((i+v)*edge+u),srcIndex,srcIndex+w*3)
 }
}
copy(low,body+pad*2,0,0,0,0,body+pad*2,body+pad*2)
for(const b of boxes)copy(src.data,N,b.x,b.y,b.u,b.v,b.w,b.h)
const jpeg=await sharp(out,{raw:{width:edge,height:edge,channels:3}}).jpeg({quality:96,chromaSubsampling:'4:4:4'}).toBuffer()
const hair=strandBuilder()
if(id.startsWith('HSR0015'))scanLocks(hair.strand)
else scanCurls(points.subarray(0,n),normals,triangles.subarray(0,l),hair.strand)
const indexes=new Map(),pos=new Float32Array(l*3),nor=new Float32Array(l*3),st=new Float32Array(l*2)
const skin=new Float32Array(l),gloss=new Float32Array(l),tint=new Uint8Array(l*4)
let count=0
for(let i=0;i<l;i++){
 const vi=triangles[i],ti=corners[i],chart=binForFace[Math.floor(i/3)]
 const key=(chart*800000+ti)*500100+vi
 let j=indexes.get(key)
 if(j===undefined){
  j=count++
  indexes.set(key,j)
  skin[j]=mask[vi]
  gloss[j]=roughness[vi]
  tint.fill(shade[vi],4*j,4*j+3)
  tint[4*j+3]=255
  for(let m=0;m<3;m++){pos[j*3+m]=points[vi*3+m];nor[j*3+m]=normals[vi*3+m]}
  const r=bins.get(chart),u=uv[ti*2],v=uv[ti*2+1]
  st[j*2]=(r?r.u+u-r.x:pad+u*body/N)/edge
  st[j*2+1]=(r?r.v+v-r.y:pad+v*body/N)/edge
 }
 triangles[i]=j
}
const data=[pos.subarray(0,count*3),nor.subarray(0,count*3),st.subarray(0,count*2),triangles.subarray(0,l),
 skin.subarray(0,count),gloss.subarray(0,count),tint.subarray(0,count*4),jpeg]
let length=0
const views=data.map(a=>{
 const byteOffset=length
 length+=a.byteLength
 return {buffer:0,byteOffset,byteLength:a.byteLength}
})
const credit='HSRD-100 (2025) by Digital Reality Lab, '+id+' LOD0. https://huggingface.co/datasets/digitalrealitylab/HSRD-100 · CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · Adapted for Forma3D. Reoriented, grounded, surface repaired, hair and shading added, atlas repacked and converted to GLB.'
const json={asset:{version:'2.0',copyright:credit},scene:0,scenes:[{nodes:[0]}],nodes:[{name:id,mesh:0}],
 meshes:[{name:id,primitives:[{indices:3,attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2,_FORMA_SKIN:4,_FORMA_ROUGHNESS:5,COLOR_0:6},material:0}]}],
 materials:[{name:'Captured surface',extras:{formaPortrait:'scan-v1'},pbrMetallicRoughness:{baseColorTexture:{index:0},metallicFactor:0,roughnessFactor:.69}}],
 images:[{bufferView:7,mimeType:'image/jpeg'}],textures:[{source:0}],buffers:[{byteLength:length}],bufferViews:views,
 accessors:[{bufferView:0,componentType:5126,type:'VEC3',count,min:mesh.boundingBox.min.toArray(),max:mesh.boundingBox.max.toArray()},
 {bufferView:1,componentType:5126,type:'VEC3',count},{bufferView:2,componentType:5126,type:'VEC2',count},
 {bufferView:3,componentType:5125,type:'SCALAR',count:l},
 ...[4,5].map(bufferView=>({bufferView,componentType:5126,type:'SCALAR',count})),
 {bufferView:6,componentType:5121,type:'VEC4',normalized:true,count}]}
hair.append(json,data)
length=json.buffers[0].byteLength
const padding=(4-length%4)%4
const bytes=data.map(a=>new Uint8Array(a.buffer,a.byteOffset,a.byteLength))
const glb=writeMotionGLB(json,[...bytes,new Uint8Array(padding)],length+padding)
await writeFile(stem+'.glb',new Uint8Array(glb))
console.log('Saved GLB',glb.byteLength,'vertices',count)
