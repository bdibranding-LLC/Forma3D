import * as THREE from 'three'

// Build in millimetres in the wrist frame. Y points up the forearm and Z
// through the face of the watch. The bridge and viewer share these indexed
// meshes, with just one draw call per finish, including the smallest details.
const tau=2*Math.PI, V=THREE.Vector3
const {sin,cos}=Math

class Part {
 constructor(name,color,metalness,roughness){
  this.material=new THREE.MeshStandardMaterial({name,color,metalness,roughness})
  this.p=[];this.n=[];this.ids=[]
 }
 vertex(x,y,z,nx,ny,nz){
  this.p.push(x*.001,y*.001,z*.001)
  this.n.push(nx,ny,nz)
  return this.p.length/3-1
 }
 quad(a,b,c,d){this.ids.push(a,b,d,b,c,d)}
 add(group){
  if(!this.ids.length)return
  const geo=new THREE.BufferGeometry()
  geo.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3))
  geo.setAttribute('normal',new THREE.Float32BufferAttribute(this.n,3))
  geo.setIndex(this.ids)
  const mesh=new THREE.Mesh(geo,this.material)
  mesh.name=this.material.name
  group.add(mesh)
 }
}

// A rounded rectangle in counterclockwise order with analytic edge normals.
function outline(w,h,r,n){
 const path=[]
 for(let q=0;q<4;q++){
  const x=(q===0||q===3?1:-1)*(w/2-r)
  const y=(q<2?1:-1)*(h/2-r)
  for(let i=0;i<=n;i++){
   const t=(q+i/n)*tau/4
   path.push([x+r*cos(t),y+r*sin(t),cos(t),sin(t)])
  }
 }
 return path
}
const round=(r,n)=>Array.from({length:n},(_,i)=>{
 const t=tau*i/n
 return [r*cos(t),r*sin(t),cos(t),sin(t)]
})

// Profile values are inset and height. Split the bevels from flat faces so
// the polished edges catch the light without disturbing the dial normals.
function profile(part,path,sections,fill=true,x=0,y=0){
 const count=path.length
 for(let k=1;k<sections.length;k++){
  const [u,z]=sections[k-1],[v,h]=sections[k]
  const len=Math.hypot(h-z,v-u),side=(h-z)/len,top=(v-u)/len
  const base=part.p.length/3
  path.forEach(([a,b,n,m],i)=>{
   part.vertex(x+a-u*n,y+b-u*m,z,n*side,m*side,top)
   part.vertex(x+a-v*n,y+b-v*m,h,n*side,m*side,top)
   const p=base+2*i,q=base+2*((i+1)%count)
   part.quad(p,q,q+1,p+1)
  })
 }
 if(fill)for(const sign of [-1,1]){
  const [u,z]=sign<0?sections[0]:sections.at(-1)
  const c=part.vertex(x,y,z,0,0,sign)
  path.forEach(([a,b,n,m],i)=>{
   const p=part.vertex(x+a-u*n,y+b-u*m,z,0,0,sign)
   const q=c+1+(i+1)%count
   if(sign>0)part.ids.push(c,p,q)
   else part.ids.push(c,q,p)
  })
 }
}
function disc(part,x,y,z,r,h,n=24){
 profile(part,round(r,n),[[0,z],[0,z+h]],true,x,y)
}

// Raised baton, watch hand or LCD segment. Angles run clockwise from 12.
function bar(part,x,y,z,w,h,d,angle=0){
 const a=cos(angle),b=sin(angle)
 const X=[a,-b,0],Y=[b,a,0],Z=[0,0,1]
 const axes=[X,Y,Z],extent=[w/2,h/2,d/2]
 for(let k=0;k<3;k++)for(const s of [-1,1]){
  const start=part.p.length/3
  for(const [i,j] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
   const off=[x,y,z+d/2]
   for(const [dim,sign] of [[k,s],[(k+1)%3,i*s],[(k+2)%3,j]])
    for(let l=0;l<3;l++)off[l]+=extent[dim]*axes[dim][l]*sign
   part.vertex(...off,...axes[k].map(v=>v*s))
  }
  part.quad(start,start+1,start+2,start+3)
 }
}

