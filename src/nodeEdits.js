// The WebGPU versions of the small shader edits. WebGPU ignores
// onBeforeCompile, so each file that edits a WebGL shader also describes the
// same change here as nodes. nodeMaterials.js turns the list into a material.
// This file imports nothing, so the WebGL build does not load three/webgpu.
//
// An edit is {stage, ...parts}. Every part is optional; t is the three/tsl module:
//   position(t, local, shared)          -> local position, after skinning
//   color(t, rgb, shared)               -> rgb
//   alpha(t, value, shared)             -> value
//   roughness(t, value, shared)         -> value
//   normal(t, mapped, surface, shared)  -> view-space normal
//   lighting(t, model, shared)          wraps methods of three's lighting model
//        in place, to change how each light or the occlusion is applied.
//   light(t, lit, surface, shared)      -> lit colour, before tone mapping.
//        surface is {rgb, roughness, metalness}: the finished surface values.
// `shared` is one object per edit, for a value its parts have in common.
// Stages follow the WebGL shader: 'map' runs on the texture colour, 'color'
// after the vertex colours, 'dye' next, and 'surface' once the colour,
// roughness and normal of every earlier stage are final.
const edits=new WeakMap()
export const stages=['map','color','dye','surface']

export function addNodeEdit(material,edit){
 if(!stages.includes(edit.stage))throw Error('Unknown shader stage.')
 if(!edits.has(material))edits.set(material,[])
 edits.get(material).push(edit)
 return edit
}
// For an effect that can be switched off again, such as rain. A node material
// already built from the list has to be built again afterwards.
export function removeNodeEdit(material,edit){
 const list=edits.get(material),at=list?.indexOf(edit)??-1
 if(at>=0)list.splice(at,1)
}
export function nodeEdits(material){
 return edits.get(material)??[]
}
// A file that keeps per-material state, such as a tint, keys it by the WebGL
// material. sourceMaterial() finds that key from the WebGPU material too.
const sources=new WeakMap()
export function linkNodeMaterial(node,source){
 sources.set(node,source)
}
export function sourceMaterial(material){
 return sources.get(material)??material
}
// A material with a shader of its own, such as the hair strands, has no edits
// to apply: it registers a whole WebGPU version instead.
//   build(kit, mesh) -> node material. kit is {t, MeshBasicNodeMaterial, ShadowNodeMaterial}.
//   variant(mesh)    -> a string, when meshes need different versions (optional).
const versions=new WeakMap()
export function setNodeVersion(material,version){
 versions.set(material,version)
}
export function nodeVersion(material){
 return versions.get(material)
}
// material.clone() does not carry the list.
export function copyNodeEdits(from,to){
 edits.set(to,[...nodeEdits(from)])
}
