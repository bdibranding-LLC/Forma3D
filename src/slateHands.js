import {Vector3} from 'three'
import {influenceBuffer,jointsFor,ramp,scanHandPoint} from './scanAnatomy.js'
import {digits,phalanges} from './slateDigits.js'
import {scanNormals} from './scanOral.js'

// Subdivide the closed cage and its attachment weights together.
// Every web and the base of the thumb share edges with the palm.
function subdivide(points,quads){
 const n=points.length
 const values=points.map(p=>p.map(()=>0)),valence=new Uint8Array(n)
 const edges=new Map(),out=[]
 const sum=(a,b,f)=>{for(let k=0;k<a.length;k++)a[k]+=f*b[k]}
 const edge=(i,j,center)=>{
  const key=Math.min(i,j)*n+Math.max(i,j)
  let index=edges.get(key)
  if(index===undefined){
   index=values.length
   edges.set(key,index)
   values.push(points[i].map((v,k)=>(v+points[j][k])*.25))
  }
  sum(values[index],center,.25)
  return index
 }
 for(const ids of quads){
  const face=values.length,center=points[ids[0]].map(()=>0)
  for(const i of ids)sum(center,points[i],1/ids.length)
  values.push(center)
  const ring=ids.map((i,k)=>edge(i,ids[(k+1)%ids.length],center))
  for(let k=0;k<ids.length;k++){
   const i=ids[k]
   valence[i]++
   sum(values[i],center,1)
   sum(values[i],points[ids[(k+1)%ids.length]],1)
   out.push([i,ring[k],face,ring[(k+ids.length-1)%ids.length]])
  }
 }
 for(let i=0;i<n;i++){
  const d=valence[i],p=values[i]
  for(let k=0;k<p.length;k++)p[k]=p[k]/(d*d)+(1-2/d)*points[i][k]
 }
 return [values,out]
}

const mix=(x,y,t)=>x+(y-x)*t
const gaussian=(x,r)=>Math.exp(-((x/r)**2))
const sin=Math.sin,cos=Math.cos
const thumb=phalanges.Thumb
// Linear interpolation along the bones keeps every joint centre on
// its anatomical pivot, even though the fingers have different lengths.
function center(ray,y){
 const i=y<ray[1][1]?0:y<ray[2][1]?1:2
 const a=ray[i],b=ray[i+1],t=(y-a[1])/(b[1]-a[1])
 return [mix(a[0],b[0],t),mix(a[2],b[2],t)]
}

