// A chart is a triangle or a pair of triangles sharing a diagonal. Packing
// independent rectangles works on unwelded geometry, including door panels,
// without moving pivots, splitting materials, or trusting an existing UV set.
const clamp=x=>Math.max(0,Math.min(1,x))
const length=p=>Math.hypot(...p)
const dot=(a,b)=>a[0]*b[0]+a[1]*b[1]+a[2]*b[2]
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]]
const delta=(a,b)=>[b[0]-a[0],b[1]-a[1],b[2]-a[2]]

// Weld only for measuring dihedral angles. Generated faces often have a
// different vertex per side so that hard normals and grain can stay separate.
function facesOf(part){
 const {points,indices}=part,ids=new Map(),edges=new Map(),faces=[]
 const weld=points.map(p=>{
  const key=p.join(',')
  if(!ids.has(key))ids.set(key,ids.size)
  return ids.get(key)
 })
 for(let i=0;i<indices.length;i+=3){
  const [a,b,c]=[indices[i],indices[i+1],indices[i+2]]
  const n=cross(delta(points[a],points[b]),delta(points[a],points[c]))
  const area=length(n)
  if(!(area>0))return null
  const normal=n.map(v=>v/area),alt=[],bend=[0,0,0]
  const face={part,first:i,normal,alt,bend}
  faces.push(face)
  // Barycentric coordinate k times its altitude is the distance to the
  // opposite edge. Ignore coplanar triangulation lines and open borders.
  for(let k=0;k<3;k++){
   const p=indices[i+(k+1)%3],q=indices[i+(k+2)%3],u=weld[p],v=weld[q]
   const axis=delta(points[p],points[q]),size=length(axis)
   alt.push(area/size)
   const key=Math.min(u,v)*ids.size+Math.max(u,v)
   const other=edges.get(key)
   if(!other){edges.set(key,{face,k,u});continue}
   if(other.u===u)continue
   const prev=other.face.normal
   const sign=dot(cross(normal,prev),axis)
   const angle=Math.sign(sign)*Math.sqrt(Math.max(0,1-dot(normal,prev)))
   bend[k]=other.face.bend[other.k]=angle
  }
 }
 return faces
}

function chartFor(face,next){
 const {part,first,normal:n}=face,{points,indices}=part
 // In local metres, retain the direction of the grain across neighbouring
 // boards. Project along the dominant axis for a nonzero triangle area.
 const axis=n.map(Math.abs),drop=axis.indexOf(Math.max(...axis))
 const u=drop===0?2:0,v=drop===1?2:1
 const flip=drop===2?-1:1
 const sign=flip*Math.sign(n[drop])
 const pos=i=>points[indices[first+i]]
 let pair=false
 if(next&&indices[first]===indices[first+3]&&indices[first+2]===indices[first+4]&&
    next.normal[drop]*n[drop]>0&&dot(n,next.normal)>.8)pair=true
 const a=pos(0),b=pos(1),c=pos(2),d=pair?pos(5):a
 const x0=Math.min(a[u],b[u],c[u],d[u]),x1=Math.max(a[u],b[u],c[u],d[u])
 const y0=Math.min(a[v],b[v],c[v],d[v]),y1=Math.max(a[v],b[v],c[v],d[v])
 const width=x1-x0,height=y1-y0
 for(const f of pair?[face,next]:[face]){
  const p=points[indices[f.first]],q=points[indices[f.first+1]],r=points[indices[f.first+2]]
  const dx=q[u]-p[u],dy=q[v]-p[v],ex=r[u]-p[u],ey=r[v]-p[v]
  const det=dx*ey-dy*ex
  f.x=p[u];f.y=p[v]
  f.bx=ey/det;f.by=-ex/det;f.cx=-dy/det;f.cy=dx/det
 }
 return {face,other:pair?next:null,u,v,sign,x0,y0:sign===1?y0:y1,width,height}
}

function pack(charts,size,density,padding){
 let x=0,y=0,shelf=0
 for(const c of charts){
  c.w=Math.max(2,Math.ceil(c.width*density))
  c.h=Math.max(2,Math.ceil(c.height*density))
  if(c.w+2*padding>size)return false
  if(x+c.w+2*padding>size){x=0;y+=shelf;shelf=0}
  if(y+c.h+2*padding>size)return false
  c.x=x+padding;c.y=y+padding
  x+=c.w+2*padding;shelf=Math.max(shelf,c.h+2*padding)
 }
 return true
}

