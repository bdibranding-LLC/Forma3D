import {makeComplexion} from './complexion.js'
import {noise,cells} from './skinLattice.js'
import {portraitMapSize} from './bodyOptions.js'

// The head rings run upwards, with column 0 at the nose. Sample in the
// same space at both preview and export resolutions. Image row 0 is the top.
export const columns=264,rows=210
const {abs,min,max,round,floor,sqrt,exp}=Math
const mix=(a,b,t)=>a+(b-a)*t
const byte=x=>round(min(255,max(0,x)))
const srgb=Float32Array.from({length:4097},(_,i)=>{
 const c=i/4096
 return 255*(c<.0031308?12.92*c:1.055*c**(1/2.4)-.055)
})
const classicColor=c=>srgb[min(4096,max(0,round(c*4096)))]

// Finer linear steps preserve low-amplitude colour changes on deep skin.
const fineSRGB=Float32Array.from({length:65536},(_,i)=>{
 const c=i/65535
 return 255*(c<.0031308?12.92*c:1.055*c**(1/2.4)-.055)
})
const detailColor=c=>fineSRGB[min(65535,max(0,round(c*65535)))]

// Convert bump distance to a slope for central differences. The cranium
// spans many more millimetres per texel near the rear seam than at the nose.
function bumpScale(points,n){
 const scale=new Float32Array(rows*columns*2)
 function span(a,b){
  const dx=points[a]-points[b],dy=points[a+1]-points[b+1],dz=points[a+2]-points[b+2]
  return sqrt(dx*dx+dy*dy+dz*dz)
 }
 const distance=.032*.72*n/2
 for(let j=0;j<rows;j++)for(let i=0;i<columns;i++){
  const k=j*columns+i,a=k*6,b=6*(j*columns+(i+1)%columns)
  scale[k*2]=distance/max(110,columns*span(a,b))
  scale[k*2+1]=distance/max(110,rows*span(a,a+columns*6))
 }
 return scale
}

export {portraitMapSize}
// Keep the original factors and multiplication order on the preview only.
// Retinting an already quantized sRGB image would lose facial shading.
export function tintDiffuse(data,base,{pigment,tone,shade,fine}){
 const color=fine?detailColor:classicColor
 for(let p=0,k=0;p<data.length;p+=4,k+=3){
  data[p]=color(base[0]*pigment[k]*tone[k]*shade[k])
  data[p+1]=color(base[1]*pigment[k+1]*tone[k+1]*shade[k+1])
  data[p+2]=color(base[2]*pigment[k+2]*tone[k+2]*shade[k+2])
 }
}

function pointSample(target,points,a,b,ring,u,v){
 for(let q=0;q<6;q++)target[q]=mix(mix(points[a+q],points[b+q],u),mix(points[a+q+ring],points[b+q+ring],u),v)
}

