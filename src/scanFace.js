import {ramp} from './scanAnatomy.js'
import {mouthField,mouthShapes} from './scanLips.js'

// All coordinates refer to the captured face in millimetres. Keep the
// paint fixed to the moving tissue, with independent controls for each
// mouth corner and brow. The occluding lids have their own geometry.
export const faceNames=['mouthSmileRight','mouthSmileLeft','cheekSquint','mouthFrown','mouthPress',
 'browInnerUp','browOuterUpRight','browOuterUpLeft','browDown','eyeLookRight','eyeLookLeft','eyeLookUp','eyeLookDown',
 ...mouthShapes]
const bell=(x,w)=>Math.exp(-((x/w)**2))
const gaussian=(x,y,w,h)=>bell(x,w)*bell(y,h)
const eyes=[
 [[-36.35,1586.6,.35],[20.85,1585.15,-.026]],
 [[-31.7,1701.1,.19],[38.75,1699.8,-.27]]
]

function field(first,x,y,z,out,lower){
 out.fill(0)
 const mid=x-(first?-8:4),height=y-(first?1586:1700)
 // Taper all of the targets to zero inside the cut shared by the two
 // skinned surfaces. A cheek must never pull away from the hairline.
 const face=ramp(z,first?36:49,first?71:82)*ramp(Math.abs(mid),first?74:87,first?58:68)*
  ramp(height,80,55)*ramp(height,-130,-106)
 if(!face)return
 const right=mid<0
 const [cx,cy,slope]=eyes[+!first][+!right]
 const u=x-cx,v=y-cy
 // Keep skin adjoining the lid attachment exactly in register with it.
 const socket=ramp(Math.abs(u),17,23)
 const lid=1-(1-socket)*ramp(Math.abs(v),18,12)
 const mask=face*lid
 const write=(i,dx,dy,dz,w=mask)=>{
  out[3*i]=w*dx;out[3*i+1]=w*dy;out[3*i+2]=w*dz
 }
 const w=first?23:28,h=first?1516.7:1629
 const mouth=x-(first?-11:4),lip=y-h
 if(Math.abs(lip)<73){
  for(let i=0;i<2;i++){
   const s=i?1:-1,dx=mouth*s
   const corner=gaussian(dx-w,lip+(first?-1.7:3),first?15.6:18.8,15)
   const cheek=gaussian(dx-w*1.38,lip-15,18,20)
   const upper=gaussian(dx-w*.36,lip-2,14,9)
   const dimple=gaussian(dx-w*1.25,lip,6,8)
   const fold=gaussian(dx-w*1.3+.47*lip,lip-13,3.8,11)
   write(i,s*(3.34*corner+.58*cheek),5.43*corner+1.72*cheek+.91*upper,
    -2.51*corner+1.81*cheek-.93*dimple+.54*upper-.64*fold)
  }
  const dx=Math.abs(mouth),s=Math.tanh(mouth/8)
  const cheek=gaussian(dx-(first?33:42),lip-36,21,22)
  const outer=gaussian(dx-(first?39:44),lip-48,15,14)
  write(2,s*.68*cheek,3.55*cheek+2.27*outer,2.35*cheek+.66*outer)
  const frown=gaussian(dx-w,lip+(first?-1:3),15,14)
  const chin=gaussian(mouth,lip+14,19,12)
  write(3,-s*1.37*frown,-3.9*frown+1.04*chin,1.31*chin+.49*frown)
  const press=gaussian(mouth,lip,first?22:28,11)
  write(4,-mouth*.081*press,(-.27*lip+.67)*press,1.9*press)
  if(lip<30)mouthField(first,mouth,y-(first?1517:1629),z,lower,
   (i,x,y,z)=>write(13+i,x,y,z))
 }
 if(height>3){
  const brow=height-(first?18.6:24.4),amount=ramp(height,3,14)
  const inner=gaussian(mid,brow-2,24,18)*amount
  const lift=gaussian(u+(right?6:-6),brow-1,23,20)*amount*ramp(Math.abs(mid),0,16)
  const pinch=gaussian(mid,brow,29,17)*amount
  write(5,0,5.05*inner,.74*inner)
  write(right?6:7,(right?-.72:.72)*lift,5.37*lift,.89*lift)
  write(8,-2.7*Math.tanh(mid/11)*pinch,-3.76*pinch-1.42*lift,(1.69-.69*bell(mid,3.5))*pinch)
 }
 // Move the photographed iris across the fitted cornea. Taper to zero
 // inside the socket so the inner corner and the crease never travel.
 if(Math.abs(u)<15&&Math.abs(v)<7){
  const amount=face*ramp(Math.abs(u),14.4,5.95)*ramp(Math.abs(v),6.7,3.55)
  const horizontal=1.75,vertical=1.08
  for(let j=0;j<2;j++){
   const s=j?1:-1
   write(9+j,s*horizontal,0,s*horizontal*(slope-.027*u),amount)
   write(11+j,0,-s*vertical,-s*vertical*(.065-.015*v),amount)
  }
 }
}

// Re-evaluate both tangents of the smooth surface. Working from its original
// welded normal keeps UV seams invisible as the cheeks and brows deform.
export function faceTargets(name,positions,normals,bank){
 const first=name==='Juniper',n=positions.length
 const targets=faceNames.map(()=>({position:new Float32Array(n),normal:new Float32Array(n)}))
 const scratch=()=>new Float64Array(3*targets.length)
 const base=scratch(),a=scratch(),b=scratch(),step=.13
 for(let j=0;j<n;j+=3){
  const x=positions[j]*1000,y=positions[j+1]*1000,z=positions[j+2]*1000
  const nx=normals[j],ny=normals[j+1],nz=normals[j+2]
  const d=Math.hypot(nx,nz)
  const ax=d>1e-6?nz/d:1,az=d>1e-6?-nx/d:0
  const bx=ny*az,by=nz*ax-nx*az,bz=-ny*ax
  // Stay on the same lip for both derivatives, also at the seam.
  const lower=bank[j/3]<0
  field(first,x,y,z,base,lower)
  field(first,x+step*ax,y,z+step*az,a,lower)
  field(first,x+step*bx,y+step*by,z+step*bz,b,lower)
  for(let i=0;i<targets.length;i++){
   const k=3*i,{position,normal}=targets[i]
   if(Math.abs(base[k])+Math.abs(base[k+1])+Math.abs(base[k+2])<.00005)continue
   for(let m=0;m<3;m++)position[j+m]=base[k+m]/1000
   const ux=ax+(a[k]-base[k])/step,uy=(a[k+1]-base[k+1])/step,uz=az+(a[k+2]-base[k+2])/step
   const vx=bx+(b[k]-base[k])/step,vy=by+(b[k+1]-base[k+1])/step,vz=bz+(b[k+2]-base[k+2])/step
   const rx=uy*vz-uz*vy,ry=uz*vx-ux*vz,rz=ux*vy-uy*vx
   const length=Math.hypot(rx,ry,rz)||1
   normal[j]=rx/length-nx;normal[j+1]=ry/length-ny;normal[j+2]=rz/length-nz
  }
 }
 return targets
}