// Parameterize by arc length so beads and bracelet links meet evenly around
// an oval opening. Offsets run along the ellipse normal, preserving thickness.
function wrist(rx,rz){
 const divisions=512,table=[0]
 for(let i=0;i<divisions;i++){
  const t=tau*(i+.5)/divisions
  table.push(table[i]+Math.hypot(rx*cos(t),rz*sin(t))*tau/divisions)
 }
 const length=table[divisions]
 function frame(distance){
  const s=THREE.MathUtils.euclideanModulo(distance,length)
  let lo=0,hi=divisions
  while(hi-lo>1){
   const mid=(lo+hi)>>1
   if(table[mid]>s)hi=mid
   else lo=mid
  }
  const t=tau*(lo+(s-table[lo])/(table[hi]-table[lo]))/divisions
  const x=rx*sin(t),z=rz*cos(t)
  const norm=Math.hypot(rz*sin(t),rx*cos(t))
  return {x,z,nx:rz*sin(t)/norm,nz:rx*cos(t)/norm}
 }
 return {frame,length,rx,rz}
}

// Sweep a section in the Y/radial plane. Straps have rounded edges and
// trims, and short sections close both ends for clasps and machined links.
function wrap(part,fit,width,depth,height,y=0,start=0,end=fit.length,edge=.2){
 const loop=end-start===fit.length
 const steps=Math.ceil((end-start)/2.3)
 const path=outline(width,depth,Math.min(edge,.46*width,.46*depth),2)
 const n=path.length
 let last=0
 for(let j=0;j<=steps;j++){
  const {x,z,nx,nz}=fit.frame(start+(end-start)*j/steps)
  const base=part.p.length/3
  path.forEach(([u,v,ny,h],i)=>{
   const dist=height+v
   const a=part.vertex(x+nx*dist,y+u,z+nz*dist,nx*h,ny,nz*h)
   const b=base+(i+1)%n
   if(j)part.quad(last+i,last+(i+1)%n,b,a)
  })
  last=base
  if(!loop&&(j===0||j===steps)){
   const s=j===0?-1:1
   const c=part.vertex(x+nx*height,y,z+nz*height,s*nz,0,-s*nx)
   path.forEach(([u,v],i)=>{
    const a=part.vertex(x+nx*(height+v),y+u,z+nz*(height+v),s*nz,0,-s*nx)
    const b=c+1+(i+1)%n
    if(s>0)part.ids.push(c,a,b)
    else part.ids.push(c,b,a)
   })
  }
 }
}

// Alternately incline adjacent oval links so each passes through the next.
// The wire follows the wrist as it turns, including on the underside.
function chain({metal,band},fit){
 const count=4*Math.round(fit.length/27.2),pitch=fit.length/count
 const up=new V(0,1,0),steps=24,n=8
 for(let k=0;k<count;k++){
  const part=k%4===0?band:metal
  const sign=k%2?1:-1
  const base=part.p.length/3
  for(let j=0;j<steps;j++){
   const a=tau*j/steps,dx=pitch*.643,dy=2.49
   const {x,z,nx,nz}=fit.frame(k*pitch+dx*cos(a))
   const radial=new V(nx,0,nz),axis=new V(nz,0,-nx)
   const minor=up.clone().addScaledVector(radial,sign).normalize()
   const p=new V(x,0,z).addScaledVector(radial,2.82).addScaledVector(minor,dy*sin(a))
   const u=axis.clone().multiplyScalar(dy*cos(a)).addScaledVector(minor,dx*sin(a)).normalize()
   const v=new V().crossVectors(axis,minor)
   for(let i=0;i<n;i++){
    const t=tau*i/n
    const normal=u.clone().multiplyScalar(cos(t)).addScaledVector(v,sin(t))
    part.vertex(...p.clone().addScaledVector(normal,.78),...normal)
    const a=base+j*n+i,b=base+j*n+(i+1)%n
    const next=q=>base+(q-base+n)%(n*steps)
    part.quad(a,next(a),next(b),b)
   }
  }
 }
}

