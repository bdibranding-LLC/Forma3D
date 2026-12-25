import {ShapeUtils,Vector2} from 'three'

// The original photogrammetry includes fragments of the capture floor
// attached to the shoes. Clip above them, preserving the UVs at the cut.
// Juniper's raised block heel has its own, higher contact section.
export function cleanFootwear(name,attrs,indices){
 const first=name==='Juniper',p=attrs.POSITION,n=p.length/3
 const distance=v=>p[v*3+1]-(first&&p[v*3+2]<-.288?.022:.011)
 const extra=[],edges=new Map(),out=indices.slice(),trimmed=[]
 const edge=(a,b)=>{
  const d=distance(a),t=d/(d-distance(b))
  const point=[0,1,2].map(k=>p[3*a+k]*(1-t)+p[3*b+k]*t)
  const id=point.map(v=>Math.round(v*1e6)).join('/')
  const index=n+extra.push({a,b,t})-1
  return {index,point,id}
 }
 let count=0
 for(let j=0;j<indices.length;j+=3){
  const a=indices[j],b=indices[j+1],c=indices[j+2]
  if(distance(a)>=0&&distance(b)>=0&&distance(c)>=0){
   out[count++]=a;out[count++]=b;out[count++]=c
   continue
  }
  const poly=[]
  let start,end
  for(let k=0;k<3;k++){
   const u=indices[j+k],v=indices[j+(k+1)%3]
   if(distance(u)>=0){
    poly.push(u)
    if(distance(v)<0){start=edge(u,v);poly.push(start.index)}
   }else if(distance(v)>=0){
    end=edge(v,u);poly.push(end.index)
   }
  }
  if(start&&end&&start.id!==end.id)edges.set(start.id,{point:start.point,next:end.id})
  for(let k=2;k<poly.length;k++)trimmed.push(poly[0],poly[k-1],poly[k])
 }
 const body={}
 for(const [key,array] of Object.entries(attrs)){
  const size=array.length/n,target=new array.constructor((n+extra.length)*size)
  target.set(array)
  for(const [i,{a,b,t}] of extra.entries()){
   const j=(n+i)*size
   for(let k=0;k<size;k++)target[j+k]=array[a*size+k]*(1-t)+array[b*size+k]*t
   if(key==='NORMAL'){
    const length=Math.hypot(target[j],target[j+1],target[j+2])||1
    for(let k=0;k<3;k++)target[j+k]/=length
   }
  }
  body[key]=target
 }
 const triangles=new Uint32Array(count+trimmed.length)
 triangles.set(out.subarray(0,count))
 triangles.set(trimmed,count)
 const positions=[],normals=[],colors=[],faces=[]
 let contours=0
 while(edges.size){
  const start=edges.keys().next().value,ring=[]
  let id=start
  while(edges.has(id)){
   const {point,next}=edges.get(id)
   ring.push(point)
   edges.delete(id)
   id=next
  }
  if(start!==id||ring.length<3)throw Error('The shoe contour does not match the scan.')
  contours++
  const m=ring.length
  const area=ring.reduce((a,[x,,z],i)=>a+x*ring[(i+1)%m][2]-z*ring[(i+1)%m][0],0)
  if(area<0)ring.reverse()
  const starts=positions.length/3
  const sole=[]
  // A narrow welt, shallow groove and bevel catch light separately on
  // the moving shoes. The contact ring and underside stay at ground zero.
  const rings=[[1,0,.042,0],[.78,.0009,.030,0],[.61,.0009,.021,0],
   [.55,.00035,.013,0],[.50,.00087,.025,0],[.23,.00087,.021,0],
   [.067,0,.017,-.54],[0,-.00135,.013,-.96]]
  for(const [k,[height,offset,tint,vertical]] of rings.entries()){
   for(let i=0;i<m;i++){
    const a=ring[(i+m-4)%m],b=ring[(i+4)%m]
    const u=b[2]-a[2],v=a[0]-b[0],length=Math.hypot(u,v)||1
    const nx=u/length,nz=v/length,radius=Math.sqrt(1-vertical*vertical)
    const x=ring[i][0]+nx*offset,z=ring[i][2]+nz*offset
    positions.push(x,ring[i][1]*height,z)
    normals.push(radius*nx,vertical,radius*nz)
    colors.push(tint,tint*.93,tint*.84)
    if(k){
     const low=starts+k*m+i,next=starts+k*m+(i+1)%m
     faces.push(low-m,next-m,next,next,low,low-m)
    }
    if(k===rings.length-1)sole.push(new Vector2(x,z))
   }
  }
  const base=positions.length/3
  for(const v of sole){
   positions.push(v.x,0,v.y)
   normals.push(0,-1,0)
   colors.push(.012,.011,.01)
  }
  for(const [a,b,c] of ShapeUtils.triangulateShape(sole,[]))faces.push(base+a,base+b,base+c)
 }
 if(contours!==(first?4:2))throw Error('Missing shoe contacts.')
 const rubber={POSITION:new Float32Array(positions),NORMAL:new Float32Array(normals),COLOR_0:new Float32Array(colors)}
 return {attrs:body,indices:triangles,soles:{attrs:rubber,indices:new Uint32Array(faces)}}
}