// An eight-sided section wraps a finger, continuing from two metacarpal
// columns on each face of the palm. Chamfered bevels round the tips.
function handCage(){
 const points=[],faces=[]
 function vertex(x,y,z,ray=-1,share=1){
  return points.push([x,y,z,...digits.map((_,i)=>i===ray?share:0)])-1
 }
 function strip(a,b,omit=[]){
  for(let i=0;i<a.length;i++){
   if(omit.includes(i))continue
   const j=(i+1)%a.length
   faces.push([a[i],b[i],b[j],a[j]])
  }
 }
 const rows=[]
 // Distance from wrist, half breadth, dorsal height, palmar depth.
 const profile=[[-42,35,26,25],[-19,34,23,24],[0,34,23,22],[21,37,21,21],
  [44,42,19,19],[66,45,18,16],[80,46,17,15],[93,46,16,14],[106,46,14,13]]
 const span=[45,33,21.5,10,-1.5,-12.5,-23.5,-33.5,-43.5]
 const webDepth=[-1,3,1,4,0,0,-6,-8,-14]
 for(const [row,[h,w,d,v]] of profile.entries()){
  const front=[],back=[],join=[]
  const out=ramp(h,22,88),base=ramp(h,68,104)
  for(let i=0;i<9;i++){
   const u=1-i/4,z=mix(w*u,span[i],out)
   const y=h+base*webDepth[i]
   const taper=Math.sqrt(1-(.9-.12*out)*u*u)
   const arch=out*(1.65+1.8*u-6*u*u)
   const knuckle=i%2===1?1:-.5
   const thenar=gaussian(h-49,28)*gaussian(u-.68,.42)
   const hypothenar=gaussian(h-54,31)*gaussian(u+.68,.49)
   const bulge=knuckle*(.73*out+1.76*gaussian(h-94,9))
   const roll=i===0?-1:i===8?1:0
   const finger=i%2?(i+1)/2:0
   const weight=finger?base*.99:0
   const a=vertex(arch+d*taper+bulge,y,z+roll*(4.4-out*3),finger,weight)
   const b=vertex(arch-v*taper-13*thenar-8*hypothenar-1.1*base*knuckle,
    y+base*4,z+roll*(4-out*2.5),finger,weight)
   points[b][3]=thenar*.57
   const skinWeb=id=>{
    if(finger||!base)return
    const count=roll?1:2
    if(i>0)points[id][3+i/2]=base*.69/count
    if(i<8)points[id][4+i/2]=base*.69/count
   }
   skinWeb(a)
   skinWeb(b)
   front.push(a);back.push(b)
   if(row===profile.length-1||i===0||i===8){
    join[i]=vertex(arch,y+base*(roll?1:-2),z-roll*(1.85+.38*out))
    skinWeb(join[i])
   }
  }
  const loop=[...front,join[8],...back.slice().reverse(),join[0]]
  if(row===0)faces.push(loop)
  else strip(rows.at(-1).loop,loop,(row===4||row===5)?[17,18]:[])
  rows.push({loop,front,back,join})
 }
 const tip=rows.at(-1)
 for(let i=0;i<4;i++){
  const ray=phalanges[digits[i+1]],k=i*2
  let ring=[...tip.front.slice(k,k+3),tip.join[k+2],...tip.back.slice(k,k+3).reverse(),tip.join[k]]
  const p=ray[1][1],d=ray[2][1],end=ray[3][1],scale=[1,1.025,.956,.856][i]
  const stations=[[ray[0][1]+19,11.8,10.9],[p-11,10.3,9.63],[p-5,10.55,9.9],[p,11.21,10.32],
   [p+4,10.83,10.17],[p+10,9.62,9.17],[d-4,9.04,8.95],[d,9.32,9.16],
   [d+4,8.85,8.59],[end-9,8.35,8.9],[end-5,7.73,8.5],[end-2,6.12,7.36],
   [end,3.8,5.7],[end+.48,1.5,2.86]]
  for(const [y,rx,rz] of stations){
   const [x,z]=center(ray,y)
   const next=ring.map((_,j)=>{
    const a=(j-1)*Math.PI/4,px=cos(a),pz=-sin(a)
    const pad=ramp(y,d,end)
    return vertex(x+scale*rx*px-pad*(.85+Math.max(0,px)*.64),y,
     z+scale*rz*pz,i+1)
   })
   strip(ring,next)
   ring=next
  }
  faces.push(ring.reverse())
 }
 // Open the thenar eminence diagonally, with the thumb pad turned in
 // toward the first finger. The thumbnail faces out toward the viewer.
 const patch=rows.slice(3,6).map(({back,join})=>[back[1],back[0],join[0]])
 let ring=[...patch[0],patch[1][2],...patch[2].reverse(),patch[1][0]]
 for(const [y,r,h] of [[59,15.2,15.6],[67,14.3,14.4],[72,13.9,13.45],[84,12.1,12.04],
  [89,12.5,12.48],[94,12.8,12.38],[99,11.6,11.52],[108,11.2,11.95],
  [114,10.38,11.2],[118,8.2,9.64],[120,5.39,7.03],[120.51,2.2,3.7]]){
  const [x,z]=center(thumb,y)
  const next=ring.map((_,j)=>{
   const a=(j-3)*Math.PI/4,n=r*cos(a),b=h*sin(a)
   return vertex(x+.513*n+.767*b,y-.193*n+.562*b,z+.836*n-.312*b,0)
  })
  strip(ring,next)
  ring=next
 }
 faces.push(ring.reverse())
 const used=[...new Set(faces.flat())],renumber=new Map(used.map((id,i)=>[id,i]))
 return [used.map(i=>points[i]),faces.map(f=>f.map(i=>renumber.get(i)))]
}

