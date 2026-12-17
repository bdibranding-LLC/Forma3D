export const wristStyles={
 watch:{classic:'Classic',digital:'Digital',diver:'Diver'},
 bracelet:{chain:'Chain',beads:'Beads',cuff:'Cuff'}
}
export const wristKinds=Object.keys(wristStyles)
export const wristSides=['left','right']
export const roughnessRange=[.05,.85,.01]
export const wristFinishes={
 classic:{metal:'#dab16f',band:'#50352a',dial:'#f5efdf',roughness:.22},
 digital:{metal:'#58606a',band:'#333841',dial:'#94e9dd',roughness:.46},
 diver:{metal:'#d8e2ea',band:'#aab4bf',dial:'#14304a',roughness:.21},
 chain:{metal:'#c4c9d1',band:'#dab16f',dial:'#181822',roughness:.18},
 beads:{metal:'#dab16f',band:'#1c232a',dial:'#181822',roughness:.28},
 cuff:{metal:'#dab16f',band:'#42434b',dial:'#181822',roughness:.32}
}

export function newWristPiece(kind='watch',side=kind==='watch'?'left':'right',style=Object.keys(wristStyles[kind])[0]){
 return {id:crypto.randomUUID(),enabled:true,kind,side,style,...wristFinishes[style]}
}
export function wristName({kind,side}){
 return (side==='left'?'Left ':'Right ')+kind
}
// Retain finishes the user customized, but move untouched channels to the
// new style's defaults (for example leather to steel on the diver).
export function changeWristStyle(piece,style){
 const next={...piece,style}
 for(const [key,value] of Object.entries(wristFinishes[style])){
  if(piece[key]===wristFinishes[piece.style][key])next[key]=value
 }
 return next
}
export function availableWrist(list=[],kind){
 const sides=kind==='watch'?wristSides:['right','left']
 return sides.find(side=>!list.some(item=>item.kind===kind&&item.side===side))
}
export function validWristPiece(piece){
 if(!piece||typeof piece!=='object'||Array.isArray(piece))return false
 const {id,kind,side,style,enabled,metal,band,dial,roughness}=piece
 return typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id)&&
  wristKinds.includes(kind)&&wristSides.includes(side)&&typeof enabled==='boolean'&&
  typeof style==='string'&&Object.hasOwn(wristStyles[kind],style)&&
  [metal,band,dial].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))&&
  Number.isFinite(roughness)&&roughness>=roughnessRange[0]&&roughness<=roughnessRange[1]
}
export function validWristwear(list){
 if(!Array.isArray(list)||list.length>wristKinds.length*wristSides.length)return false
 const ids=new Set(),slots=new Set()
 for(const piece of list){
  if(!validWristPiece(piece)||ids.has(piece.id))return false
  const slot=piece.kind+'-'+piece.side
  if(slots.has(slot))return false
  ids.add(piece.id)
  slots.add(slot)
 }
 return true
}
export function activeWristwear(project){
 return project.source==='brandon'&&validWristwear(project.wristwear)?project.wristwear.filter(p=>p.enabled):[]
}
export function wristSummary(project){
 const pieces=activeWristwear(project)
 return wristKinds.map(kind=>{
  const count=pieces.filter(p=>p.kind===kind).length
  return count===2?(kind==='watch'?'2 watches':'2 bracelets'):count?'1 '+kind:null
 }).filter(Boolean).join(' · ')
}
