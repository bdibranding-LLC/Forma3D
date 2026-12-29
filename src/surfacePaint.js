import * as T from 'three'
import {createRenderer} from './gpuRenderer.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {MeshBVH,acceleratedRaycast} from 'three-mesh-bvh'
import {readMotionGLB,writeMotionGLB} from './motionGLB.js'
import {replaceMaterialTexture} from './objectMaterials.js'
import {disposeModel} from './sceneObjects.js'

const round=n=>+n.toFixed(5)
// Testing every triangle costs 21 ms per brush move at 500,000 triangles.
// The index leaves the geometry's own index untouched for saving.
export function indexHits(root,least=20000){
 root.traverse(node=>{
  const g=node.geometry
  if(!node.isMesh||node.isSkinnedMesh||node.isInstancedMesh||node.isBatchedMesh||g.boundsTree||g.morphAttributes.position||
   (g.index?.count??g.attributes.position?.count??0)<least*3)return
  g.boundsTree=new MeshBVH(g,{indirect:true})
  node.raycast=acceleratedRaycast
 })
}
const limit=16000
export const layer=n=>({name:'Layer '+n,opacity:1,visible:true,strokes:[]})
export function paintRecord(layers){
 const fail=()=>{throw Error('Use up to 8 layers and 16,000 brush samples per material.')}
 if(!Array.isArray(layers)||!layers.length||layers.length>8)fail()
 const range=(x,min,max)=>Number.isFinite(x)&&x>=min&&x<=max
 let n=0
 return layers.map(({name,opacity,visible,strokes})=>{
  if(typeof name!=='string'||name.length>40||typeof visible!=='boolean'||!range(opacity,0,1)||!Array.isArray(strokes))fail()
  return {name,opacity,visible,strokes:strokes.map(({color,radius,tool,text,points})=>{
   if(!['brush','airbrush','erase','letter','decal'].includes(tool)||!range(radius,1,160)||typeof color!=='string'||
      !/^#[0-9a-f]{6}$/i.test(color)||typeof text!=='string'||text.length>20||!Array.isArray(points)||
      !points.length||(n+=points.length)>limit||!points.every(p=>Array.isArray(p)&&p.length===2&&p.every(v=>range(v,0,1))))fail()
   return {color,radius,tool,text,points}
  })}
 })
}

