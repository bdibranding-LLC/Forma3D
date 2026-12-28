// Builds the WebGPU material for a studio material from the edits listed in
// nodeEdits.js. Loaded only when WebGPU is in use.
import {MeshStandardNodeMaterial,MeshPhysicalNodeMaterial,MeshBasicNodeMaterial,LineBasicNodeMaterial,ShadowNodeMaterial} from 'three/webgpu'
import * as t from 'three/tsl'
import {nodeEdits,nodeVersion,stages,linkNodeMaterial} from './nodeEdits.js'
import {AgXToneMapping} from 'three'
import {undoAgx} from './screenNodes.js'

// Editor overlays (move handles, selection boxes, the floor grid) are drawn
// with tone mapping off in WebGL. Three's WebGPU renderer tone-maps the whole
// frame, so their colours are prepared to come out of it unchanged. `shown`
// takes the colour as WebGL would write it before its sRGB curve.
// A view with no tone mapping (the Motion view) needs nothing undone.
const shown=color=>t.Fn((_,builder)=>builder.renderer.toneMapping===AgXToneMapping?undoAgx(color,t.toneMappingExposure):t.vec3(color))()
export const isOverlay=source=>source.toneMapped===false&&!!(source.isMeshBasicMaterial||source.isLineBasicMaterial)

// `shadow` is the shadow of the light that casts one, when there is one.
export function nodeMaterial(source,mesh,{shadow}={}){
 if(nodeVersion(source)||isOverlay(source))return build(source,mesh)
 const material=build(source,mesh)
 // WebGL pushes a surface along its plain vertex normal before the shadow
 // test (the light's normalBias). Three's WebGPU path pushes along the shaded
 // normal, which is turned round on the back of a two-sided surface: the beard
 // then loses the shadow of the head beneath it. Push the WebGL way.
 if(shadow)material.receivedShadowPositionNode=t.positionWorld.add(
  t.normalWorldGeometry.sub(t.normalWorld).mul(t.reference('normalBias','float',shadow)))
 return material
}

function build(source,mesh){
 const version=nodeVersion(source)
 if(version){
  const material=version.build({t,MeshBasicNodeMaterial,LineBasicNodeMaterial,ShadowNodeMaterial,shown},mesh)
  material.name=source.name
  linkNodeMaterial(material,source)
  return material
 }
 if(isOverlay(source)){
  const material=source.isLineBasicMaterial?new LineBasicNodeMaterial():new MeshBasicNodeMaterial()
  material.copy(source)
  material.name=source.name
  material.outputNode=t.vec4(shown(t.output.rgb),t.output.a)
  linkNodeMaterial(material,source)
  return material
 }
 const list=nodeEdits(source)
 const material=source.isMeshPhysicalMaterial?new MeshPhysicalNodeMaterial():new MeshStandardNodeMaterial()
 material.copy(source)
 material.name=source.name
 linkNodeMaterial(material,source)
 if(!list.length)return material
 const shared=new Map(list.map(edit=>[edit,{}]))
 const has=part=>list.some(edit=>edit[part])
 // A later onBeforeCompile wrapper inserts its code ahead of the earlier
 // ones in the same shader chunk, so within a stage the newest edit runs
 // first. 'surface' edits sit in a later chunk and always run after the rest.
 const newestFirst=[...list].reverse()
 const early=newestFirst.filter(edit=>edit.stage!=='surface'),late=newestFirst.filter(edit=>edit.stage==='surface')

 if(has('position')){
  let local=t.positionLocal
  for(const edit of newestFirst)if(edit.position)local=edit.position(t,local,shared.get(edit))
  material.positionNode=local
 }

 // A 'sample' edit replaces what a texture lookup returns, before anything
 // else uses it: sample(t,kind,texel,uv) for 'map', 'normalMap', 'roughnessMap'.
 // The shadow pass reuses these nodes on a material of its own, so each
 // lookup names this material instead of whichever one is being drawn.
 const texels=new Map()
 const sampled=kind=>{
  if(!texels.has(kind)){
   let texel=t.materialReference(kind,'texture',material)
   for(const edit of list)if(edit.sample)texel=edit.sample(t,kind,texel,t.uv(),shared.get(edit))
   texels.set(kind,texel)
  }
  return texels.get(kind)
 }
 const resample=has('sample')
 const base=resample&&source.map?t.vec4(t.materialReference('color','color',material),1).mul(sampled('map')):t.vec4(t.materialColor)
 let rgb=base.rgb,alpha=base.a
 for(const stage of stages){
  if(stage==='color'&&source.vertexColors){
   // Three multiplies the vertex colours after colorNode. The later stages
   // need them first, so the multiply happens here instead.
   const vertex=t.vertexColor()
   rgb=rgb.mul(vertex.rgb)
   alpha=alpha.mul(vertex.a)
   material.vertexColors=false
  }
  if(stage==='surface'&&late.some(edit=>edit.alpha)){
   // By this point the WebGL shader has already applied the opacity.
   alpha=alpha.mul(t.materialOpacity)
   material.opacityNode=t.float(1)
  }
  for(const edit of newestFirst)if(edit.stage===stage){
   if(edit.color)rgb=edit.color(t,rgb,shared.get(edit))
   if(edit.alpha)alpha=edit.alpha(t,alpha,shared.get(edit))
  }
 }
 if(has('color')||has('alpha')||resample)material.colorNode=t.vec4(rgb,alpha)
 else if(source.vertexColors)material.vertexColors=true

 const rough=resample&&!!source.roughnessMap
 let roughness=rough?t.materialReference('roughness','float',material).mul(sampled('roughnessMap').g):t.materialRoughness
 if(has('roughness')||rough){
  for(const edit of [...early,...late])if(edit.roughness)roughness=edit.roughness(t,roughness,shared.get(edit))
  material.roughnessNode=roughness
 }
 const bumped=resample&&!!source.normalMap
 if(has('normal')||bumped){
  // Inside normalNode, normalView is the surface normal before the normal map.
  let mapped=bumped?t.normalMap(sampled('normalMap'),t.materialReference('normalScale','vec2',material)):t.materialNormal
  for(const edit of newestFirst)if(edit.normal)mapped=edit.normal(t,mapped,t.normalView,shared.get(edit))
  material.normalNode=mapped
 }
 if(has('lighting')){
  const setup=material.setupLightingModel
  material.setupLightingModel=function(builder){
   const model=setup.call(this,builder)
   for(const edit of list)if(edit.lighting)edit.lighting(t,model,shared.get(edit),sampled)
   return model
  }
 }
 if(has('light')){
  // These sit just before the end of the WebGL shader, where a later wrapper
  // adds its code after the earlier ones: oldest first.
  const surface={rgb,roughness,metalness:t.materialMetalness}
  let lit=t.output.rgb
  for(const edit of list)if(edit.light)lit=edit.light(t,lit,surface,shared.get(edit))
  material.outputNode=t.vec4(lit,t.output.a)
 }
 return material
}
