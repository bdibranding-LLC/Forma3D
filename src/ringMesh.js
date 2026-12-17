import * as THREE from 'three'
import {validRing} from './rings.js'

// Millimetres in the proximal finger frame. +Y follows the finger and +Z
// is the back of the hand. Every finish gets one indexed draw call.
const {sin,cos,PI}=Math, tau=2*PI, V=THREE.Vector3

class Part {
 constructor(name,color,metalness,roughness){
  this.name=name
  this.finish={name,color,metalness,roughness}
  this.p=[];this.n=[];this.ids=[]
 }
 vertex(point,normal){
  this.p.push(point.x*.001,point.y*.001,point.z*.001)
  this.n.push(normal.x,normal.y,normal.z)
  return this.p.length/3-1
 }
 quad(a,b,c,d){this.ids.push(a,b,d,b,c,d)}
 facet(a,b,c){
  const n=new V().crossVectors(b.clone().sub(a),c.clone().sub(a)).normalize()
  this.ids.push(this.vertex(a,n),this.vertex(b,n),this.vertex(c,n))
 }
 add(group){
  if(!this.ids.length)return
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(this.p,3))
  g.setAttribute('normal',new THREE.Float32BufferAttribute(this.n,3))
  g.setIndex(this.ids)
  const mesh=new THREE.Mesh(g,new THREE.MeshStandardMaterial(this.finish))
  mesh.name=this.name
  group.add(mesh)
 }
}

function surface(rx,rz,t){
 const x=sin(t),z=cos(t)
 const normal=new V(rz*x,0,rx*z).normalize()
 return {center:new V(rx*x,0,rz*z),normal,tangent:new V(normal.z,0,-normal.x)}
}

// Sweep a rounded cross-section. Circumscribe the inner ellipse so even
// the flat chords between samples stay clear of the measured finger.
function shank({metal,stone},rx,rz,width,style){
 const steps=80,pad=1/cos(PI/steps)+.00025,h=width/2
 const path=[],lip=.21,depth=.83
 for(let k=0;k<4;k++){
  for(let i=0;i<=3;i++){
   const t=(k+i/3)*PI/2
   path.push([(k<2?h-lip:lip-h)+lip*sin(t),
    (k===0||k===3?depth-lip:lip)+lip*cos(t),sin(t),cos(t)])
  }
 }
 const stripe=style==='inlay'?path.length+1:-1
 if(style==='inlay'){
  const a=.48*h
  path.push([-a-.11,depth,0,1],[-a,depth-.065,.4,.916515],
            [a,depth-.065,-.4,.916515],[a+.11,depth,0,1])
 }else{
  path.push([0,depth+.06,0,1])
 }
 for(let i=0;i<steps;i++){
  const {center,normal}=surface(rx*pad,rz*pad,tau*i/steps)
  for(let j=0;j<path.length;j++){
   const [y,d,ny,r]=path[j]
   const p=center.clone().addScaledVector(normal,d);p.y=y
   const n=normal.clone().multiplyScalar(r);n.y=ny
   metal.vertex(p,n)
   if(stripe>=0&&(j===stripe||j===stripe+1))stone.vertex(p,n)
   const a=i*path.length,b=((i+1)%steps)*path.length,k=(j+1)%path.length
   if(j===stripe){
    const u=2*i,v=2*((i+1)%steps)
    stone.quad(u,v,v+1,u+1)
   }else metal.quad(a+j,b+j,b+k,a+k)
  }
 }
}

// A local jeweller's setting on a tangent plane. Split facets preserve
// crisp reflections and bevels in both the viewer and Blender.
function setting({center,normal,tangent}){
 return (x,y,z)=>center.clone().addScaledVector(tangent,x).addScaledVector(normal,z).add(new V(0,y,0))
}

function bezel(part,point,profile,sides=20){
 const vertex=(i,[radius,h])=>point(radius*cos(i*tau/sides),radius*sin(i*tau/sides),h)
 for(let i=0;i<sides;i++){
  for(let j=0;j<profile.length;j++){
   const a=profile[j],b=profile[(j+1)%profile.length]
   const u=vertex(i,a),v=vertex(i+1,a),w=vertex(i+1,b),x=vertex(i,b)
   part.facet(u,v,x);part.facet(v,w,x)
  }
 }
}