// Original Portrait projects retain their exact shading and bump field.
function makeClassic({film},n){
 const detail=min(1,n/2048)
 const o={}
 return (lateral,h,depth)=>{
  const side=abs(lateral)
  const front=min(1,max(0,(depth-40)/32))
  const cheek=front*exp(-(((side-33)/24)**2+((h-1634)/16)**2))
  const nose=front*exp(-((side/17)**2+((h-1633)/28)**2))
  const brow=front*exp(-((side/44)**2+((h-1694)/20)**2))
  const socket=front*exp(-(((side-32)/19)**2+((h-1659)/12)**2))
  const underEye=front*exp(-(((side-32)/21)**2+((h-1644)/8.5)**2))
  const chin=front*exp(-((side/22)**2+((h-1567)/15)**2))
  // Match the Studio shader's 54, 540 and 1450 cells per metre.
  // Shared fields keep pigment, sheen and relief registered on the face.
  const broad=noise(lateral,h,depth,.054)
  const patch=noise(lateral,h,depth,.108)
  const tint=.66*broad+.34*patch
  const fine=noise(lateral,h,depth,.54)
  const grain=.65*fine+.35*noise(lateral,h,depth,1.08)
  const pore=cells(lateral,h,depth,1.45,.32)*(.52+.42*cheek+.5*nose-.32*socket)
  const mark=cheek>.01?cells(lateral,h,depth,.275,.185)*cheek*(.22+.06*patch):0
  // Fine, broken lines follow the cheek and gather under the eye. The
  // lattice stays on the undeformed head during blinks and smiles.
  let crevice=0,stipple=0,speckle=0,blush=0
  if(front>.001){
   const fold=h-1649-.015*(side-34)**2+1.7*patch+.43*fine
   const fineLines=exp(-((Math.sin(fold*1.18+.6*patch)/.32)**2))
   crevice=front*detail*fineLines*underEye*(.54+.41*grain+.32*patch)
   const spread=.5+.5*noise(lateral,h,depth,.185)
   const sun=(.62*cheek+.32*nose+.21*brow)*spread
   speckle=sun*cells(lateral,h,depth,.52,.21)*(.53+.24*fine)
   blush=(cheek+.64*nose+.22*chin)*(.071*patch+.041*spread-.016)
   const amount=front*detail*(.46+.34*cheek+.37*nose-.21*socket)
   stipple=amount*(cells(lateral+.09*patch,h+.11*tint,depth,2.65,.36)-.21*noise(lateral,h,depth,2.37))
  }
  // Use the Studio skin's relative colour shifts. The albedo under the
  // orbit is darker, the cheek less yellow and the nasal tip warmer.
  // A character's own linear base remains the source for all three channels.
  let tone=1+(.091+.054*underEye)*tint+.058*grain-detail*.096*pore-mark
   -.084*crevice-.08*stipple-speckle
  let flush=(.027*patch+.031*broad)*(1+.4*cheek)+blush
  let vein=0,folds=0,damp=0,drop=0
  if(film&&front>.001){
   const {maturity,freckles,vascularity,sweat}=film
   // Pigment sits below the pores. Break clusters across the face with
   // two unequal scales, leaving the eyes and rear scalp almost clear.
   const exposure=(.71*cheek+.51*nose+.18*brow)*(.8+.5*broad)
   const frecklesMask=exposure*freckles*(cells(lateral+.21*fine,h+.23*patch,depth,.25,.25)
    +.46*cells(lateral+.19*patch,h+.21*grain,depth,.47,.24))
   // The temporal vein splits into two branches. The thinner red
   // capillaries around the nose and cheeks use the same rest space.
   const route=side-54-2.8*Math.sin(.067*h+.3*lateral/60)-2.4*broad-.53*patch
   const branch=route+.59*max(0,h-1678)+.71*patch
   const window=front*exp(-(((h-1682)/26)**2))
   vein=vascularity*window*(.23*exp(-((route/1.25)**2))+.12*exp(-((branch/.97)**2)))
   const capillary=(cheek+.73*nose)*vascularity*exp(-(((tint+.056*grain)/.035)**2))*(.071+.047*patch)
   // Fine lines follow the brow arc and the lateral fan of the eye.
   // Blend relief into the roughness channel, never into metalness.
   const eyebrow=h+.0017*lateral*lateral+.4*Math.sin(.26*lateral)+.25*Math.sin(.48*lateral+.3)
   const arc=eyebrow+.41*patch+.07*grain
   const ridge=exp(-(((arc-1693)/.39)**2))+.76*exp(-(((arc-1700)/.44)**2))
    +.46*exp(-(((arc-1707)/.42)**2))
   const delta=max(0,side-46)
   const fan=h-1659+.11*fine+.53*patch
   const corner=exp(-(((side-53)/7)**2))*(exp(-(((fan-.55*delta)/.45)**2))
    +exp(-(((fan+.14*delta)/.49)**2))+.85*exp(-(((fan+.72*delta)/.4)**2)))
   folds=maturity*((ridge*brow+corner*front)*(.82+.41*broad)+1.65*crevice)
   damp=sweat*max(0,min(1,.15*front+.54*brow+.72*nose+.23*chin+.29*cheek+.17*front*patch))
   drop=damp>.035?damp*cells(lateral,h,depth,.68,.195)*(.75+.42*tint):0
   tone-=.73*frecklesMask+.105*folds+.11*damp-.054*patch-.045*grain
   flush+=.12*frecklesMask+capillary+.14*sweat*(cheek+.56*nose)+.046*folds+.025*patch
  }
  const shade=1-.16*underEye-.065*chin+.044*brow
  const tr=tone+.45*flush-vein,tg=tone-.65*flush-.29*vein,tb=tone-.31*flush-.09*vein
  const sr=shade-.075*cheek-.046*nose,sg=shade+.115*cheek-.095*nose,sb=shade+.20*cheek+.07*underEye
  // Broader cheek reflections than the forehead and chin, as on the
  // Studio head. Blend across regions without changing the base pigment.
  const finish=.579+.044*nose-.027*brow+.076*cheek+.038*socket+.042*underEye-.019*chin
  const sheen=.044*tint+.031*grain+detail*.054*pore+.046*stipple+.035*crevice
  o.roughness=max(film?.17:.485,min(.73,finish+sheen+.064*folds-.42*damp-.63*drop))
  o.height=(.92-.24*cheek-.19*nose-.13*underEye)*grain-.72*pore-.43*stipple-.49*crevice
   +detail*(1.76*vein-.95*folds+5.4*drop)
  o.red=tr;o.green=tg;o.blue=tb
  o.sr=sr;o.sg=sg;o.sb=sb
  return o
 }
}

