import {anatomy,ramp,sides} from './scanAnatomy.js'
import {scanNormals} from './scanOral.js'

// Juniper's fingers, arm and hip are separate in most horizontal
// sections. Four small contacts are welded into the same scan. Splitting
// them in bind space prevents a web of stretched skin during arm swing.
export function releaseSleeves(attrs,indices,{weights,weld}){
 const p=attrs.POSITION,n=p.length/3,used=new Uint8Array(n)
 const seam=new Map(),copy=[]
 const nextIndices=indices.slice()
 const count=indices.length
 const shoulder=v=>ramp(p[3*v+1],1.155,1.234)
 const mix=(v,side)=>side+(weights[v]-side)*shoulder(v)
 const source=new Map()
 const sideWeight=weights.slice()
 for(let i=0;i<count;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2]
  const sleeve=+(weights[a]+weights[b]+weights[c]>=1.5)
  for(let j=0;j<3;j++){
   const v=indices[i+j],l=weld[v]
   if(sleeve){
    const r=weld[indices[i+(j+1)%3]]
    const key=Math.min(l,r)*n+Math.max(l,r)
    if(!seam.delete(key))seam.set(key,[l,r])
   }
   if(p[v*3+1]<.695||p[v*3+1]>=1.235)continue
   if(!used[v]){
    used[v]=sleeve+1
    sideWeight[v]=mix(v,sleeve)
   }else if(used[v]!==sleeve+1){
    if(!source.has(v))source.set(v,n+copy.push([v,sleeve])-1)
    nextIndices[i+j]=source.get(v)
   }
  }
 }
 const links=new Map()
 for(const [a,b] of seam.values())links.set(a,b)
 const cuts=[],curve=new Map()
 const height=v=>p[3*v+1]
 while(links.size){
  const start=links.keys().next().value,ring=[]
  let v=start
  while(links.has(v)){
   ring.push(v)
   const next=links.get(v)
   links.delete(v);v=next
  }
  if(ring.length<3)continue
  const bottom=ring.reduce((a,b)=>height(a)<height(b)?a:b)
  if(height(bottom)>1.234)continue
  // Relax the zigzag of the old triangle edges before rejoining each
  // side to an inset cloth band. The UV copies share this same curve.
  let points=ring.map(v=>[p[v*3],p[v*3+1],p[v*3+2]])
  for(let i=0;i<8;i++)points=points.map((q,j)=>q.map((x,k)=>
   .5*x+.25*(points[(j+1)%ring.length][k]+points[(j+ring.length-1)%ring.length][k])))
  ring.forEach((v,j)=>curve.set(v,points[j]))
  // Advance along both banks of the contact in height order. This
  // also handles the two open underarms, blending back into the
  // original continuous shoulder when both banks are above the cut.
  let l=ring.indexOf(bottom),r=l
  const at=i=>ring[(i+ring.length)%ring.length]
  const rows=[[bottom,bottom]]
  for(let j=0;j<ring.length-1;j++){
   if(Math.min(height(at(l)),height(at(r)))>=1.234)break
   if(height(at(l-1))<height(at(r+1)))l--
   else r++
   rows.push([at(l),at(r)])
  }
  if(height(at(l))<1.234||height(at(r))<1.234)rows.push([at(r),at(r)])
  cuts.push(rows)
 }
 const total=n+copy.length
 const result={}
 for(const [key,array] of Object.entries(attrs)){
  const size=array.length/n
  const target=new array.constructor(total*size)
  target.set(array)
  for(let i=0;i<copy.length;i++){
   const v=copy[i][0]
   for(let j=0;j<size;j++)target[(n+i)*size+j]=array[v*size+j]
  }
  result[key]=target
 }
 const influence=new Float32Array(total)
 influence.set(sideWeight)
 for(const [i,[v,side]] of copy.entries())influence[n+i]=mix(v,side)
 for(let i=0;i<total;i++){
  const v=i<n?i:copy[i-n][0]
  const point=curve.get(weld[v])
  if(point&&height(v)<1.25)result.POSITION.set(point,3*i)
 }
 const positions=[],normals=[],st=[],tint=[],arms=[],faces=[]
 const steps=8
 for(const rows of cuts)for(const sleeve of [0,1]){
  let previous
  for(const [j,[l,r]] of rows.entries()){
   const a=curve.get(l),b=curve.get(r),left=a[0]>0
   const side=(left?1:-1)*(sleeve?-1:1)
   const span=Math.hypot(b[2]-a[2],b[0]-a[0])
   const row=[]
   for(let k=0;k<=steps;k++){
    // Share the stationary bank, including the point at either end of
    // the cut. This avoids zero-area triangles at the rim of the band.
    if(k&&l===r){row.push(row[0]);continue}
    if(j&&k===0&&l===rows[j-1][0]){row.push(previous[k]);continue}
    if(j&&l===r&&l===rows[j-1][1]){row.push(previous[steps]);continue}
    if(j&&k===steps&&r===rows[j-1][1]){row.push(previous[k]);continue}
    row.push(arms.length)
    const t=k/steps,bow=4*t*(1-t)
    const y=a[1]*(1-t)+b[1]*t,z=a[2]*(1-t)+b[2]*t
    const h=1-ramp(y,1.14,1.23)
    const x=a[0]*(1-t)+b[0]*t+side*bow*span*h*(sleeve?.179:.068)
    positions.push(x,y,z)
    const tilt=side*(b[0]-a[0])+(1-2*t)*span*h*(sleeve?.716:.272)
    const nz=-tilt*(b[2]>=a[2]?1:-1)/Math.max(.005,span)
    const len=Math.hypot(1,nz)
    normals.push(side/len,0,nz/len)
    // Four reprojected strips on the lower half of the atlas.
    st.push(((left?2:0)+sleeve+.18+.64*t)/4,(1782-y*1000)/1024)
    const shade=.67-.18*bow
    tint.push(shade,shade,shade)
    arms.push(mix(l,sleeve)*(1-t)+mix(r,sleeve)*t)
   }
   // Wind opposite the source boundary on each side of the seam.
   if(j)for(let k=1;k<=steps;k++){
    const a=previous[k-1],b=previous[k],c=row[k-1],d=row[k]
    if(a===d)continue
    if(a!==b&&b!==d)faces.push(a,sleeve?d:b,sleeve?b:d)
    if(a!==c&&c!==d)faces.push(a,sleeve?c:d,sleeve?d:c)
   }
   previous=row
  }
 }
 const lining={attrs:{POSITION:new Float32Array(positions),NORMAL:new Float32Array(normals),
  TEXCOORD_0:new Float32Array(st),COLOR_0:new Float32Array(tint)},indices:new Uint32Array(faces),arms:new Float32Array(arms)}
 const body={attrs:result,indices:nextIndices,arms:influence,lining}
 trimSleeves(body)
 trimSleeves(lining)
 return body
}

