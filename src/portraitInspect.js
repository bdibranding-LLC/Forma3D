import {DataTexture,SRGBColorSpace,ShaderChunk,Vector4} from 'three'
import {addNodeEdit} from './nodeEdits.js'
import {portraitMapSize} from './bodyOptions.js'
import {mapTexture} from './portraitAtlas.js'

// A 4K crop covering the moving lips, nose, central cheeks and eye sockets.
// Leave the interactive atlas in place on the rest of the head. The texture
// worker always uses the exact same millimetre field and normal halo as Save.
export const inspectionRegion=Object.freeze({x:1120,y:1344,width:1856,height:2048})
const layers=[
 ['map_fragment','map','vMapUv','formaDetailColor','diffuse'],
 ['normal_fragment_maps','normalMap','vNormalMapUv','formaDetailNormal','normal'],
 ['roughnessmap_fragment','roughnessMap','vRoughnessMapUv','formaDetailFinish','surface']
]
const blend=`
uniform vec4 formaDetailBounds;
uniform float formaDetailReady;
uniform sampler2D formaDetailColor, formaDetailNormal, formaDetailFinish;
vec4 formaDetail(vec4 draft, sampler2D detailMap, vec2 uv){
 vec2 p = (uv - formaDetailBounds.xy) * formaDetailBounds.zw;
 vec2 edge = min(p, 1.0-p);
 float fade = smoothstep(.004, .055, min(edge.x, edge.y));
 return mix(draft, texture2D(detailMap, p), fade * formaDetailReady);
}
`

// Keep the authored UVs and the original draft maps on the material. These
// extra samplers are editor-only, even when a posed preview is being shown.
export function inspectionPreview(redraw,status){
 const {x,y,width,height}=inspectionRegion,n=portraitMapSize
 const uniforms={formaDetailBounds:{value:new Vector4(x/n,y/n,n/width,n/height)},formaDetailReady:{value:0}}
 for(const [,,,uniform] of layers)uniforms[uniform]={value:null}
 const prepared=new WeakSet()
 // The same blend for WebGPU. Until the detail maps arrive, each sampler reads
 // a one-pixel stand-in of the same kind (the colour one is sRGB, like the map).
 const standIn=srgb=>{
  const texture=new DataTexture(new Uint8Array([128,128,255,255]),1,1)
  if(srgb)texture.colorSpace=SRGBColorSpace
  texture.needsUpdate=true
  return texture
 }
 const blank={formaDetailColor:standIn(true),formaDetailNormal:standIn(false),formaDetailFinish:standIn(false)}
 // Every sampler node made so far, by uniform name. They are handed the new
 // maps directly: a node made before the maps arrived must not keep the stand-in.
 const samplers={formaDetailColor:new Set(),formaDetailNormal:new Set(),formaDetailFinish:new Set()}
 function show(name,texture){
  uniforms[name].value=texture
  for(const node of samplers[name])node.value=texture??blank[name]
 }
 const nodeEdit={stage:'map',sample(t,kind,texel,uv){
  const layer=layers.find(([,map])=>map===kind)
  if(!layer)return texel
  const name=layer[3],bounds=t.uniform(uniforms.formaDetailBounds.value)
  const p=uv.sub(bounds.xy).mul(bounds.zw),edge=t.min(p,p.oneMinus())
  const detail=t.texture(uniforms[name].value??blank[name],p)
  samplers[name].add(detail)
  const fade=t.smoothstep(.004,.055,t.min(edge.x,edge.y))
  return t.mix(texel,detail,fade.mul(t.reference('value','float',uniforms.formaDetailReady)))
 }}
 function prepare(material){
  if(!material||prepared.has(material))return
  const tag=material.userData
  if(!(tag?.formaAtlas||tag?.formaLipSurface)||!material.map)return
  const compile=material.onBeforeCompile,key=material.customProgramCacheKey()
  material.customProgramCacheKey=()=>key+'|portrait-closeup-v1'
  material.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer)
   Object.assign(shader.uniforms,uniforms)
   let source=blend+shader.fragmentShader
   for(const [chunk,map,uv,uniform] of layers){
    const lookup='texture2D( '+map+', '+uv+' )'
    const detail='formaDetail('+lookup+', '+uniform+', '+uv+')'
    source=source.replace('#include <'+chunk+'>',ShaderChunk[chunk].replaceAll(lookup,detail))
   }
   shader.fragmentShader=source
  }
  addNodeEdit(material,nodeEdit)
  material.needsUpdate=true
  prepared.add(material)
 }
 let pending,timer,current,base
 function clear(){
  clearTimeout(timer)
  pending?.terminate()
  current=base=pending=null
  uniforms.formaDetailReady.value=0
  for(const [,,,key] of layers){
   uniforms[key].value?.dispose()
   show(key,null)
  }
 }
 function bake(){
  try{
   const worker=pending=new Worker(new URL('./portraitTextureWorker.js',import.meta.url),{type:'module'})
   worker.onmessage=({data})=>{
    if(pending!==worker)return
    worker.terminate()
    pending=null
    for(const [,,,uniform,layer] of layers)
     show(uniform,mapTexture(data[layer],width,height,layer==='diffuse'))
    uniforms.formaDetailReady.value=1
    redraw()
    status('ready')
   }
   worker.onerror=()=>{
    if(pending===worker){clear();status('fallback')}
   }
   worker.postMessage({samples:current,region:inspectionRegion})
  }catch{clear();status('fallback')}
 }
 function update(model,samples){
  if(!samples){
   if(current){clear();status('')}
   return
  }
  model.traverse(o=>{
   if(!o.isMesh)return
   if(Array.isArray(o.material))o.material.forEach(prepare)
   else prepare(o.material)
  })
  if(samples===current&&base===samples.base)return
  clear()
  current=samples
  base=samples.base
  status('loading')
  timer=setTimeout(bake,235)
 }
 return {update,dispose:clear}
}

// Camera targets and the minimum half-frame in reference millimetres.
// Aim at the feature itself. Orbiting about the head centre loses the
// nose tip at high magnification, especially underneath and in profile.
export const faceViews={
 face:{y:1651,z:20,half:154,yaw:.16},
 front:{y:1630,z:102,half:52,yaw:0},
 side:{y:1630,z:92,half:52,yaw:1.51},
 base:{y:1620,z:105,half:39,yaw:.08,pitch:-.87},
 cheek:{x:26,y:1638,z:94,half:38,yaw:.56},
 eyes:{x:21,y:1659,z:94,half:42,yaw:.13},
 lips:{y:1596,z:95,half:39,yaw:.13}
}
