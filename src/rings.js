export const ringStyles={band:'Band',signet:'Signet',solitaire:'Solitaire',pave:'Pavé',inlay:'Inlay'}
export const ringSides=['left','right']
export const fingers=['thumb','index','middle','ring','pinky']
export const ringRanges={width:[2,6,.1],roughness:[.05,.85,.01]}
export const ringDefaults={
 band:{metal:'#e6b660',stone:'#f4fbff',roughness:.2,width:4},
 signet:{metal:'#e6b660',stone:'#181822',roughness:.22,width:5},
 solitaire:{metal:'#e4e6eb',stone:'#f4fbff',roughness:.16,width:2.4},
 pave:{metal:'#da9884',stone:'#f4fbff',roughness:.18,width:3.2},
 inlay:{metal:'#e4e6eb',stone:'#25846d',roughness:.26,width:4.8}
}

export function newRing(side='left',finger='ring',style='band'){
 return {id:crypto.randomUUID(),side,finger,style,enabled:true,...ringDefaults[style]}
}
export function fingerName({side,finger}){
 return (side==='left'?'Left ':'Right ')+finger+(['thumb','pinky'].includes(finger)?'':' finger')
}
export function availableFinger(rings=[]){
 // Alternate hands so a second ring defaults to a matching pair.
 for(const finger of ['ring','index','middle','pinky','thumb'])for(const side of ringSides){
  if(!rings.some(r=>r.side===side&&r.finger===finger))return {side,finger}
 }
}
export function changeRingStyle(piece,style){
 const next={...piece,style}
 for(const [key,value] of Object.entries(ringDefaults[style])){
  if(piece[key]===ringDefaults[piece.style][key])next[key]=value
 }
 return next
}
export function validRing(piece){
 if(!piece||typeof piece!=='object'||Array.isArray(piece))return false
 const {id,side,finger,style,enabled,metal,stone}=piece
 return typeof id==='string'&&/^[a-zA-Z0-9_-]{1,64}$/.test(id)&&
  ringSides.includes(side)&&fingers.includes(finger)&&typeof enabled==='boolean'&&
  typeof style==='string'&&Object.hasOwn(ringStyles,style)&&
  [metal,stone].every(c=>typeof c==='string'&&/^#[a-f0-9]{6}$/i.test(c))&&
  Object.entries(ringRanges).every(([k,[min,max]])=>Number.isFinite(piece[k])&&piece[k]>=min&&piece[k]<=max)
}
export function validRings(list){
 if(!Array.isArray(list)||list.length>ringSides.length*fingers.length)return false
 const ids=new Set(),slots=new Set()
 for(const ring of list){
  if(!validRing(ring)||ids.has(ring.id))return false
  const slot=ring.side+'-'+ring.finger
  if(slots.has(slot))return false
  ids.add(ring.id)
  slots.add(slot)
 }
 return true
}
export function activeRings(project){
 return project.source==='brandon'&&validRings(project.rings)?project.rings.filter(r=>r.enabled):[]
}
export function ringSummary(project){
 const count=activeRings(project).length
 return count?count===1?'1 ring':count+' rings':''
}
