import {Vector3} from 'three'

// Short coils rooted on the smoothed HSR0042-Body-018 surface. Select on
// welded points so a UV cut doesn't introduce a second row of hairs.
export function scanCurls(points,normals,triangles,strand){
 let seed=420018
 function random(){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  return seed/4294967296
 }
 const tau=2*Math.PI,roots=[]
 for(let i=0;i<points.length;i+=3){
  const x=points[i],y=points[i+1],z=points[i+2]
  // Follow the fade up from the nape, behind the temples, and keep clear
  // of the forehead even on the lower edge of the front overhang.
  if(y<Math.min(1.786,Math.max(1.732,1.732+z)))continue
  const normal=new Vector3().fromArray(normals,i)
  if(normal.lengthSq()<.5)continue
  const radial=new Vector3(x+.005,1.8*(y-1.758),z+.011).normalize()
  const outward=radial.dot(normal)
  if(outward<-.46)continue
  // Weight the sparse crown and forward curls for the portrait cameras.
  const patch=y>1.827 ? 6 : z>.041 ? 2 : Math.abs(x)>.087 ? 1.15 : .22
  const rank=-Math.log(1-random())/(patch*(1+.65*outward))
  roots.push({i,normal,radial,rank})
 }
 roots.sort((a,b)=>a.rank-b.rank)
 const guide=new Vector3(),tangent=new Vector3(),side=new Vector3()
 // Add roots over the *area* of large facets in the sparse upper cap.
 // The lower hairline still follows the original, densely sampled points.
 const seeds=roots.slice(0,6300)
 const a=new Vector3(),b=new Vector3(),c=new Vector3(),cross=new Vector3()
 for(let j=0;j<triangles.length;j+=3){
  const i=triangles[j]*3,k=triangles[j+1]*3,l=triangles[j+2]*3
  if(Math.min(points[i+1],points[k+1],points[l+1])<1.812)continue
  a.fromArray(points,i)
  b.fromArray(points,k).sub(a)
  c.fromArray(points,l).sub(a)
  cross.crossVectors(b,c)
  const count=Math.floor(cross.length()*55000+random())
  for(let g=0;g<count;g++){
   const v=Math.sqrt(random()),u=random()*v
   const anchor=a.clone().addScaledVector(b,v-u).addScaledVector(c,u)
   const radial=new Vector3(anchor.x,1.8*(anchor.y-1.758),anchor.z+.011).normalize()
   const normal=cross.clone().normalize()
   if(radial.dot(normal)>0)seeds.push({anchor,radial,normal})
  }
 }
 for(const {i,anchor,normal,radial} of seeds.slice(0,10400)){
  const root=anchor??new Vector3().fromArray(points,i)
  const axis=normal.clone().lerp(radial,.37).normalize()
  guide.set(0,1,0)
  if(Math.abs(axis.y)>.94)guide.set(1,0,0)
  tangent.crossVectors(guide,axis).normalize()
  side.crossVectors(axis,tangent)
  const phase=tau*random(),turn=tau*(.91+.38*random())*(random()<.5?-1:1)
  const radius=.00083+.00165*random()
  const height=.0024+.0043*random()+(random()<.09 ? .003 : 0)+(root.y>1.827?.0025:0)
  const intensity=.008+.016*random()**2
  for(let f=0;f<3;f++){
   const angle=phase+f*.29,twist=turn*(.93+.14*random())
   const lift=height*(.85+.28*random())
   const v=intensity*(.78+.42*random()),path=[]
   for(let k=0;k<10;k++){
    const u=k/9,theta=angle+twist*u
    const r=radius*(.9+.16*random())*(.94-.2*u)
    const p=root.clone()
     .addScaledVector(axis,lift*(1.35*u-.35*u*u))
     .addScaledVector(tangent,r*(Math.cos(theta)-Math.cos(angle)))
     .addScaledVector(side,r*(Math.sin(theta)-Math.sin(angle)))
    p.y-=.0013*u*u
    path.push(p.toArray())
   }
   strand(path,.125+.09*random(),[v,v*.77,v*.64])
  }
 }
}
