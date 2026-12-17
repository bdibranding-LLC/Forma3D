import {BufferAttribute, Color} from 'three'

// Ordered by depth. The target is a diffuse swatch before studio lighting.
export const skinPalette=[
 ['Porcelain','#f8dfd0'],['Peach','#efc1a6'],['Sand','#d6a27d'],['Honey','#c18a5e'],
 ['Bronze','#ad704f'],['Chestnut','#975c42'],['Umber','#754633'],['Espresso','#502e23']
]
export function skinName(value){
 return !value?'Original':skinPalette.find(([,hex])=>hex===value.toLowerCase())?.[0]||'Custom'
}

// Median of the neutral forehead and neck in the v48 diffuse atlas.
// Multiply in linear space, preserving the original variations and tattoos.
export const scanColor='#e7c8b7'
const reference=new Color(scanColor).toArray()
const cache=new WeakMap()
function ramp(a,b,x){
 const t=Math.min(1,Math.max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}

function captureFace(node){
 const geometry=node.geometry
 const {color,scalpPosition,position}=geometry.attributes
 const rest=scalpPosition??position
 if(!color||!rest)return null
 // Float instead of the atlas's normalized bytes so fair tones can lift
 // highlights. Always start from the unmodified source, including on reset.
 const original=new Float32Array(color.count*color.itemSize)
 const mask=new Float32Array(color.count)
 for(let i=0;i<color.count;i++){
  for(let c=0;c<color.itemSize;c++)original[i*color.itemSize+c]=color.getComponent(i,c)
  const x=Math.abs(rest.getX(i)*1000),y=rest.getY(i)*1000,z=rest.getZ(i)*1000
  const h=y-(1585.5-3*ramp(11,25,x))
  mask[i]=ramp(27,17,x)*ramp(11,4,Math.abs(h))*ramp(88,102,z)
 }
 const tinted=new BufferAttribute(original.slice(),color.itemSize)
 return {geometry,color,original,mask,tinted}
}

function capture(group){
 // Called only for the verified Brandon body. Both beard surfaces must
 // keep their tone even while a different groom or pose is loading.
 const find=name=>group.getObjectByName(name)
 const faces=['Head','BareHead'].map(find).filter(Boolean).map(captureFace).filter(Boolean)
 const body=['Arms','Torso','Eyelids'].map(find).filter(Boolean).map(node=>({
  material:node.material,original:node.material.color.clone()
 }))
 const state={faces,body,color:null}
 cache.set(group,state)
 return state
}

export function applySkinTone(group,value){
 if(!group)return false
 const color=typeof value==='string'&&/^#[0-9a-f]{6}$/i.test(value)?value.toLowerCase():null
 let state=cache.get(group)
 if(!state&&!color)return false
 state??=capture(group)
 if(state.color===color)return false
 const gain=color?new Color(color).toArray().map((v,i)=>v/reference[i]):null
 // Preserve some of the natural lip pigment while adapting its brightness
 // to the surrounding skin. Same mask and exponent in worker/skin_tone.py.
 const lip=gain?.map(v=>Math.pow(v,.72))
 for(const {geometry,color:source,original,mask,tinted} of state.faces){
  if(gain){
   const data=tinted.array
   for(let i=0;i<mask.length;i++){
    for(let c=0;c<3;c++){
     const k=i*source.itemSize+c
     data[k]=original[k]*(gain[c]+(lip[c]-gain[c])*mask[i])
    }
   }
   tinted.needsUpdate=true
  }
  geometry.setAttribute('color',gain?tinted:source)
 }
 for(const {material,original} of state.body){
  material.color.copy(original)
  if(gain)material.color.multiply(new Color(...gain))
 }
 state.color=color
 return true
}