// Tendons on the back of the hand, knuckle folds, palm lines and
// softer, lighter pads. Colour and relief stay in bind coordinates.
const linear=value=>((value/255+.055)/1.055)**2.4
function skin(point,normal,light){
 const [x,y,z]=point
 let ray=-1,share=0
 for(let i=0;i<5;i++)if(point[i+3]>share){share=point[i+3];ray=i}
 const active=ramp(share,.04,.91)
 const back=ramp(normal[0],-.3,.78),pad=ramp(normal[0],.23,-.84)
 const grain=sin(18.23*x+12.86*y+17.11*z)*cos(11.68*y-7.15*z+x)
 let height=0,fold=0,dark=0,flush=0,palm=pad
 if(ray!==-1){
  const digit=phalanges[digits[ray]]
  const local=ray===0?.83*(y-93)+93-.35*(x+38)+.4*(z-63):y
  if(!ray)palm=mix(pad,ramp(normal[2],.35,-.8),active)
  const u=ray===0?x+37:z-center(digit,y)[1]
  const bend=local+.024*u*u+.23*sin(u)
  for(const joint of [digit[1][1],digit[2][1]]){
   const h=bend-joint
   const line=gaussian(h,.76)+.54*gaussian(h-2.32,.69)+.38*gaussian(h+2,.67)
   fold+=active*line*(.4+.58*palm)
   height-=active*line*.31
   dark+=active*gaussian(h,6.5)*(.5+.5*back)
  }
  const end=digit[3][1]
  flush=active*ramp(y,end-23,end-5)
 }
 if(y<122){
  for(const [i,name] of digits.entries()){
   if(!i)continue
   const [,cy,cz]=phalanges[name][0]
   const offset=z-cz*mix(.49,1,ramp(y,0,cy))
   const rise=gaussian(offset,3.8)*gaussian(y-63,32)
   height+=back*(.94*rise+1.93*gaussian(y-cy,8.6)*gaussian(offset,7))*ramp(y,119,103)
   dark+=back*gaussian(y-cy,9)*gaussian(offset,8)*ramp(y,119,103)
  }
  const life=gaussian(z-4-.011*(y-37)**2,1.25)*gaussian(y-52,29)
  const lines=pad*ramp(share,.99,.37)*(life+.93*gaussian(y-71-.23*z-.004*z*z,1.25)*gaussian(z,29)+
   .78*gaussian(y-84+.14*z+.003*z*z,1.13)*gaussian(z+16,23)+
   .62*gaussian(y-13+.008*z*z,1.07)+.5*gaussian(y-8+.002*z*z,.95))
  height-=.92*lines
  fold+=lines
 }
 const shade=1-.124*dark-.174*fold+.038*grain+.028*sin(.37*x+.23*y+.14*z)+.032*cos(.075*y+.124*z)
 const warm=ramp(y,-16,46)
 const rgb=light?[198+16*palm+8*flush+3*warm,151+8*palm+2*flush+2*warm,136+10*palm+warm]:
  [133+45*palm+11*flush+4*warm,90+34*palm+4*flush+3*warm,72+29*palm+2*flush+2*warm]
 return {height:height+.056*grain,rgb:rgb.map(v=>linear(v*shade)),roughness:.57+.047*palm+.028*grain}
}

function sculpt(light){
 let [points,faces]=handCage()
 for(let i=0;i<3;i++)[points,faces]=subdivide(points,faces)
 const indices=new Uint32Array(faces.length*6)
 let k=0
 for(const [a,b,c,d] of faces){
  indices[k++]=a;indices[k++]=b;indices[k++]=c
  indices[k++]=a;indices[k++]=c;indices[k++]=d
 }
 // In local coordinates Y points down, reversing the winding.
 const p=Float32Array.from(points.flatMap(v=>v.slice(0,3)))
 const normals=scanNormals(p,indices)
 const colors=[],roughness=[]
 for(let i=0;i<points.length;i++){
  const normal=[-normals[3*i],-normals[3*i+1],-normals[3*i+2]]
  const {height,rgb,roughness:r}=skin(points[i],normal,light)
  for(let j=0;j<3;j++)points[i][j]+=height*normal[j]
  colors.push(...rgb)
  roughness.push(r)
 }
 return {points,indices,colors,roughness}
}