// A close-up worker may request an exact rectangle of the final atlas.
// Include a one-texel halo for the two central differences. Normals at
// its edges must be identical to the corresponding full-resolution pixels.
export function skinMaps(samples,n=portraitMapSize,{rgb=false,cacheTint=false,region}={}){
 const {points,base,nasal,complexion}=samples
 const {x:x0=0,y:y0=0,width=n,height=n}=region??{}
 if(![x0,y0,width,height,n].every(Number.isInteger)||x0<0||y0<0||width<1||height<1||x0+width>n||y0+height>n)
  throw Error('Invalid skin map region.')
 const scale=bumpScale(points,n)
 const field=complexion?makeComplexion(samples,n):makeClassic(samples,n)
 const color=complexion?detailColor:classicColor
 const channels=rgb?3:4,pixels=width*height
 const diffuse=new Uint8Array(channels*pixels),surface=new Uint8Array(channels*pixels),normal=new Uint8Array(channels*pixels)
 const factors=cacheTint?{pigment:new Float32Array(3*pixels),tone:new Float64Array(3*pixels),shade:new Float64Array(3*pixels),fine:!!complexion}:null
 const stride=width+2,relief=new Float32Array(3*stride)
 function finishRow(y){
  const above=max(0,y-1)%3*stride,below=min(n-1,y+1)%3*stride,here=y%3*stride
  const j=floor((1-(y+.5)/n)*rows)
  for(let q=1;q<=width;q++){
   const p=((y-y0)*width+q-1)*channels
   const i=floor(((x0+q-.5)/n+.5)%1*columns),s=2*(j*columns+i)
   const dx=(relief[here+q-1]-relief[here+q+1])*scale[s]
   const dy=(relief[below+q]-relief[above+q])*scale[s+1]
   const f=127.5/sqrt(1+dx*dx+dy*dy)
   normal[p]=byte(127.5+dx*f);normal[p+1]=byte(127.5+dy*f);normal[p+2]=byte(127.5+f)
  }
 }
 const ring=columns*6
 const sample=new Float32Array(6)
 const yEnd=y0+height
 for(let y=max(0,y0-1);y<min(n,yEnd+1);y++){
  const row=(1-(y+.5)/n)*rows,j=floor(row),v=row-j
  for(let q=0;q<stride;q++){
   const x=(x0+q-1+n)%n
   const t=((x+.5)/n+.5)%1*columns,i=floor(t),u=t-i
   const a=j*ring+i*6,b=j*ring+((i+1)%columns)*6
   const col=t>columns/2?t-columns:t
   let light=1
   if(nasal&&col>=nasal.x0&&col<nasal.x1&&row>=nasal.y0&&row<nasal.y1){
    const px=(col-nasal.x0)*nasal.factor,py=(row-nasal.y0)*nasal.factor
    const nx=floor(px),ny=floor(py),offset=6*(nx+ny*nasal.width)
    pointSample(sample,nasal.points,offset,offset+6,nasal.width*6,px-nx,py-ny)
    const {visibility,width:stride}=nasal
    const from=offset/6,to=from+stride
    light=mix(mix(visibility[from],visibility[from+1],px-nx),mix(visibility[to],visibility[to+1],px-nx),py-ny)
   }else pointSample(sample,points,a,b,ring,u,v)
   const o=field(sample[0],sample[1],sample[2])
   relief[y%3*stride+q]=o.height
   if(q===0||q>width||y<y0||y>=yEnd)continue
   const k=(y-y0)*width+q-1,p=k*channels
   const tr=o.red,tg=o.green,tb=o.blue,sr=o.sr??1,sg=o.sg??1,sb=o.sb??1
   diffuse[p]=color(base[0]*sample[3]*tr*sr)
   diffuse[p+1]=color(base[1]*sample[4]*tg*sg)
   diffuse[p+2]=color(base[2]*sample[5]*tb*sb)
   if(factors){
    const offset=3*k
    factors.pigment[offset]=sample[3];factors.pigment[offset+1]=sample[4];factors.pigment[offset+2]=sample[5]
    factors.tone[offset]=tr;factors.tone[offset+1]=tg;factors.tone[offset+2]=tb
    factors.shade[offset]=sr;factors.shade[offset+1]=sg;factors.shade[offset+2]=sb
   }
   // glTF packs ambient visibility, roughness and metallic as RGB.
   // Preserve the surface response of the wing at the edge of the bowl.
   surface[p]=byte(255*light)
   surface[p+1]=byte(255*(light===1?o.roughness:mix(.885,o.roughness,light)))
   if(!rgb)surface[p+3]=diffuse[p+3]=normal[p+3]=255
  }
  if(y>y0)finishRow(y-1)
 }
 if(yEnd===n)finishRow(n-1)
 return {diffuse,surface,normal,size:n,...region&&{region},...factors&&{factors}}
}
