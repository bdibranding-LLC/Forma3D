// The WebGPU versions of the small shader edits. WebGPU ignores
// onBeforeCompile, so each file that edits a WebGL shader also describes the
// same change here as nodes. nodeMaterials.js turns the list into a material.
// This file imports nothing, so the WebGL build does not load three/webgpu.
//
// An edit is {stage, color, roughness, normal}. Every part is optional:
//   color(t, rgb, shared)               -> rgb     t is the three/tsl module
//   roughness(t, value, shared)         -> value
//   normal(t, mapped, surface, shared)  -> view-space normal
// `shared` is one object per edit, for a value its parts have in common.
// Stages follow the WebGL shader: 'map' runs on the texture colour, 'color'
// after the vertex colours, 'dye' last.
const edits=new WeakMap()
export const stages=['map','color','dye']

export function addNodeEdit(material,edit){
 if(!stages.includes(edit.stage))throw Error('Unknown shader stage.')
 if(!edits.has(material))edits.set(material,[])
 edits.get(material).push(edit)
}
export function nodeEdits(material){
 return edits.get(material)??[]
}
// material.clone() does not carry the list.
export function copyNodeEdits(from,to){
 edits.set(to,[...nodeEdits(from)])
}