function beads({metal,band},fit){
 const count=Math.round(fit.length/6.45),spacers=Math.round(count/5)
 const n=14,rings=9
 wrap(metal,fit,1.5,1.52,2.98,0,0,fit.length,.7)
 for(let k=0;k<count;k++){
  const {x,z,nx,nz}=fit.frame(k*fit.length/count)
  const spacer=Math.floor(k*spacers/count)!==Math.floor((k-1)*spacers/count)
  const part=spacer?metal:band
  const r=spacer?2.43:2.81
  const center=new V(x+nx*2.98,0,z+nz*2.98)
  const axis=new V(nz,0,-nx)
  // The metallic spacers are turned oblate while the stones stay round.
  const width=spacer?2.2:2.99
  const top=part.vertex(...center.clone().addScaledVector(axis,width),...axis)
  const bottom=part.vertex(...center.clone().addScaledVector(axis,-width),...axis.clone().negate())
  for(let j=1;j<rings;j++){
   const angle=tau*.5*j/rings,base=part.p.length/3
   for(let i=0;i<n;i++){
    const a=tau*i/n
    const radial=new V(nx*sin(a),cos(a),nz*sin(a))
    const p=center.clone().addScaledVector(axis,width*cos(angle)).addScaledVector(radial,r*sin(angle))
    const normal=axis.clone().multiplyScalar(cos(angle)/width).addScaledVector(radial,sin(angle)/r).normalize()
    const ix=part.vertex(...p,...normal),next=base+(i+1)%n
    if(j===1)part.ids.push(top,ix,next)
    else part.quad(ix-n,ix,next,next-n)
    if(j===rings-1)part.ids.push(bottom,next,ix)
   }
  }
 }
}

function cuff({metal,band},fit){
 const a=10-fit.length/2,b=-a
 wrap(metal,fit,9.3,2.22,1.25,0,a,b,.65)
 wrap(band,fit,6.6,1.18,2.63,0,a+1.8,b-1.8,.38)
 for(const side of [-1,1]){
  wrap(metal,fit,.66,.75,2.61,side*3.72,a+.5,b-.5)
  wrap(metal,fit,9.45,3.1,1.7,0,side*a-1,side*a+1,.8)
 }
 // Short polished ribs break up a brushed central inset.
 const spacing=(b-a-9)/Math.round((b-a-9)/10)
 for(let s=a+4.5;s<=b-4.49;s+=spacing)
  wrap(metal,fit,5.1,.51,3.19,0,s-.33,s+.33)
}

function atArc(part,fit,s,make){
 const {x,z,nx,nz}=fit.frame(s)
 const start=part.p.length
 make()
 for(let i=start;i<part.p.length;i+=3){
  const [a,b,c]=[part.p[i],part.p[i+2],part.n[i]]
  part.p[i]=x*.001+a*nz+b*nx
  part.p[i+2]=z*.001-a*nx+b*nz
  part.n[i]=c*nz+part.n[i+2]*nx
  part.n[i+2]=-c*nx+part.n[i+2]*nz
 }
}
function strap({metal,band,trim},fit,style){
 const digital=style==='digital',diver=style==='diver'
 const y=digital?11:9.5
 wrap(band,fit,y*2,diver?1.52:2.15,diver?.91:1.22,0,16.6,fit.length-16.6,.55)
 const length=fit.length-40
 if(diver){
  const count=Math.round(length/6),step=length/count
  for(let i=0;i<count;i++){
   const s=20+i*step
   for(const side of [-1,1])
    wrap(metal,fit,5.4,2.41,1.42,side*6.97,s+.1,s+step-.1,.38)
   wrap(band,fit,8.21,2.21,1.73,0,s+.27,s+step+.08,.38)
  }
 }else if(digital){
  for(let s=21;s<fit.length-20;s+=4.2)
   wrap(band,fit,17.8,1.03,2.39,0,s-.9,s+.9,.48)
 }else{
  for(let s=21;s<fit.length-19;s+=3.25){
   for(const side of [-1,1])
    atArc(trim,fit,s,()=>bar(trim,0,side*7.9,2.11,1.93,.34,.31))
  }
  for(let i=-2;i<=2;i++)
   atArc(trim,fit,fit.length*.34+i*5,()=>disc(trim,0,0,2.23,.82,.12,12))
 }
 // The clasp and its two narrow keepers are on the underside.
 const mid=fit.length*.55
 wrap(metal,fit,y*2+1,1.43,diver?3.24:3.04,0,mid-6,mid+6,.54)
 for(const side of [-1,1]){
  const s=mid+side*7.27
  wrap(diver?metal:band,fit,y*2+1.4,3.39,2.01,0,s-.77,s+.77,.58)
 }
}

