import {Color} from 'three'
import {oralSurface} from './mouthInterior.js'
import {ramp,joints} from './scanAnatomy.js'
import {lipWidth} from './scanLips.js'

// Area-weighted vertex normals for newly modelled surfaces. A flat
// tangent can occur at the tip of a closed fan of enamel triangles.
export function scanNormals(p,indices){
 const n=new Float32Array(p.length)
 for(let i=0;i<indices.length;i+=3){
  const a=3*indices[i],b=3*indices[i+1],c=3*indices[i+2]
  const u=p[b]-p[a],v=p[b+1]-p[a+1],w=p[b+2]-p[a+2]
  const x=p[c]-p[a],y=p[c+1]-p[a+1],z=p[c+2]-p[a+2]
  for(const j of [a,b,c]){
   n[j]+=v*z-w*y
   n[j+1]+=w*x-u*z
   n[j+2]+=u*y-v*x
  }
 }
 for(let i=0;i<n.length;i+=3){
  const length=Math.hypot(n[i],n[i+1],n[i+2])
  if(length>1e-15){
   n[i]/=length;n[i+1]/=length;n[i+2]/=length
  }else n[i+2]=1
 }
 return n
}

function surface(positions,colors,faces,shapes,links){
 const p=Float32Array.from(positions),indices=Uint32Array.from(faces)
 const n=scanNormals(p,indices),changed=new Float32Array(p.length)
 const targets=shapes.map(position=>{
  for(let k=0;k<p.length;k++)changed[k]=p[k]+position[k]
  const normal=scanNormals(changed,indices)
  for(let k=0;k<p.length;k++)normal[k]-=n[k]
  return {position,normal}
 })
 const count=p.length/3,joint=new Uint8Array(4*count),weight=new Uint16Array(4*count)
 if(links){
  joint.set(links.joints)
  weight.set(links.weights)
 }else for(let v=0;v<count;v++){
  joint[4*v]=joints.indexOf('Head')
  weight[4*v]=65535
 }
 return {attrs:{POSITION:p,NORMAL:n,COLOR_0:Float32Array.from(colors),JOINTS_0:joint,WEIGHTS_0:weight},indices,targets}
}

// Continue both lip margins back inside the head. Bind the wet edges to
// the original face weights and copy all of its morph deltas, including
// the smile. The inner lining darkens and flares out behind the teeth.
export function lipRim(name,{attrs,rim,bank:sign},targets){
 const first=name==='Juniper',cx=first?-11:4,width=lipWidth(first)
 const rows=[[0,0,.55],[.6,.082,.65],[1.3,.185,.61],[2.2,.16,.54],[3.2,-.12,.45],
  [4.8,-.48,.33],[8,-2.35,.21],[14,-5.95,.12],[26,-12,.065],[38,-13,.04]]
 const positions=[],colors=[],indices=[],joints=[],weights=[],map=new Map(),sources=[]
 const tone=new Color(first?0x843b40:0x4f2c2b)
 const point=(v,r)=>{
  const key=v*rows.length+r
  if(map.has(key))return map.get(key)
  const index=sources.push([v,r])-1
  map.set(key,index)
  const side=sign[v]
  const [depth,lip,shade]=rows[r]
  const x=1000*attrs.POSITION[3*v],y=attrs.POSITION[3*v+1],z=attrs.POSITION[3*v+2]
  const u=(x-cx)/width,sideWall=ramp(Math.abs(u),.5,1.1)
  const inward=(.22*depth+.1)*sideWall*ramp(depth,0,5)
  positions.push(.001*(x-u*inward),y-.001*side*lip,z-.001*depth)
  const gain=shade*(1-.57*sideWall)
  colors.push(tone.r*gain,tone.g*gain,tone.b*gain)
  for(let i=0;i<4;i++){
   joints.push(attrs.JOINTS_0[4*v+i])
   weights.push(attrs.WEIGHTS_0[4*v+i])
  }
  return index
 }
 for(let [l,r] of rim){
  if(attrs.POSITION[3*l]>attrs.POSITION[3*r])[l,r]=[r,l]
  for(const bank of [0,1]){
   for(let k=1;k<rows.length;k++){
    const a=point(l+bank,k-1),b=point(r+bank,k-1),c=point(l+bank,k),d=point(r+bank,k)
    if(bank)indices.push(a,b,c,c,b,d)
    else indices.push(a,c,b,c,d,b)
   }
  }
  const back=rows.length-1
  indices.push(point(l+1,back),point(r+1,back),point(l,back),
   point(l,back),point(r+1,back),point(r,back))
 }
 const shapes=targets.map(({position})=>{
  const delta=new Float32Array(positions.length)
  for(const [i,[v,r]] of sources.entries()){
   const follow=1-.53*ramp(rows[r][0],3,35)
   for(let k=0;k<3;k++)delta[3*i+k]=position[3*v+k]*follow
  }
  return delta
 })
 return surface(positions,colors,indices,shapes,{joints,weights})
}

// Millimetres measured behind the closed lips. The upper teeth remain
// fixed to the skull while the lower arch and tongue ride the mandible.
export function oralInterior(name){
 const first=name==='Juniper',sx=first?.94:1.057,sy=first?.956:1.065
 const data=oralSurface({unit:.001,portrait:true,wear:first?.22:.43},
  first?1517.07:1629.85,first?81:116.96,sx,sy)
 const {positions,indices,colors,controls}=data
 for(let k=0;k<positions.length;k+=3){
  positions[k]+=first?-.011:.004
  positions[k+2]+=positions[k]*(first?.059:-.024)
  const hinge=controls[0].array
  // These scans have a shorter drop than the generated portrait. Keep
  // the lower incisors just behind the rolling edge of the lower lip.
  positions[k+1]+=.02*hinge[k+1]
  hinge[k+1]*=first?.81:.84
  for(let j=k;j<k+3;j++)colors[j]*=first?.81:.7
 }
 return {...surface(positions,colors,indices,controls.map(attr=>attr.array)),names:controls.map(t=>t.name)}
}
