// Use the default scene, so an unused skin or an animation on an orphan node
// cannot stand in for motion on the exported model.
export function animationSupport(doc){
 const nodes=new Set(doc.scenes?.[doc.scene??0]?.nodes??[])
 let rigged=false,animated=false,morph=false
 for(const index of nodes){
  const node=doc.nodes?.[index]
  for(const child of node?.children??[])nodes.add(child)
  if(doc.meshes?.[node?.mesh]&&doc.skins?.[node.skin]?.joints?.some(j=>doc.nodes?.[j]))rigged=true
 }
 for(const clip of doc.animations??[]){
  for(const {target,sampler} of clip.channels??[]){
   if(!nodes.has(target?.node))continue
   const sample=clip.samplers?.[sampler],node=doc.nodes?.[target.node]
   if(!sample||!node)continue
   if(target.path==='weights'){
    if(validWeights(doc,node,sample))morph=true
   }else if(['translation','rotation','scale'].includes(target.path))animated=true
  }
 }
 return {rigged,animated,morph}
}

// glTF stores one weight per target per key. Cubic splines also store the
// incoming and outgoing tangent for each weight.
function validWeights(doc,node,sample){
 const mesh=doc.meshes?.[node.mesh],parts=mesh?.primitives
 const count=parts?.[0]?.targets?.length
 const defaults=node.weights??mesh?.weights
 const input=doc.accessors?.[sample.input],output=doc.accessors?.[sample.output]
 if(!count||(defaults&&defaults.length!==count)||
   input?.type!=='SCALAR'||output?.type!=='SCALAR'||input.componentType!==5126||
   output.componentType!==5126||!Number.isInteger(input.count)||input.count<2||
   !['LINEAR','STEP','CUBICSPLINE'].includes(sample.interpolation??'LINEAR')||
   output.count!==input.count*count*(sample.interpolation==='CUBICSPLINE'?3:1))return false
 for(const accessor of [input,output]){
  const data=doc.bufferViews?.[accessor.bufferView]
  if(!data&&!doc.bufferViews?.[accessor.sparse?.values?.bufferView])return false
  if(data&&data.byteLength<(accessor.byteOffset??0)+accessor.count*4)return false
 }
 return parts.every(part=>{
  const vertices=doc.accessors?.[part.attributes?.POSITION]?.count
  return vertices>0&&part.targets?.length===count&&part.targets.every(target=>
   ['POSITION','NORMAL','TANGENT'].some(key=>{
    const delta=doc.accessors?.[target?.[key]]
    return part.attributes[key]!=null&&delta?.type==='VEC3'&&delta.count===vertices
   }))
 })
}

export function supportsMotion(kind,{rigged,animated,morph}){
 return (rigged&&animated)||(kind==='take'&&morph)
}
