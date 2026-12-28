// Draws a scene with WebGPU while the scene itself keeps its WebGL materials.
// For one frame, every material that has shader edits or a WebGPU version of
// its own (nodeEdits.js) is replaced by that version, then put back. Code that
// reads or changes mesh.material between frames keeps seeing the material it
// has always seen.
// `build` is nodeMaterial() from nodeMaterials.js, loaded only for WebGPU.
import {nodeEdits,nodeVersion} from './nodeEdits.js'

const DoubleSide=2
const colors=['color','emissive','sheenColor','specularColor','attenuationColor']
const values=['roughness','metalness','opacity','emissiveIntensity','envMapIntensity','aoMapIntensity','bumpScale',
 'alphaTest','visible','transparent','depthWrite','depthTest','side','wireframe','flatShading','fog',
 'clearcoat','clearcoatRoughness','sheen','sheenRoughness','transmission','thickness','ior',
 'map','normalMap','roughnessMap','metalnessMap','aoMap','emissiveMap','alphaMap','bumpMap','envMap']

// Settings that can change without a new material being built.
function sync(material,source){
 for(const name of colors)if(source[name]?.isColor)material[name].copy(source[name])
 for(const name of values)if(name in source&&material[name]!==source[name])material[name]=source[name]
 if(source.normalScale)material.normalScale.copy(source.normalScale)
}

export function nodeSwap(build){
 const made=new WeakMap(),all=new Set()
 let shadow,frame=0
 // A material with a whole WebGPU version of its own, one per variant.
 function whole(source,version,mesh){
  const key=version.variant?.(mesh)??''
  if(!made.has(source))made.set(source,new Map())
  const variants=made.get(source)
  if(!variants.has(key)){
   const material=build(source,mesh,{shadow})
   variants.set(key,material)
   all.add(material)
  }
  return variants.get(key)
 }
 function pick(source,mesh){
  if(!source||source.isNodeMaterial)return source
  const version=nodeVersion(source)
  if(version)return whole(source,version,mesh)
  const edits=nodeEdits(source)
  // A two-sided surface needs the shadow correction in nodeMaterials.js too.
  // Overlays drawn without tone mapping need their colours prepared for WebGPU.
  const overlay=source.toneMapped===false&&(source.isMeshBasicMaterial||source.isLineBasicMaterial)
  if(!edits.length&&!overlay&&!(shadow&&source.isMeshStandardMaterial&&source.side===DoubleSide))return source
  let entry=made.get(source)
  // A recompiled source, or an edit added or removed, needs a new material.
  if(!entry||entry.version!==source.version||entry.count!==edits.length||entry.last!==edits.at(-1)){
   if(entry){entry.material.dispose();all.delete(entry.material)}
   entry={material:build(source,mesh,{shadow}),version:source.version,count:edits.length,last:edits.at(-1)}
   made.set(source,entry)
   all.add(entry.material)
  }else if(entry.frame!==frame)sync(entry.material,source)
  // Meshes that share a material need it brought up to date once a frame.
  entry.frame=frame
  return entry.material
 }
 return {
  draw(root,render){
   const restore=[]
   frame++
   // The studio has one light that casts a shadow, and it stays in the scene.
   if(!shadow)root.traverse(node=>{if(!shadow&&node.isDirectionalLight&&node.castShadow)shadow=node.shadow})
   root.traverse(node=>{
    if(!(node.isMesh||node.isLine)||!node.material)return
    const before=node.material
    const after=Array.isArray(before)?before.map(m=>pick(m,node)):pick(before,node)
    if(Array.isArray(before)?after.some((m,i)=>m!==before[i]):after!==before){
     restore.push(node,before)
     node.material=after
    }
   })
   try{render()}
   finally{for(let i=0;i<restore.length;i+=2)restore[i].material=restore[i+1]}
   return restore.length/2
  },
  dispose(){
   for(const material of all)material.dispose()
   all.clear()
  },
 }
}