// Seat each lug into the curved strap instead of floating over its edge.
function lugs({metal},fit,digital){
 const {rz,rx}=fit
 // A transverse spring bar carries the strap between the lugs, including
 // on smaller wrists where the strap turns sharply beneath the case.
 for(const side of [-1,1]){
  const {x,z,nx,nz}=fit.frame(18*side)
  const half=digital?13.14:11.72
  const start=metal.p.length
  disc(metal,0,0,-half,1.14,2*half,16)
  for(let i=start;i<metal.p.length;i+=3){
   metal.p[i]+=(x+nx*1.54)*.001
   const y=metal.p[i+1],n=metal.n[i+1]
   metal.p[i+1]=-metal.p[i+2]
   metal.p[i+2]=(z+nz*1.54)*.001+y
   metal.n[i+1]=-metal.n[i+2]
   metal.n[i+2]=n
  }
 }
 for(const side of [-1,1])for(const edge of [-1,1]){
  const y=(digital?11.68:10.26)*edge
  const h=rz*(1-Math.sqrt(Math.max(0,1-(18/rx)**2)))
  const pitch=Math.atan2(h+2,9)
  const start=metal.p.length
  const length=9/cos(pitch)
  profile(metal,outline(length,2.76,.58,3),[[.27,0],[0,.27],[0,3.42],[.29,3.71]],true,0,y)
  const a=cos(pitch),b=sin(pitch)*side
  for(let i=start;i<metal.p.length;i+=3){
   const x=metal.p[i],z=metal.p[i+2]
   metal.p[i]=.0142*side+x*a+z*b
   metal.p[i+2]=(rz+1.68-h*.5)*.001-x*b+z*a
   const n=metal.n[i],m=metal.n[i+2]
   metal.n[i]=n*a+m*b
   metal.n[i+2]=-n*b+m*a
  }
 }
}
function analog(parts,z,sport){
 const {metal,dial,ink,trim,red}=parts
 const r=sport?17.8:17,path=round(r,72)
 profile(metal,path,[[1,z+.18],[.35,z+1.06],[.35,z+5.82],[0,z+6.16],
  [0,z+7.79],[.43,z+8.22],[1.03,z+8.22],[1.3,z+7.89],[1.3,z+6.1]],false)
 disc(metal,0,0,z+.18,r-1,1.06,64)
 disc(dial,0,0,z+5.89,r-1.12,.62,72)
 if(sport){
  // Contrasting bezel insert, minute track and luminous quadrant marks.
  profile(trim,path,[[1.17,z+6.39],[1.17,z+7.95],[1.36,z+8.18],[4,z+8.18],[4.3,z+7.86],[4.3,z+6.38]],false)
  profile(metal,path,[[4.2,z+6.41],[4.2,z+7.91],[4.65,z+7.91],[4.65,z+6.41]],false)
 }else{
  profile(metal,path,[[1.21,z+6.31],[1.21,z+7.9],[1.88,z+7.45],[1.88,z+6.32]],false)
 }
 const tick=(m,t,radius,w,length,h,depth=.09)=>
  bar(m,radius*sin(t),radius*cos(t),z+h,w,length,depth,t)
 for(let i=0;i<60;i++){
  const t=tau*i/60
  if(sport)tick(metal,t,15.08,i%5?.18:.58,i%5?.6:1.84,8.17,.09)
  else tick(ink,t,14.09,i%5?.17:.36,i%5?.67:1.06,6.50)
  if(i%5)continue
  if(sport && i%15){
   for(const [part,radius,height] of [[metal,.96,6.5],[ink,.71,6.68]])
    disc(part,11.11*sin(t),11.11*cos(t),z+height,radius,.20,16)
  }else{
   const split=sport?.097:.064
   for(const extra of i===0?[-split,split]:[0]){
    tick(metal,t+extra,sport?10.96:11.75,sport?1.51:1.05,sport?3:3.21,6.50,.27)
    tick(ink,t+extra,sport?10.96:11.75,sport?.88:.56,2.5,6.76)
   }
  }
 }
 // Fixed display at 10:08. Stack the hands on distinct levels.
 for(const [t,len,w,h] of [[10.13,7.6,1.66,6.94],[1.6,10.54,1.11,7.23]]){
  const angle=t*tau/12
  tick(metal,angle,(len-1)/2,w,len+1,h,.18)
  tick(ink,angle,len/2+.34,w*.47,len-1.53,h+.17,.09)
 }
 tick(red,tau*22/60,4.21,.28,14.75,7.58,.14)
 disc(metal,0,0,z+7.67,.84,.32)
 disc(red,0,0,z+7.95,.44,.14)
 // Milled crown beneath the six marker.
 bar(metal,0,-r-.34,z+3.16,4.9,1.3,2.82)
 for(let i=-3;i<=3;i++)bar(metal,.68*i,-r-.32,z+3.05,.37,1.6,3.04)
}