// Work on the sleeve bank *after* separating the hip. Fold its cut edge
// inside the new cuff. Pants and the lining behind the hand stay intact.
function trimSleeves(surface){
 const {attrs:{POSITION:p},arms,indices}=surface
 const bind=anatomy('Juniper'),trim=new Uint8Array(arms.length)
 for(let v=0;v<arms.length;v++){
  if(arms[v]<.75||p[3*v+1]>.907)continue
  const left=p[3*v]>0
  const [x,y,z]=bind[left?'LeftHand':'RightHand']
  const h=p[3*v+1]*1000-y,cut=left?12:20
  if(h<cut){trim[v]=1;continue}
  const tuck=.48*ramp(h,cut+14,cut)
  p[3*v]+=tuck*(.001*x-p[3*v])
  p[3*v+2]+=tuck*(.001*(z-4)-p[3*v+2])
 }
 let n=0
 for(let i=0;i<indices.length;i+=3){
  if(trim[indices[i]]||trim[indices[i+1]]||trim[indices[i+2]])continue
  indices[n++]=indices[i];indices[n++]=indices[i+1];indices[n++]=indices[i+2]
 }
 surface.indices=indices.subarray(0,n)
}

// Knit a folded rib between the scan and the moving wrist. The inner
// return sits beneath the skin even when the wrist is fully flexed.
export function juniperCuffs(){
 const p=[],faces=[],tint=[],steps=320
 const profile=[[35,16,21,.61],[33,27,35,.74],[31,30,38,.96],[28,30,38,1],
  [26,29,37,.77],...Array.from({length:30},(_,i)=>{
   const h=24-i,t=ramp(h,1,25)
   return [h,25+4*t,34+3*t,1]
  }),[-7,24.6,33.7,1],[-8,23.5,32.6,.92],[-8,21,30,.87],
  [-6,19,27,.65],[-3,14,19,.48]]
 for(const side of sides){
  const [x,y,z]=anatomy('Juniper')[side+'Hand']
  for(const [j,[h,rx,rz,shade]] of profile.entries())for(let i=0;i<steps;i++){
   const a=i*2*Math.PI/steps,ridge=a*40+.15*Math.sin(a*5+h*.077)
   const stitch=Math.cos(ridge)
   // Slanted pairs of stitches break up the highlight on each rib.
   const thread=Math.sin(1.61*h+2.5*Math.abs(Math.sin(.5*ridge))+.3*Math.sin(13*a))
   const rib=.43*stitch+.16*Math.sin(7*a+h*.05)+.099*thread
   const v=p.length/3,w=i+1===steps?v-steps+1:v+1
   p.push(.001*(x+(side==='Right'?.052:.061)*h+(rx+rib)*Math.cos(a)),
    .001*(y+h+.64*Math.sin(a*3)),.001*(z-.2*h+(rz+rib)*Math.sin(a)))
   const light=shade*(1+.141*stitch+.122*thread+.074*Math.cos(51*a+.51*h))
   tint.push(.162*light,.174*light,.111*light)
   if(j)faces.push(v-steps,w-steps,v,w-steps,w,v)
  }
 }
 const POSITION=new Float32Array(p),indices=new Uint32Array(faces)
 return {attrs:{POSITION,NORMAL:scanNormals(POSITION,indices),COLOR_0:new Float32Array(tint)},
  arms:new Float32Array(p.length/3).fill(1),indices}
}
