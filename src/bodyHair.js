import {portraitHair} from './portraitHair.js'

const {sin,cos,PI,max}=Math
const tau=PI*2

// Every cut shares the sculpt's scalp in millimetres. Geometry and color
// travel in the GLB without an external groom or texture.
export function styleBodyHair(cut,hair,{sheet,loft,skull,ease,mix,bump,portrait,mesh,film}){
 if(cut==='bald')return
 if(portrait)return portraitHair(cut,hair,{mesh,skull,ease,mix,bump,film})
 if(cut==='bob'){
  // Turn the ends under, then continue up the inside. An open-ended skirt
  // or a flat cap across the entire rim would cut across the face.
  sheet('Hair',hair,144,80,(u,v)=>{
   const a=tau*u,front=cos(a),side=sin(a)
   const fringe=ease(.46,.76,front)
   const hem=mix(1555-13*front+3*sin(11*a),1699+6*sin(a*4)-4*side,fringe)
   const inner=v<.3,y=mix(hem,1775,inner?1-v/.3:(v-.3)/.7)
   const [x,,z]=skull(a,max(1664,y))
   const turn=ease(hem,hem+24,y),fade=ease(1775,1750,y)
   const strand=a+.055*sin((y-1600)*.021+2*a)
   const ridges=1.7*sin(23*strand)+.75*cos(39*strand)
   const lift=(inner?7-4*turn:7+turn*(12+ridges+4*bump(y-1592,50)))*fade
   return [x+side*lift,y+(inner?1:13)*ease(1690,1775,y),z+front*lift]
  },{ring:true,caps:true})
  return
 }
 sheet('Hair',hair,128,54,(u,v)=>{
  const a=tau*u,front=cos(a),side=sin(a)
  const edge=1644+70*front+14*bump(front+.97,.27)-17*bump(front-.41,.105)
   +19*bump(front-.14,.2)+5*bump(front-.8,.13)+1.2*sin(a*8)
  const line=cut==='sweep'?edge-15*bump(side+.28,.48)*max(0,front):edge
  const y=mix(line,1775,v),[x,,z]=skull(a,y)
  const lift=ease(0,.055,v),fade=ease(1775,1757,y),crown=ease(1700,1775,y)
  if(cut==='crop'){
   const grain=(.34*sin(a*61+y*.61)+.31*sin(a*83-y*.55)+.23*sin(a*34+y*1.04))*fade
   return [x+side*(1.7+lift*(2+grain))*fade,y+5*crown,z+front*(1.7+lift*(2.5+grain))*fade]
  }
  if(cut==='curls'){
   // Stagger the curls along the scalp and carry the relief over the crown.
   const band=ease(1642,1710,y),r=.28*y+sin(9*a)
   const curl=sin(19*a+.9*cos(r))+cos(r+sin(11*a))+.55*sin(27*a-.43*y)
   const volume=lift*(7+16*band+4*curl)*fade
   return [x+side*(2*fade+volume),y+crown*(30+5*curl*fade),z+front*(2*fade+volume)]
  }
  if(cut==='sweep'){
   const part=side-.55+.32*crown,swoop=ease(1670,1718,y)*ease(-.7,.35,front)
   const locks=cos(22*(a+.52*crown))+.42*sin(39*(a+.50*crown))
   const d=fade*(2+lift*(5+locks+swoop*(16-15*bump(part,.09)-7*side+locks)))
   return [x+side*d-14*crown,y+crown*(22+(locks-11*side)*fade),z+front*d+5*crown]
  }
  const strand=a-.45*side*crown
  const d=fade*(2+lift*(6+1.1*cos(25*strand)+.65*sin(46*strand)))
  return [x+side*d,y+9*crown,z+front*d-9*crown]
 },{ring:true,caps:true})
 if(cut==='bun'){
  loft('Hair knot',hair,[
   [1718,14,-71,-104],[1731,40,-57,-130],[1757,54,-51,-146],
   [1777,52,-48,-142],[1797,40,-49,-124],[1808,18,-62,-103],[1810,4,-75,-84]
  ],(x,y,z,a)=>{
   const fold=sin(13*a+.083*y)+.5*cos(19*a+.117*y)
   const d=fold*2.4*ease(1810,1797,y)
   return [x+sin(a)*d,y,z+cos(a)*d]
  },72,5)
 }
}
