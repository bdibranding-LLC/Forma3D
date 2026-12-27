export const fabricChoices={
 cotton:['Cotton',.83],denim:['Denim',.92],
 leather:['Leather',.46],satin:['Satin',.28]
}
export const layerChoices={base:['Base##layer',0],middle:['Middle##layer',.035],outer:['Outer##layer',.075]}
export const designDefaults={length:1,fit:1,layer:'base',fabric:'cotton',roughness:.83}
export function designRecord(value,local=false){
 const {length,fit,layer,fabric,roughness}=value??{}
 for(const [n,min,max] of [[length,local ? .91 : .65,local?1.23:1.4],[fit,local ? .98 : .8,1.3],[roughness,.05,1]])
  if(!Number.isFinite(n)||n<min||n>max)throw Error('Check garment proportions.')
 if(typeof layer!=='string'||!Object.hasOwn(layerChoices,layer)||typeof fabric!=='string'||!Object.hasOwn(fabricChoices,fabric))
  throw Error('Check garment layer and fabric.')
 return {length,fit,layer,fabric,roughness}
}