function digital({metal,dial,trim,ink},z){
 const frame=outline(36,30.6,6.2,6)
 profile(metal,frame,[[2,z+.16],[.72,z+1.43],[.72,z+4.9],[0,z+5.62],[0,z+7.52],
  [.89,z+8.41],[2.09,z+8.41],[2.41,z+8.08],[2.41,z+6.33]],false)
 profile(metal,outline(32,26.6,4.2,6),[[0,z+.16],[0,z+.77]])
 // Cut a real window through the bezel. A solid backing just 0.08 mm
 // below the LCD can bleed through the panel at the viewer's depth precision.
 const outer=outline(32,26.65,4.2,5),screen=outline(27.1,19.4,2.4,5)
 profile(trim,outer,[[.6,z+5.99],[0,z+6.61],[0,z+7.61],[.41,z+8.02]],false)
 profile(trim,screen,[[0,z+8.02],[0,z+7.85]],false)
 for(const [height,inset,sign] of [[8.02,.41,1],[5.99,.6,-1]]){
  const base=trim.p.length/3
  outer.forEach(([x,y,nx,ny],i)=>{
   const p=trim.vertex(x-inset*nx,y-inset*ny,z+height,0,0,sign)
   trim.vertex(screen[i][0],screen[i][1],z+height,0,0,sign)
   const q=base+2*((i+1)%outer.length)
   if(sign>0)trim.quad(p,q,q+1,p+1)
   else trim.quad(p,p+1,q+1,q)
  })
 }
 profile(dial,screen,[[0,z+5.99],[0,z+7.85]])
 for(const side of [-1,1]){
  for(const x of [-9,9]){
   bar(metal,x,side*15.33,z+3.22,7,2.64,2.78)
   bar(trim,x,side*16.66,z+3.44,5.88,.2,2.19)
  }
  for(const x of [-13.77,13.77]){
   disc(metal,x,side*10.74,z+8.0,.87,.17,16)
   bar(trim,x,side*10.74,z+8.16,1.32,.29,.05,.72)
  }
 }
 // Seven-segment geometry reads the same in Blender and in the viewer.
 const segments=[[0,4.6],[2,2.3],[2,-2.3],[0,-4.6],[-2,-2.3],[-2,2.3],[0,0]]
 const display=[[1,2],[0,1,2,3,4,5],[0,1,2,3,4,5],[0,1,2,3,4,5,6]]
 const line=(x,y,w,h)=>bar(ink,x,y,z+7.84,w,h,.33)
 display.forEach((digit,i)=>{
  const origin=[-9.94,-4.19,3.26,9.01][i]
  for(const k of digit){
   const [x,y]=segments[k]
   line(origin+x,y,x?.77:3.65,x?3.96:.83)
  }
 })
 for(const y of [-1.91,1.91])disc(ink,-.49,y,z+7.84,.59,.33,14)
 for(let i=0;i<4;i++)line(7.39+i*1.04,7.07+i*.15,.69,.53+i*.28)
 line(-6.11,7.1,10.27,.39)
 line(0,-7.24,21.56,.25)
}

export function buildWrist(piece,rx,rz){
 if(![rx,rz].every(r=>Number.isFinite(r)&&r>=.020&&r<=.090))
  throw Error('Wrist radius is outside the fitted range.')
 const fit=wrist(rx*1000,rz*1000),group=new THREE.Group()
 const {style,kind,side,roughness}=piece
 const light=new THREE.Color(piece.dial)
 const contrast=light.r*.213+light.g*.715+light.b*.072>.28?'#17212c':'#f6f8ed'
 const watch=kind==='watch',diver=style==='diver'
 const links=diver || style==='chain' || style==='cuff'
 const parts={
  metal:new Part('Metal',piece.metal,.78,roughness),
  band:new Part('Band',piece.band,links?.69:.07,links?roughness:style==='beads'?Math.max(.19,roughness):.57),
  dial:new Part('Dial',piece.dial,.16,.34),
  ink:new Part('Markers',contrast,.09,.36),
  trim:new Part('Trim',style==='classic'?'#d2ba93':'#192027',.27,.42),
  red:new Part('Sweep',diver?'#ff8b36':'#bd4334',.32,.29)
 }
 group.name=side+' '+kind
 if(watch){
  strap(parts,fit,style)
  lugs(parts,fit,style==='digital')
  if(style==='digital')digital(parts,fit.rz)
  else analog(parts,fit.rz,diver)
 }else if(style==='chain')chain(parts,fit)
 else if(style==='beads')beads(parts,fit)
 else if(style==='cuff')cuff(parts,fit)
 else throw Error('Unknown wrist style.')
 for(const part of Object.values(parts))part.add(group)
 return group
}
