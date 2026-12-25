// Presence of a record opts a Portrait into that part of the new
// generator. An older saved body can still be rebuilt exactly as designed.
export const noseDefaults=Object.freeze({
 bridge:0,width:0,curve:0,projection:0,tip:0,rotation:0,wings:0,nostrils:0,flare:0,septum:0
})
export const noseShapes=Object.freeze({
 balanced:noseDefaults,
 soft:{...noseDefaults,bridge:-.38,projection:-.32,curve:-.25,tip:.26,rotation:.36,wings:.08,flare:-.15,septum:-.22},
 arched:{...noseDefaults,bridge:.44,width:-.16,curve:.71,projection:.37,rotation:-.37,tip:-.18,wings:-.13,septum:.47},
 broad:{...noseDefaults,bridge:-.38,width:.75,projection:-.18,tip:.62,wings:.85,nostrils:.4,rotation:.13,flare:.55,septum:-.16},
 narrow:{...noseDefaults,bridge:.16,width:-.68,tip:-.4,wings:-.65,curve:-.19,projection:.19,nostrils:-.25,flare:-.21,septum:.19}
})

export const featureDefaults=Object.freeze({
 opening:0,tilt:0,fold:0,arch:0,upper:0,lower:0,bow:0,volume:0
})

export const complexionDefaults=Object.freeze({
 seed:4719,undertone:0,variation:.56,flush:.45,pores:.63,poreSize:.5,sheen:.42
})

function record(value,defaults,error){
 if(!value||typeof value!=='object'||Array.isArray(value))throw Error(error)
 const result={}
 for(const [key,fallback] of Object.entries(defaults)){
  const n=Object.hasOwn(value,key)?value[key]:fallback
  if(key==='seed'){
   if(!Number.isInteger(n)||n<0||n>999999)throw Error(error)
  }else{
   const min=defaults===complexionDefaults&&key!=='undertone'?0:-1
   if(!Number.isFinite(n)||n<min||n>1)throw Error(error)
  }
  result[key]=n
 }
 return result
}
export const featureRecord=value=>record(value,featureDefaults,'Check Portrait eye and lip settings.')
export const noseRecord=value=>record(value,noseDefaults,'Check Portrait nose settings.')
export const complexionRecord=value=>record(value,complexionDefaults,'Check Portrait skin settings.')

export function variedFeatures(){
 return Object.fromEntries(Object.keys(featureDefaults).map(key=>[key,Math.round((Math.random()+Math.random()-1)*94)/100]))
}

// Roll once on request. Store the result itself so reopening a body or
// changing an unrelated slider never rerolls a face.
export function newPattern(previous){
 const seed=Math.floor(Math.random()*1000000)
 return seed===previous?(seed+1)%1000000:seed
}
export function variedNose(){
 const shapes=Object.values(noseShapes)
 const pick=()=>shapes[Math.floor(Math.random()*shapes.length)]
 const a=pick(),b=pick(),weight=.53+Math.random()*.37
 const result={}
 for(const key of Object.keys(noseDefaults)){
  const n=weight*a[key]+(1-weight)*b[key]+(Math.random()-.5)*.39
  result[key]=Math.min(1,Math.max(-1,Math.round(100*n)/100))
 }
 return result
}
