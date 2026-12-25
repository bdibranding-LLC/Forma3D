import {cells,hash,noise} from './skinLattice.js'
import {lidSection} from './eyeMotion.js'
import {lipOffset} from './mouthMotion.js'

const {abs,sin,min,max,exp,floor}=Math
const saturate=x=>min(1,max(0,x))
const bell=(x,w)=>exp(-((x/w)**2))
function ramp(a,b,x){
 const u=saturate((x-a)/(b-a))
 return u*u*(3-2*u)
}

// Cut the rest surface through a jittered 3D distribution. Off-centre
// sections are smaller and shallower. Each follicle has a dark well and
// a low, rounded shoulder. The profile smoothly vanishes at its boundary.
// One cell per 0.59 mm. Keep the centre fixed when changing pore size.
function follicles(x,y,z,size,seed){
 x*=1.72;y*=1.52;z*=1.72
 const range=.322+.347*size
 let result=0
 for(let k=floor(z-range);k<=z+range;k++)
  for(let j=floor(y-range);j<=y+range;j++)
   for(let i=floor(x-range);i<=x+range;i++){
    const code=hash(i+j*2339+k*1060331+seed)
    const a=(code&255)/256,b=((code>>>8)&255)/256,c=((code>>>16)&255)/256
    const dx=x-i-.06-.88*a,dy=y-j-.06-.88*b,dz=z-k-.06-.88*c
    const d=dx*dx+dy*dy+dz*dz
    if(d>=range*range)continue
    const radius=range*(.64+.36*((code>>>24)&15)/15)
    const t=1-d/(radius*radius)
    if(t<=0)continue
    const weight=.41+.65*(code>>>28)/15
    result+=weight*t*t*(2.14*t-1.14)
   }
 return result
}

// The lips share the head atlas. Use the same seam as the mouth rig. Two
// fans of broken ridges branch from the moist centre towards the dry edge.
function lipDetail(o,x,y,tilt,wear,detail,patch,fine,grain,features){
 if(abs(x)>24||y<1580||y>1605)return 0
 const d=y-1592-1.9*(x/24)**2-.8*bell(x,4)-lipOffset(x,tilt)
 const a=abs(x),w=1-.83*(a/24)**1.78
 const limit=d>0?6.7+1.3*bell(a-6,4)-.94*bell(x,3)+2.36*(features?.upper??0)
  +(features?.bow??0)*(1.08*bell(a-6.4,3.8)-.91*bell(x,3)):8.65+2.84*(features?.lower??0)
 const v=abs(d)/(w*limit)
 const tissue=ramp(1.15,.65,v)*ramp(24,19,a)
 if(tissue<=0)return 0
 const fan=x*(1-.073*v)+.36*patch+.13*fine+.068*grain+.24*sin(x*.79+v)
 const cut=bell(sin(1.28*fan+.47*sin(.58*x)+.2*patch),.32)
 const split=bell(sin(fan*2.65+.4*sin(.7*x)+.6*patch-.34*d),.39)
 const lines=(.8*cut+.42*split)*(.78+.42*fine+.27*patch)*(.65+.74*wear)
 o.height+=tissue*detail*(.88*grain+.47*fine-2.24*lines)
 o.roughness+=tissue*(.33+.105*v+.046*grain+.105*lines-o.roughness)
 return tissue
}