// Fit a curved nail to the actual subdivided pad. Projecting in each
// distal bone's frame also handles the opposed orientation of the thumb.
function nails(surface,light){
 const points=[],indices=[],colors=[],roughness=[]
 for(const [d,name] of digits.entries()){
  const ray=phalanges[name],tip=new Vector3(...ray[3])
  const axis=tip.clone().sub(new Vector3(...ray[2])).normalize()
  const across=axis.clone().cross(d?new Vector3(1,0,0):new Vector3(.51,-.19,.84)).normalize()
  const normal=across.clone().cross(axis)
  const local=surface.points.map(p=>{
   if(p[3+d]<.98||p[1]<ray[2][1]-5)return null
   const delta=new Vector3(p[0],p[1],p[2]).sub(tip)
   return [delta.dot(axis),delta.dot(across),delta.dot(normal)]
  })
  const triangles=[]
  for(let i=0;i<surface.indices.length;i+=3){
   const a=local[surface.indices[i]],b=local[surface.indices[i+1]],c=local[surface.indices[i+2]]
   if(!a||!b||!c)continue
   const ux=b[0]-a[0],uy=b[1]-a[1],vx=c[0]-a[0],vy=c[1]-a[1]
   const det=ux*vy-uy*vx
   if(Math.abs(det)>1e-8)triangles.push({a,b,c,ux,uy,vx,vy,det})
  }
  function height(x,y){
   let top=-Infinity
   for(const {a,b,c,ux,uy,vx,vy,det} of triangles){
    const u=((x-a[0])*vy-(y-a[1])*vx)/det
    if(u<0||u>1)continue
    const v=((y-a[1])*ux-(x-a[0])*uy)/det
    if(v<0||u+v>1)continue
    top=Math.max(top,a[2]+u*(b[2]-a[2])+v*(c[2]-a[2]))
   }
   if(!Number.isFinite(top))throw Error('Unfitted '+name+' nail.')
   return top
  }
  const acrossSteps=18,rows=21
  const width=[7.5,5.46,5.55,5.24,4.41][d],length=[16,12.9,13.6,12.9,10.9][d]
  for(let j=0;j<=rows;j++)for(let k=0;k<=acrossSteps;k++){
   const u=2*k/acrossSteps-1,v=j/rows
   const a=-2.47-length*(1-v)+u*u*(1.86-3.12*v)
   const b=width*u*(1-.126*(2*v-1)**4)
   const edge=Math.min((1-Math.abs(u))*width,v*length,(1-v)*length)
   const h=height(a,b)+mix(-.14,.39,ramp(edge,0,.83))+.19*(1-u*u)
   const p=tip.clone().addScaledVector(axis,a).addScaledVector(across,b).addScaledVector(normal,h)
   const i=points.push([p.x,p.y,p.z,...digits.map((_,k)=>Number(k===d))])-1
   const lunula=ramp(v+.12*u*u,.19,.045),rim=ramp(v+.021*u*u,.91,.966)
   const shade=.83+.17*ramp(edge,0,1.5)
   const rgb=light?[211+15*lunula+28*rim,158+21*lunula+54*rim,151+21*lunula+51*rim]:
    [184+17*lunula+46*rim,126+21*lunula+71*rim,111+20*lunula+67*rim]
   colors.push(...rgb.map(x=>linear(x*shade)))
   roughness.push(.34+.043*rim)
   if(j&&k){
    const prev=i-acrossSteps-1
    indices.push(prev-1,i-1,prev,prev,i-1,i)
   }
  }
 }
 return {points,indices,colors,roughness}
}

function bindHands({point,joints},{points,indices,colors,roughness},nail=false){
 const length=points.length
 const p=new Float32Array(length*6),faces=new Uint32Array(indices.length*2)
 const tint=new Float32Array(p.length),rough=new Float32Array(2*length)
 const {joint,weight,add,finish}=influenceBuffer(2*length)
 for(const [k,side] of ['Right','Left'].entries()){
  const start=k*length,sign=k?1:-1,key=side+'Hand'
  const wrist=joints.indexOf(key),forearm=joints.indexOf(side+'LowerArm')
  const roots=digits.map(d=>joints.indexOf(key+d+1))
  tint.set(colors,3*start)
  rough.set(roughness,start)
  for(let i=0;i<length;i++){
   const q=points[i],v=i+start
   const xyz=point(sign,q)
   for(let j=0;j<3;j++)p[3*v+j]=xyz[j]*.001
   let remaining=1
   for(let f=0;f<5;f++){
    const share=q[f+3]
    if(share<.00001)continue
    const ray=phalanges[digits[f]]
    const y=f?q[1]:93-.35*(q[0]+38)+.83*(q[1]-93)+.4*(q[2]-63)
    const amount=nail?1:share*(f?ramp(y,ray[0][1]-17,ray[0][1]+6):1)
    const pip=nail?1:ramp(y,ray[1][1]-8.4,ray[1][1]+8.4)
    const dip=nail?1:ramp(y,ray[2][1]-6.7,ray[2][1]+6.7)
    add(roots[f],amount*(1-pip))
    add(roots[f]+1,amount*pip*(1-dip))
    add(roots[f]+2,amount*dip)
    remaining-=amount
   }
   const turn=ramp(q[1],-34,16)
   add(wrist,remaining*turn)
   add(forearm,remaining*(1-turn))
   finish(v)
  }
  for(let i=0;i<indices.length;i+=3){
   const j=i+k*indices.length
   faces[j]=start+indices[i]
   faces[j+1]=start+indices[i+(k?1:2)]
   faces[j+2]=start+indices[i+(k?2:1)]
  }
 }
 return {indices:faces,attrs:{POSITION:p,NORMAL:scanNormals(p,faces),COLOR_0:tint,
  _FORMA_SKIN:new Float32Array(2*length).fill(nail?.08:1),_FORMA_ROUGHNESS:rough,JOINTS_0:joint,WEIGHTS_0:weight}}
}

// Reuse the same watertight palm, nail beds and skin weights for
// artist-requested replacements on an imported humanoid.
export function articulatedHands(rig,light){
 const surface=sculpt(light)
 return [bindHands(rig,surface),bindHands(rig,nails(surface,light),true)]
}

export function scanHands(name){
 return articulatedHands({point:(sign,q)=>scanHandPoint(name,sign,q),joints:jointsFor(name)},name==='Juniper')
}