// An optional cylindrical projection gives untextured GLB surfaces a UV set.
// Add an accessor without changing skinning, morph targets or material slots.
export function cylindrical(position){
 const bounds=new T.Box3().setFromBufferAttribute(position),c=bounds.getCenter(new T.Vector3())
 const span=bounds.max.y-bounds.min.y,depth=Math.max(.00001,bounds.max.z-bounds.min.z)
 const uv=new Float32Array(2*position.count)
 for(let i=0;i<position.count;i++){
  const x=position.getX(i),z=position.getZ(i)
  uv[2*i]=span<.00001?(x-bounds.min.x)/Math.max(.00001,bounds.max.x-bounds.min.x):.5+Math.atan2(x-c.x,z-c.z)/(2*Math.PI)
  uv[2*i+1]=span<.00001?(z-bounds.min.z)/depth:(bounds.max.y-position.getY(i))/span
 }
 return new T.BufferAttribute(uv,2)
}
async function unwrap(bytes,index,parser){
 const {json,bin}=readMotionGLB(bytes)
 const arrays=[bin],ids=new Map()
 let length=bin.length
 for(const mesh of json.meshes)for(const p of mesh.primitives){
  if(p.material!==index||p.attributes.TEXCOORD_0!=null)continue
  const key=p.attributes.POSITION
  if(!ids.has(key)){
   const uv=cylindrical(await parser.getDependency('accessor',key))
   const data=new Uint8Array(uv.array.buffer)
   const bufferView=json.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length,target:34962})-1
   ids.set(key,json.accessors.push({bufferView,componentType:5126,count:uv.count,type:'VEC2'})-1)
   arrays.push(data);length+=data.length
  }
  p.attributes.TEXCOORD_0=ids.get(key)
 }
 return arrays.length>1?writeMotionGLB(json,arrays,length):bytes
}
function sheet(w,h){
 const c=document.createElement('canvas')
 c.width=w;c.height=h
 return c.getContext('2d')
}
function stamp(ctx,stroke,[u,v],decals){
 const {width,height}=ctx.canvas
 const x=u*width,y=v*height,r=stroke.radius*Math.max(width,height)/1024
 ctx.globalCompositeOperation=stroke.tool==='erase'?'destination-out':'source-over'
 ctx.fillStyle=stroke.color
 if(stroke.tool==='decal'){
  const icon=decals[Number(stroke.text)]
  if(!icon?.canvas)return
  const {width:w,height:h}=icon.canvas,k=2*r/Math.max(w,h)
  ctx.drawImage(icon.canvas,x-w*k/2,y-h*k/2,w*k,h*k)
  return
 }
 if(stroke.tool==='letter'){
  ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='bold '+(r*2)+'px sans-serif'
  ctx.fillText(stroke.text,x,y)
  return
 }
 if(stroke.tool==='airbrush'){
  const g=ctx.createRadialGradient(x,y,0,x,y,r)
  g.addColorStop(0,stroke.color+'70');g.addColorStop(1,stroke.color+'00')
  ctx.fillStyle=g
 }
 ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill()
}
function clear(ctx){ctx.clearRect(0,0,ctx.canvas.width,ctx.canvas.height)}
const same=(a,b)=>a.color===b.color&&a.radius===b.radius&&a.tool===b.tool&&a.text===b.text
// True when `strokes` only adds to what a layer sheet already holds: the
// same strokes in order, with new points on the last one or new strokes after.
export function continues(done,strokes){
 if(done.length>strokes.length)return false
 return done.every((seen,k)=>{
  const {points}=strokes[k]
  if(!same(seen,strokes[k])||points.length<seen.points.length)return false
  if(k<done.length-1&&points.length!==seen.points.length)return false
  return seen.points.every((point,j)=>point===points[j])
 })
}
// Stamps the points a sheet does not hold yet and records them.
export function extend(done,strokes,draw){
 for(let k=Math.max(0,done.length-1);k<strokes.length;k++){
  const stroke=strokes[k],{color,radius,tool,text}=stroke
  const seen=done[k]??={color,radius,tool,text,points:[]}
  for(let j=seen.points.length;j<stroke.points.length;j++){
   draw(stroke,stroke.points[j])
   seen.points.push(stroke.points[j])
  }
 }
}
// With `webgpu` the view is drawn with WebGPU when the computer supports it.
export async function paintStudio(canvas,bytes,signal,{webgpu=false}={}){
 const {json}=readMotionGLB(bytes)
 const manager=new T.LoadingManager()
 manager.setURLModifier(uri=>{
  if(!/^(blob:|data:)/i.test(uri))throw Error('Use a self-contained GLB.')
  return uri
 })
 const gltf=await new GLTFLoader(manager).parseAsync(bytes,'')
 const root=gltf.scene,slots=new Map()
 root.traverse(node=>{
  if(!node.isMesh||Array.isArray(node.material))return
  const i=gltf.parser.associations.get(node.material)?.materials
  if(i==null||!json.materials?.[i])return
  if(!slots.has(i))slots.set(i,{i,name:json.materials[i].name||'Material '+(i+1),parts:[]})
  slots.get(i).parts.push(node)
 })
 if(signal.aborted||!slots.size){disposeModel(root);throw Error('Choose a GLB with a named or indexed material.')}
 const scene=new T.Scene(),camera=new T.PerspectiveCamera(36,1,.001,5000)
 const {renderer}=await createRenderer({webgpu,canvas,antialias:true})
 if(signal.aborted){renderer.dispose();renderer.forceContextLoss?.();disposeModel(root);signal.throwIfAborted()}
 renderer.setPixelRatio(Math.min(2,devicePixelRatio))
 scene.background=new T.Color(0x161922)
 scene.add(root,new T.HemisphereLight(0xffffff,0xc6c2df,1.85))
 const sun=new T.DirectionalLight(0xfff0da,2.1)
 sun.position.set(2,3,4);scene.add(sun)
 const controls=new OrbitControls(camera,canvas)
 const draw=()=>renderer.render(scene,camera)
 controls.addEventListener('change',draw)
 const box=new T.Box3().setFromObject(root),size=box.getSize(new T.Vector3()).length()||1
 box.getCenter(controls.target)
 camera.position.copy(controls.target).add(new T.Vector3(0,size*.03,size*1.62))
 camera.near=size/5000;camera.far=size*80
 controls.update()
 const observer=new ResizeObserver(()=>{
  const {clientWidth:w,clientHeight:h}=canvas
  if(!w||!h)return
  camera.aspect=w/h;camera.updateProjectionMatrix()
  renderer.setSize(w,h,false);draw()
 })
 observer.observe(canvas)
 const ray=new T.Raycaster(),pos=new T.Vector2()
 ray.firstHitOnly=true;indexHits(root)
 let selected,queued
 function prepareDecal(image){
  const ratio=Math.min(1,384/Math.max(image.width,image.height))
  const ctx=sheet(Math.max(1,Math.round(image.width*ratio)),Math.max(1,Math.round(image.height*ratio)))
  ctx.drawImage(image,0,0,ctx.canvas.width,ctx.canvas.height)
  return {canvas:ctx.canvas,url:ctx.canvas.toDataURL('image/png')}
 }
 async function decal(file){
  if(!file||!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024**2)throw Error('Choose a PNG, JPEG or WebP under 10 MB.')
  const image=await createImageBitmap(file)
  try{
   signal.throwIfAborted()
   const asset=prepareDecal(image)
   const index=selected.decals.findIndex(i=>i.url===asset.url)
   if(index!==-1)return String(index)
   if(selected.decals.length>=4)throw Error('Use up to four decals per material.')
   return String(selected.decals.push(asset)-1)
  }finally{image.close()}
 }
 function release(){
  cancelAnimationFrame(queued)
  if(!selected)return
  for(const [m,old] of selected.originals){m.map=old.map;m.color.copy(old.color);m.needsUpdate=true}
  selected.texture.dispose()
  selected=null
 }
 async function select(index){
  release()
  const slot=slots.get(index),material=json.materials[index],pbr=material.pbrMetallicRoughness??{}
  const old=material.extras?.formaPaint
  const saved=old?.version===1?old:null
  const layers=saved?paintRecord(saved.layers):[layer(1)]
  const decals=[]
  for(const url of (Array.isArray(saved?.decals)?saved.decals.slice(0,4):[])){
   if(typeof url!=='string'||!url.startsWith('data:image/png;base64,')||url.length>900000)throw Error('Invalid embedded paint decal.')
   const raw=Uint8Array.from(atob(url.slice(22)),c=>c.charCodeAt(0))
   const view=new DataView(raw.buffer)
   if(view.getUint32(16)>384||view.getUint32(20)>384)throw Error('Invalid decal size.')
   const bitmap=await createImageBitmap(new Blob([raw],{type:'image/png'}))
   try{decals.push(prepareDecal(bitmap))}finally{bitmap.close()}
  }
  const original=saved?saved.base:pbr.baseColorTexture??null
  const tint=saved?saved.tint:pbr.baseColorFactor??[1,1,1,1]
  if(!Array.isArray(tint)||tint.length!==4||!tint.every(Number.isFinite))throw Error('Invalid base color.')
  const map=slot.parts[0].material.map
  const base=original?await gltf.parser.getDependency('texture',original.index):null
  signal.throwIfAborted()
  const image=base?.image,w=image?.width??1024,h=image?.height??1024
  const ratio=Math.min(2048/Math.max(w,h),Math.max(1,1024/Math.max(w,h)))
  const W=Math.max(1,Math.round(w*ratio)),H=Math.max(1,Math.round(h*ratio))
  const source=sheet(W,H),out=sheet(W,H)
  const color=new T.Color().fromArray(tint).getStyle()
  if(image){
   source.drawImage(image,0,0,W,H)
   source.globalCompositeOperation='multiply'
   source.fillStyle=color;source.fillRect(0,0,W,H)
   source.globalCompositeOperation='destination-in'
   source.drawImage(image,0,0,W,H)
  }else{source.fillStyle=color;source.fillRect(0,0,W,H)}
  const texture=new T.CanvasTexture(out.canvas)
  texture.colorSpace=T.SRGBColorSpace;texture.flipY=false
  if(map){
   for(const k of ['wrapS','wrapT','rotation','channel'])texture[k]=map[k]
   for(const k of ['offset','center','repeat'])texture[k].copy(map[k])
  }
  texture.updateMatrix()
  const originals=new Map()
  selected={slot,originals,source,out,texture,original,tint,decals,sheets:[]}
  let projected=false
  for(const mesh of slot.parts){
   const m=mesh.material
   if(!mesh.geometry.attributes.uv){
    if(map?.channel)throw Error('Choose a material with primary UVs.')
    mesh.geometry=mesh.geometry.clone()
    mesh.geometry.setAttribute('uv',cylindrical(mesh.geometry.attributes.position))
    projected=true
   }
   if(!originals.has(m))originals.set(m,{map:m.map,color:m.color.clone()})
   m.color.set(0xffffff);m.map=texture;m.needsUpdate=true
  }
  repaint(layers)
  return {layers,projected,width:W,height:H}
 }
 function preview(layers){
  cancelAnimationFrame(queued)
  queued=requestAnimationFrame(()=>repaint(layers))
 }
 function repaint(layers){
  cancelAnimationFrame(queued)
  if(!selected)return
  const {out,source,texture,sheets,decals}=selected
  clear(out);out.globalAlpha=1;out.drawImage(source.canvas,0,0)
  layers.forEach((layer,i)=>{
   if(!layer.visible||!layer.strokes.length)return
   // Each layer keeps its own sheet, so a brush move stamps only the new
   // points. Anything else, such as undo or a removed layer, replays it.
   const kept=sheets[i]??={ctx:sheet(out.canvas.width,out.canvas.height),done:[]}
   if(!continues(kept.done,layer.strokes)){clear(kept.ctx);kept.done=[]}
   extend(kept.done,layer.strokes,(stroke,point)=>stamp(kept.ctx,stroke,point,decals))
   out.globalAlpha=layer.opacity;out.drawImage(kept.ctx.canvas,0,0)
  })
  texture.needsUpdate=true;draw()
 }
 function hit(x,y){
  if(!selected)return
  const rect=canvas.getBoundingClientRect()
  pos.set(2*(x-rect.left)/rect.width-1,1-2*(y-rect.top)/rect.height)
  ray.setFromCamera(pos,camera)
  const intersection=ray.intersectObject(root,true)[0]
  if(!intersection||!selected.slot.parts.includes(intersection.object))return
  const uv=selected.texture.channel?intersection.uv1:intersection.uv
  if(!uv)return
  selected.texture.transformUv(uv)
  return [round(uv.x),round(uv.y)]
 }
 async function encode(layers){
  const {out,slot,original,tint}=selected
  const saved=paintRecord(layers)
  const decals=[],used=new Map()
  for(const {strokes} of saved)for(const stroke of strokes)if(stroke.tool==='decal'){
   const id=stroke.text
   if(!used.has(id))used.set(id,String(decals.push(selected.decals[Number(id)].url)-1))
   stroke.text=used.get(id)
  }
  const blob=await new Promise(resolve=>out.canvas.toBlob(resolve,'image/png'))
  if(!blob)throw Error('Unable to encode this texture.')
  const {json,bin}=readMotionGLB(await unwrap(bytes,slot.i,gltf.parser))
  const mat=json.materials[slot.i]
  mat.extras={...mat.extras,formaPaint:{version:1,layers:saved,base:original,tint,...(decals.length?{decals}:{})}}
  const pbr=mat.pbrMetallicRoughness??={}
  pbr.baseColorFactor=[1,1,1,tint[3]]
  return replaceMaterialTexture(writeMotionGLB(json,[bin],bin.length),slot.i,new Uint8Array(await blob.arrayBuffer()),'image/png')
 }
 return {select,slots:[...slots.values()].map(({i,name})=>({i,name})),hit,repaint,preview,decal,encode,
  orbit(enabled){controls.enableRotate=enabled;controls.mouseButtons.LEFT=enabled?T.MOUSE.ROTATE:null},
  dispose(){observer.disconnect();controls.dispose();release();disposeModel(root);renderer.dispose();renderer.forceContextLoss?.()}}
}
