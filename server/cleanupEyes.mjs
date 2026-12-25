import {bodyModel} from '../src/bodyModel.js'

// Reuse Portrait's actual corneal surface, limbal ring and iris fibres.
// The cleanup worker expects reference millimetres, Y up and +Z forward.
// The anatomical right eye is on the viewer's left in a frontal view.
export function cleanupEyes(color){
 const portrait=bodyModel({detail:'portrait',head:'oval',hair:'bald',height:1.78,eyes:color})
 const parts=[]
 for(const side of ['Right','Left'])for(const layer of ['eye','iris','pupil']){
  const name=side+' '+layer
  const {geometry,material}=portrait.getObjectByName(name)
  const {position,color:tint,uv}=geometry.attributes
  const base=material.color,colors=[]
  for(let i=0;i<position.count;i++){
   if(tint)colors.push(base.r*tint.getX(i),base.g*tint.getY(i),base.b*tint.getZ(i))
   else colors.push(base.r,base.g,base.b)
  }
  parts.push({name,positions:Array.from(position.array,value=>value*1000),colors,
   uv:uv?Array.from(uv.array):null,indices:Array.from(geometry.index.array),roughness:material.roughness})
 }
 return parts
}