// All fields live on the neutral mesh in millimetres. A seed moves their
// phase once per character. It is independent of skin colour, camera,
// tessellation, preview resolution and animation time.
export function makeComplexion({complexion,film,lipTilt=0,features},resolution){
 const {seed,variation,pores,poreSize,flush,sheen}=complexion
 const {maturity=.17,freckles=.12,vascularity=.17,sweat=0}=film??{}
 const phase=hash(seed+1307)
 const dx=(phase&1023)*.41,dy=((phase>>>10)&1023)*.53,dz=(phase>>>20)*.19
 const detail=min(1,resolution/3072)
 const o={red:1,green:1,blue:1,height:0,roughness:0}
 return (x,h,z)=>{
  const side=abs(x),front=ramp(20,72,z)
  const u=x+dx,v=h+dy,w=z+dz
  const broad=noise(u,v,w,.051),patch=noise(u,v,w,.124)
  const fine=noise(u,v,w,.57)
  const grain=.57*noise(u,v,w,1.57)+.43*noise(u,v,w,2.78)
  const tint=.65*broad+.35*patch
  let tone=1+variation*(.151*tint+.079*fine+.096*detail*grain)
  let blood=variation*(.068*patch+.043*broad),vein=0,warm=0
  o.height=.86*fine+1.16*detail*grain
  o.roughness=.631-.215*sheen+.061*tint+.064*fine+.104*detail*grain
  if(front>0){
   const cheek=front*bell(side-36,24)*bell(h-1628-.32*(side-36),18)
   const inner=front*bell(side-23,14)*bell(h-1633,12)
   const nose=front*bell(side,15.7)*bell(h-1633,26)
   const tip=front*bell(side,16.9)*bell(h-1623,10.6)
   const brow=front*bell(side,42)*bell(h-1695,22)
   const socket=front*bell(side-32,19)*bell(h-1659,12)
   const under=front*bell(side-32,20)*bell(h-1645,8.7)
   const chin=front*bell(side,24)*bell(h-1568,14)
   const oil=saturate(.68*brow+.83*nose+.45*tip+.47*chin+.32*inner)
   const cloud=noise(u+.39*fine,v+.35*patch,w,.259)
   const mottle=.46*patch+.36*cloud+.18*fine
   const exposed=saturate(.76*cheek+.56*nose+.27*brow+.12*chin)
   // Brown pigment groups in irregular islands with fine satellites.
   // Redness is a separate layer, including small capillary branches.
   const sun=exposed*max(.14,.71+.69*tint+.38*cloud)
   const spots=sun>.005?sun*(.77*cells(u+.23*fine,v+.21*cloud,w,.26,.265)
    +.5*cells(u+.19*patch,v+.1*fine,w,.49,.26)
    +.36*cells(u+.07*fine,v,w,.82,.213)):0
   const pigment=freckles*spots*(.96+.41*cloud+.18*fine)
    +front*variation*(.065*mottle-.016*fine+.08*cloud*cloud-.028*detail*grain)
   const patchiness=max(0,.8+.58*cloud+.31*patch+.19*fine)
   const rose=(.314*cheek+.216*tip+.091*nose+.118*chin)*patchiness
   const vessel=tint+.076*cloud+.042*fine+.013*grain
   const red=vascularity*(cheek+.72*tip+.29*under)*bell(vessel,.027)*(.128+.082*mottle)
   blood+=flush*(rose+.064*variation*mottle*front)+red+.124*sweat*(cheek+.67*nose)
   warm=pigment+.037*variation*front*(broad-patch)
   tone-=.098*under+.038*chin-.042*brow+.029*socket+.78*pigment
   if(side>33&&h>1610){
    const route=side-54-2.8*sin(.067*h+.3*x/60)-2.4*broad-.53*patch
    const branch=route+.59*max(0,h-1678)+.71*patch
    vein=vascularity*front*bell(h-1682,26)*(.24*bell(route,1.24)+.12*bell(branch,.94))
   }

   // Fine compression lines gather below the eyelids, then fan out at
   // the outer corners. Interrupted arcs on the brow follow the sculpt.
   let folds=0
   if(under>.002){
    const arc=h-1647-.014*(side-35)**2+.87*patch+.22*fine+.05*grain
    folds+=under*bell(sin(arc*1.18+.34*cloud),.36)*(.38+.89*maturity)*(.72+.57*mottle)
   }
   if(side>40&&abs(h-1659)<18){
    const span=max(0,side-46),fan=h-1659+.15*fine+.39*patch
    folds+=maturity*front*bell(side-53,7)*(bell(fan-.53*span,.43)
     +bell(fan+.14*span,.49)+.81*bell(fan+.71*span,.38))*(.8+.48*cloud)
   }
   if(h>1677&&h<1720){
    const arc=h+.0017*x*x+.4*sin(.26*x)+.25*sin(.48*x+.3)+.43*patch+.11*fine+.06*grain
    folds+=maturity*brow*(.81+.44*broad+.34*cloud)*(bell(arc-1693,.38)
     +.76*bell(arc-1700,.43)+.46*bell(arc-1707,.42))
   }

   if(features&&side>=17&&side<=47&&h>1643&&h<1678){
    // The crease grows out of the inner canthus and breaks beyond
    // the lid apex. Keep a thin, warmer rim beside the tear film.
    const t=(side-17)/30
    const {axis,span,top,bottom,arch}=lidSection(t,Math.sign(x),features)
    const hi=h-axis-top,lo=h-axis-bottom
    const distance=hi-9*span*(.53+.08*sin(Math.PI*t)-.09*t+.152*features.fold)
    const crease=bell(distance+.089*fine+.041*grain,.54)*(.71+.26*features.fold)
    const wet=bell(lo+.44,.56)+.54*bell(hi,.64)
    const edge=front*arch
    folds+=edge*crease*(.78+.27*patch)
    blood+=edge*(.31*wet+.093*crease)
    tone-=edge*(.091*crease+.044*wet+.064*bell(hi-1.42,1.66))
    o.roughness-=edge*.166*wet
   }
   const damp=sweat*saturate(.16*front+.87*oil+.24*cheek+.22*patch)
   const drop=damp>.035?damp*cells(u,v,w,.7,.181)*(.79+.38*tint):0
   o.roughness+=.025*cheek+.035*under-.088*oil*(.29+sheen)-.274*damp-.53*drop+.044*folds
   const tissue=lipDetail(o,x,h,lipTilt,maturity,detail,patch,fine,grain,features)
   // Softer upper-lip pigment, warmer central tissue and a drier edge.
   blood+=tissue*(.065+.044*cloud)
   tone+=tissue*(.034-.059*patch+.041*fine)
   const field=front*(1-.91*tissue)*(1-.78*socket)*(1-.57*under)
   const scale=field*(.64+.73*inner+.58*nose+.28*tip+.32*chin+.21*brow+.32*cheek)
   const size=saturate(poreSize+.083*tip+.071*inner+.081*cloud-.16*socket)
   const pore=pores*detail*scale*follicles(u+.08*patch,v+.11*cloud,w+.06*fine,size,phase)
   // Interlocking microfurrows. Break the ridges with the same low
   // frequency fields so the grain never turns into a regular grid.
   const furrow=abs(noise(u+.22*cloud,v*1.46+.48*fine,w,2.06))-.286
   tone-=.328*pore+.091*folds+.075*damp-.064*detail*furrow*field
   o.height+=-.99*folds+1.53*vein+detail*(4.3*drop+1.29*field*furrow)-4.25*pore
   o.roughness+=.154*pore+.073*detail*field*furrow
   blood+=.03*folds+.052*tip*patch
   o.red=tone+.42*blood-.9*vein+.12*warm-.048*under
   o.green=tone-.83*blood-.3*vein-.15*warm-.024*under
   o.blue=tone-.51*blood-.083*vein-.21*warm+.078*under
  }else{
   o.red=tone+.42*blood
   o.green=tone-.83*blood
   o.blue=tone-.51*blood
  }
  o.roughness=min(.79,max(.185,o.roughness))
  return o
 }
}
