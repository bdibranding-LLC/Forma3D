// Builds the WebGPU material for a studio material from the edits listed in
// nodeEdits.js. Loaded only when WebGPU is in use.
import {MeshStandardNodeMaterial,MeshPhysicalNodeMaterial} from 'three/webgpu'
import * as t from 'three/tsl'
import {nodeEdits,stages} from './nodeEdits.js'

export function nodeMaterial(source){
 const list=nodeEdits(source)
 const material=source.isMeshPhysicalMaterial?new MeshPhysicalNodeMaterial():new MeshStandardNodeMaterial()
 material.copy(source)
 material.name=source.name
 if(!list.length)return material
 const shared=new Map(list.map(edit=>[edit,{}]))
 // A later onBeforeCompile wrapper inserts its code ahead of the earlier
 // ones in the same shader chunk, so within a stage the newest edit runs first.
 const newestFirst=[...list].reverse()

 const base=t.vec4(t.materialColor)
 let rgb=base.rgb,alpha=base.a
 for(const stage of stages){
  if(stage==='color'&&source.vertexColors){
   // Three multiplies the vertex colours after colorNode. The 'color' and
   // 'dye' edits need them first, so the multiply happens here instead.
   const vertex=t.vertexColor()
   rgb=rgb.mul(vertex.rgb)
   alpha=alpha.mul(vertex.a)
   material.vertexColors=false
  }
  for(const edit of newestFirst)if(edit.stage===stage&&edit.color)rgb=edit.color(t,rgb,shared.get(edit))
 }
 material.colorNode=t.vec4(rgb,alpha)

 if(list.some(edit=>edit.roughness)){
  let value=t.materialRoughness
  for(const edit of newestFirst)if(edit.roughness)value=edit.roughness(t,value,shared.get(edit))
  material.roughnessNode=value
 }
 if(list.some(edit=>edit.normal)){
  // Inside normalNode, normalView is the surface normal before the normal map.
  let mapped=t.materialNormal
  for(const edit of newestFirst)if(edit.normal)mapped=edit.normal(t,mapped,t.normalView,shared.get(edit))
  material.normalNode=mapped
 }
 return material
}