export function unwrap(parts,limit){
 const charts=[]
 for(const part of parts){
  const faces=facesOf(part)
  if(!faces)return null
  part.uv=new Float32Array(part.indices.length*2)
  for(let i=0;i<faces.length;i++){
   const chart=chartFor(faces[i],faces[i+1])
   charts.push(chart)
   if(chart.other)i++
  }
 }
 charts.sort((a,b)=>b.height-a.height)
 // Aim for 200 pixels/m on a room. Assign less memory to small slots and
 // keep a margin of replicated texels around every chart to prevent bleed.
 const area=charts.reduce((sum,c)=>sum+(c.width*200+6)*(c.height*200+6),0)
 const wanted=2**Math.ceil(Math.log2(Math.max(64,Math.sqrt(area*1.16))))
 let size=Math.min(wanted,limit)
 for(;size<=limit;size*=2){
  for(let padding=size>=512?3:2;padding>0;padding--){
   if(charts.length*(2+2*padding)**2>size*size)continue
   let density=Math.min(200,size/Math.max(1,charts[0].height))
   while(!pack(charts,size,density,padding)&&density>1.e-5)density*=.79
   if(density<=1.e-5)continue
   for(const c of charts){
    const {first,part}=c.face
    const {uv,indices,points}=part
    for(let i=first;i<first+(c.other?6:3);i++){
     const p=points[indices[i]]
     uv[2*i]=(c.x+.5+(p[c.u]-c.x0)*(c.w-1)/c.width)/size
     uv[2*i+1]=(c.y+.5+c.sign*(p[c.v]-c.y0)*(c.h-1)/c.height)/size
    }
   }
   return {size,charts,padding}
  }
 }
 return null
}

const toSRGB=Uint8Array.from({length:4097},(_,i)=>{
 const v=i/4096
 return Math.round(255*(v<=.0031308?v*12.92:1.055*v**(1/2.4)-.055))
})
const byte=x=>Math.round(255*clamp(x))
const strength=(angle,distance)=>angle*clamp(1-distance/.023)**2
function texel(x,y,chart,offset,maps,sampler,sample,wear){
 let f=chart.face
 // The second corner of each quad triangle is opposite the diagonal.
 let b=(x-f.x)*f.bx+(y-f.y)*f.by
 if(b<0&&chart.other){
  f=chart.other
  b=(x-f.x)*f.bx+(y-f.y)*f.by
 }
 let c=(x-f.x)*f.cx+(y-f.y)*f.cy
 let a=Math.max(0,1-b-c)
 b=Math.max(0,b);c=Math.max(0,c)
 const sum=a+b+c
 a/=sum;b/=sum;c/=sum
 const {part,first,alt,bend}=f,{indices,colors}=part
 if(sampler){
  const e0=strength(bend[0],alt[0]*a),e1=strength(bend[1],alt[1]*b),e2=strength(bend[2],alt[2]*c)
  sampler.sample(sample,x,y*chart.sign,Math.min(1,Math.max(0,e0,e1,e2)),Math.min(1,-Math.min(0,e0,e1,e2)),wear)
  for(let k=0;k<3;k++)maps.normal[offset+k]=byte(.5+.5*sample[3+k])
  maps.surface[offset]=byte(sample[7])
  maps.surface[offset+1]=byte(sample[6]+maps.roughnessBias)
  maps.surface[offset+2]=255
 }
 for(let k=0;k<3;k++){
  const tint=colors?a*colors[indices[first]][k]+b*colors[indices[first+1]][k]+c*colors[indices[first+2]][k]:1
  maps.diffuse[offset+k]=toSRGB[Math.round(clamp(tint*sample[k])*4096)]
 }
}

export async function paint(atlas,sampler,wear,roughnessBias,signal){
 const {size,padding,charts}=atlas
 const make=()=>new Uint8Array(size*size*4)
 const maps={size,roughnessBias,diffuse:make(),normal:sampler&&make(),surface:sampler&&make()}
 const sample=new Float64Array([1,1,1,0,0,1,1,1])
 let batch=0,stamp=Date.now()
 for(const c of charts){
  for(let j=-padding;j<c.h+padding;j++){
   const y=c.y0+c.sign*c.height*clamp(j/(c.h-1))
   for(let i=-padding;i<c.w+padding;i++){
    const x=c.x0+c.width*clamp(i/(c.w-1))
    texel(x,y,c,4*((c.y+j)*size+c.x+i),maps,sampler,sample,wear)
   }
   batch+=c.w+2*padding
   if(batch>32768){
    batch=0
    if(Date.now()-stamp>42){
     await new Promise(resolve=>setTimeout(resolve,0))
     stamp=Date.now()
    }
    signal?.throwIfAborted()
   }
  }
 }
 return maps
}