function signet({metal,stone},point,width){
 const w=3.08+.25*width,h=2.84+.22*width
 const corners=[[1,.66],[.66,1],[-.66,1],[-1,.66],[-1,-.66],[-.66,-1],[.66,-1],[1,-.66]]
 const outline=(i,[s,z,b=s])=>point(corners[i%8][0]*s*w,corners[i%8][1]*b*h,z)
 function plate(part,profiles){
  for(let i=0;i<8;i++){
   for(let j=1;j<profiles.length;j++){
    const a=profiles[j-1],b=profiles[j]
    const u=outline(i,a),v=outline(i+1,a),p=outline(i,b),q=outline(i+1,b)
    part.facet(u,v,p);part.facet(v,q,p)
   }
   const first=profiles[0],last=profiles.at(-1)
   part.facet(outline(i+1,first),outline(i,first),point(0,0,first[1]))
   part.facet(outline(i,last),outline(i+1,last),point(0,0,last[1]))
  }
 }
 plate(metal,[[.66,.48,.45*width/h],[1,1.32],[1,1.99],[.95,2.2],[.82,2.2],[.77,2.01]])
 plate(stone,[[.79,1.96],[.79,2.14],[.725,2.23]])
}

function brilliant({stone,facets},point,r,z){
 const vertex=(i,s,h)=>point(r*s*cos(i*PI/4),r*s*sin(i*PI/4),z+h*r)
 for(let i=0;i<8;i++){
  const a=vertex(i,1,0),b=vertex(i+.5,1,0),c=vertex(i+1,1,0)
  const p=vertex(i,.55,.38),q=vertex(i+1,.55,.38)
  const tip=vertex(0,0,-.54)
  stone.facet(a,b,p);facets.facet(b,q,p);stone.facet(b,c,q)
  stone.facet(p,q,vertex(0,0,.38))
  facets.facet(b,a,tip);facets.facet(c,b,tip)
 }
}

function solitaire(parts,point,width){
 const r=2.28+.13*width,z=1.04+.54*r
 // The open basket connects the shoulder of the shank to four claws.
 bezel(parts.metal,point,[[.51*r,.53],[.87*r,z-.39],[.86*r,z-.22],[.73*r,z-.22],[.37*r,.53]])
 brilliant(parts,point,r,z)
 for(let i=0;i<4;i++){
  const angle=(i+.5)*PI/2
  const x=cos(angle),y=sin(angle)
  function claw(u,v,h){
   const distance=r*(.46+.52*Math.min(1,(h-.51)/(z-.51)))
   return point(u+x*distance,v+y*distance,h)
  }
  bezel(parts.metal,claw,[[.28,.51],[.33,z],[.31,z+.27],[.18,z+.40],[.015,z+.43],[.015,.51]],10)
 }
}

function pave(parts,rx,rz,width){
 const r=Math.min(1.18,.325*width),rim=r+.16
 // Space settings along the outside arc, stopping before either neighbour.
 const pitch=2*rim+.07
 const place=t=>{
  const point=setting(surface(rx,rz,t))
  bezel(parts.metal,point,[[rim-.11,.56],[rim,1.08],[rim-.055,1.22],[r-.035,1.22],[r-.15,.56]],16)
  brilliant(parts,point,r,1.24)
 }
 place(0)
 let length=0
 for(let i=1;i<=128;i++){
  const t=i*PI/256
  const {normal,center,tangent}=surface(rx,rz,t)
  if(center.x+normal.x*1.7+tangent.x*rim>rx+.79)break
  const speed=Math.hypot(rx*cos(t),rz*sin(t))
  length+=speed*(1+rx*rz/speed**3)*PI/256
  if(length>=pitch){
   place(t);place(-t)
   length-=pitch
  }
 }
}

export function buildRing(piece,rx,rz){
 if(!validRing(piece))throw Error('Invalid ring settings.')
 if(![rx,rz].every(r=>Number.isFinite(r)&&r>=.004&&r<=.022))
  throw Error('Finger dimensions are outside the fitted range.')
 const {side,finger,style,metal,stone,width,roughness}=piece
 const parts={
  metal:new Part('Metal',metal,.8,roughness),
  stone:new Part('Stone',stone,.15,.13),
  facets:new Part('Facets',new THREE.Color(stone).multiplyScalar(.22),.28,.15)
 }
 const group=new THREE.Group()
 group.name=side+' '+finger+' '+style
 rx*=1000;rz*=1000
 shank(parts,rx,rz,width,style)
 const point=setting(surface(rx,rz,0))
 if(style==='signet')signet(parts,point,width)
 else if(style==='solitaire')solitaire(parts,point,width)
 else if(style==='pave')pave(parts,rx,rz,width)
 for(const part of Object.values(parts))part.add(group)
 return group
}
