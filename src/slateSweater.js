import {ramp} from './scanAnatomy.js'
import {scanNormals} from './scanOral.js'

// The original sweater, cuffs, fingers and trousers are one continuous
// surface. Cut above and below the contact, following the shirt over
// the chest and around the embroidered patch on the upper sleeve.
// The two contours are measured on HSR0042 in millimetres.
const upperCut=(x,y,z)=>{
 const a=Math.abs(x)
 return y-1322.13+126*ramp(a,222,283)+221*ramp(a,173,75)*ramp(z,57,98)+(221*ramp(a,227,143))*ramp(z,-89,-152)
}
const lowerCut=(x,y,z)=>{
 const a=Math.abs(x)
 return 839.62+136*ramp(a,77,153)+ramp(z,44,-88)*(253-136*ramp(a,77,153))-y
}

const mix=(a,b,t)=>a+(b-a)*t
const tau=2*Math.PI
const {sin,cos}=Math
const armWeight=(x,y,z)=>ramp(y,1140,1200)*ramp(y,1545,1440)*
 ramp(Math.abs(x)+.17*z,158-35*ramp(y,1330,1444),237-17*ramp(y,1330,1444))

// Clip on edges, including every duplicate vertex along the texture
// atlas. Traverse the two closed contours by position, preserving the
// separate UV coordinates on the retained triangles.
function cutSweater(input,triangles){
 const p=input.POSITION,count=p.length/3
 const field=new Float64Array(count),added=[],next=new Map()
 const faces=new Uint32Array(triangles.length)
 let length=0
 for(let i=0;i<count;i++){
  const x=p[i*3]*1000,y=p[i*3+1]*1000,z=p[i*3+2]*1000
  field[i]=Math.max(upperCut(x,y,z),lowerCut(x,y,z))
 }
 function cross(a,b){
  if(a>b)[a,b]=[b,a]
  const t=field[a]/(field[a]-field[b])
  const coord=k=>Math.fround(mix(p[a*3+k],p[b*3+k],t))*1000
  const position=[coord(0),coord(1),coord(2)]
  position.normal=[0,1,2].map(k=>mix(input.NORMAL[a*3+k],input.NORMAL[b*3+k],t))
  const id=count+added.length
  added.push({a,b,t})
  return {id,position,key:position.join()}
 }
 for(let j=0;j<triangles.length;j+=3){
  const a=triangles[j],b=triangles[j+1],c=triangles[j+2]
  if(field[a]>0&&field[b]>0&&field[c]>0){
   faces[length++]=a;faces[length++]=b;faces[length++]=c
  }else if(field[a]>0||field[b]>0||field[c]>0){
   const poly=[]
   let start,end
   for(const [u,v] of [[a,b],[b,c],[c,a]]){
    if(field[u]>0)poly.push(u)
    if((field[u]>0)===(field[v]>0))continue
    const edge=cross(u,v)
    if(field[u]>0)start=edge
    else end=edge
    poly.push(edge.id)
   }
   if(start.key!==end.key)next.set(start.key,{position:start.position,to:end.key})
   for(let k=2;k<poly.length;k++){
    faces[length++]=poly[0];faces[length++]=poly[k-1];faces[length++]=poly[k]
   }
  }
 }
 const attrs={}
 for(const [key,data] of Object.entries(input)){
  const stride=data.length/count,out=new data.constructor(data.length+added.length*stride)
  out.set(data)
  for(const [i,{a,b,t}] of added.entries()){
   const j=(count+i)*stride
   for(let k=0;k<stride;k++)out[j+k]=mix(data[a*stride+k],data[b*stride+k],t)
   if(key==='NORMAL'){
    const len=Math.hypot(out[j],out[j+1],out[j+2])
    for(let k=0;k<3;k++)out[j+k]/=len
   }
  }
  attrs[key]=out
 }
 const loops=[]
 while(next.size){
  const first=next.keys().next().value,ring=[]
  let key=first
  do{
   const edge=next.get(key)
   if(!edge)throw Error('Incomplete Slate shirt contour.')
   ring.push(edge.position)
   next.delete(key)
   key=edge.to
  }while(key!==first)
  loops.push(ring)
 }
 if(loops.length!==2)throw Error('Unexpected Slate shirt topology.')
 const [upper,lower]=loops.sort((a,b)=>b[0][1]-a[0][1])
 return {upper,lower:lower.reverse(),attrs,indices:faces.subarray(0,length)}
}

function closest(loop,point){
 let best=Infinity,index=0
 for(let i=0;i<loop.length;i++){
  const [x,y,z]=loop[i]
  const d=(x-point[0])**2+(y-point[1])**2+(z-point[2])**2
  if(d<best){best=d;index=i}
 }
 return index
}

function splitArms(upper){
 const sleeves=[]
 let torso=upper
 for(const s of [-1,1]){
  const front=closest(torso,[s*172,1322,72])
  const back=closest(torso,[s*222,1322,-102])
  const start=s>0?front:back,end=s>0?back:front
  const ordered=torso.slice(start).concat(torso.slice(0,start))
  const stop=(end-start+torso.length)%torso.length
  const u=ordered[0],v=ordered[stop],seam=[]
  // A shared curved underarm. Every vertex has identical weights
  // on both panels, even when the elbow rises above the waist.
  for(let i=1;i<40;i++){
   const t=i/40
   seam.push([mix(u[0],v[0],t),1322.13-31*sin(Math.PI*t),mix(u[2],v[2],t)])
  }
  sleeves.push(ordered.slice(0,stop+1).concat(seam.reverse()))
  torso=[u,...seam.reverse(),...ordered.slice(stop)]
 }
 return {torso,sleeves}
}

// Lay the fabric out in four quadrants. Parameterizing by distance
// along each contour avoids folding the cloth over at a concavity.
function contour(loop,x,z){
 const anchors=[]
 for(let i=0;i<4;i++){
  const a=tau*i/4
  let best=Infinity,index=0
  for(let j=0;j<loop.length;j++){
   const dx=loop[j][0]-x,dz=loop[j][2]-z
   const d=1-(dx*sin(a)+dz*cos(a))/Math.hypot(dx,dz)
   if(d<best){index=j;best=d}
  }
  anchors.push(index)
 }
 const ring=[]
 for(let i=0;i<4;i++){
  const first=anchors[i],end=anchors[(i+1)%4],base=ring.length
  let length=0
  for(let j=first;j!==end;j=(j+1)%loop.length){
   const p=loop[j],q=loop[(j+1)%loop.length]
   ring.push({p,t:length})
   length+=Math.hypot(p[0]-q[0],.12*(p[1]-q[1]),p[2]-q[2])
  }
  for(let j=base;j<ring.length;j++)ring[j].t=(i+ring[j].t/length)/4
 }
 let cursor=0
 function sample(t){
  while(cursor+1<ring.length&&ring[cursor+1].t<t)cursor++
  const a=ring[cursor],b=ring[(cursor+1)%ring.length]
  const f=(t-a.t)/((b.t||1)-a.t)
  const out=a.p.map((v,k)=>mix(v,b.p[k],f))
  if(a.p.normal&&b.p.normal)out.normal=a.p.normal.map((v,k)=>mix(v,b.p.normal[k],f))
  return out
 }
 return {ring,sample}
}

// Fold directions follow the waistband, elbow and knitted cuff. Drive
// them from the bind surface so the details move with the cloth.
const ridge=(x,width)=>Math.exp(-((x/width)**2))

function shirt(a,y){
 const c=cos(a),s=sin(a)
 const hem=y-(959.4+2.5*sin(a)-4*cos(3*a))
 const waist=ramp(hem,-1,6)
 const middle=ramp(y,974,1087),chest=ramp(y,1098,1294)
 const depth=154+3*waist+9*middle+4*chest
 const width=217-7*waist-22*middle-2*chest
 const crease=hem-64+12*sin(2*a+1)+6*sin(5*a)
 const back=ramp(c,.64,-.71)
 const ripple=sin(5*a+.021*y)*1.92+sin(9*a-.017*y+.56)*1.68+sin(16*a+.029*y)
 const folds=3.9*ridge(crease-9,11)-2.15*ridge(crease,8)+
  (4+7*back)*sin(.127*y+3*sin(2*a)+1.2*sin(4*a))*ridge(y-1094,85)*(.27+.73*back)
 const seam=2.4*ridge(hem-4,3.4)-1.42*ridge(hem+2,2.35)
 const d=seam+folds+(.25+.75*middle)*ripple
 const x=4+(width+d)*s
 const flat=1+(.153-.096*middle)*s*s*ramp(c,0,.57)
 const fly=1.7*ridge(x-2,4)*ramp(hem,-4,-16)
 const z=-52+15*middle+10*chest+(depth*flat+d+fly)*c
 const tone=33-8*waist+4*middle+8*back+3*ramp(Math.abs(s),.48,.89)-
  8*ridge(hem,2.62)-3*ridge(crease,6)+.44*folds-1.8*fly
 return [x,z,tone]
}

// [height, distance from centre, forward depth, radii]. Keep a little
// clearance along the side of the body, including at the elbow crease.
const sleeveProfile=[
 [887,283,82,38,43],[931,280,76,40,45],[944,279,74,43,48],
 [960,278,72,51,54],[1000,275,66,55,58],[1085,270,54,63,68],
 [1137,266,45,65,71],[1175,263,38,66,76],[1210,256,27,65,80],
 [1260,251,8,65,81],[1324,241,-13,64,90]
]
function sleeve(a,y,side){
 let i=1
 while(i<sleeveProfile.length-1&&y>sleeveProfile[i][0])i++
 const lo=sleeveProfile[i-1],hi=sleeveProfile[i]
 const t=(y-lo[0])/(hi[0]-lo[0])
 const at=k=>mix(lo[k],hi[k],t)
 const s=sin(a),c=cos(a)
 const inner=ramp(-s*side,-.45,.85),front=ramp(c,-.22,.76)
 const u=y+9*sin(a+.6*side)+6.1*sin(2*a+y*.012)+2.4*cos(3*a-side)
 const k=.267*u+1.2*sin(.044*y+side)+.35*sin(5*a)+.68*sin(3*a+.02*y)
 const bunch=(.18+front+.29*inner)*ridge(y-1160,49)*(.84+.29*cos(3.8*a+.4*side))
 const seam=y-946-3*sin(a)
 const cuff=ramp(seam,3,-3)
 const folds=(2.16*sin(k)+.66*cos(2*k+1.4))*bunch+
  1.38*sin(.222*u+sin(3*a))*ridge(y-973,39)+.86*cos(.083*y+4*sin(a))
 const pleats=1.7*sin(5*a+.021*y)+1.13*cos(9*a-.018*y)
 const d= (1-cuff)*(folds+pleats)+1.4*ridge(seam+3,2.9)-1.7*ridge(seam,2)+
  .68*cuff*sin(38*a)+1.05*ridge(y-892,2.4)
 const x=side*at(1)+s*(at(3)+d)
 const z=at(2)+c*(at(4)+d)
 const tone=37-9*inner-3*front+3*s*side+.52*folds-6*ridge(seam,2.5)+
  cuff*(1.8*sin(38*a)-3)-4*ridge(y-888,1.8)
 return [x,z,tone]
}

// Join contours of different densities without adding T junctions.
function stitch(a,b,indices){
 let i=0,j=0
 while(i<a.length||j<b.length){
  const u=a[i%a.length].id,v=b[j%b.length].id
  if(i<a.length&&(j===b.length||(a[i+1]?.t??1)<(b[j+1]?.t??1))){
   i++
   indices.push(u,v,a[i%a.length].id)
  }else{
   j++
   indices.push(u,v,b[j%b.length].id)
  }
 }
}

function panels(torso,lower,sleeves){
 const positions=[],colors=[],arms=[],faces=[],uv=[],normals=[]
 // Reuse a continuous patch of charcoal yarn from the captured atlas.
 const repeat=t=>Math.abs(2*(t-Math.floor(t)) - 1)
 function add([x,y,z],value,arm,t,normal,amount=1){
  const id=positions.length/3
  positions.push(.001*x,.001*y,.001*z)
  arms.push(arm)
  if(normal&&amount>0)normals.push({id,normal,amount})
  uv.push((2220+481*repeat(t*(arm>.5?2:5)))/8192,(2050+574*repeat(y/301))/8192)
  const linear=Math.min(1,((Math.max(13,value)+14.025)/51)**2.4)
  colors.push(linear,linear,linear)
  return {t,id}
 }
 function edge({p,t},side){
  const [x,y,z]=p
  const shade=side?sleeve(t*tau,y,side):shirt(t*tau,y)
  return add(p,shade[2],armWeight(x,y,z),t,p.normal)
 }
 function loft(start,side=0){
  const top=contour(start,240*side,side?12:-43)
  const bottom=side?null:contour(lower,0,-43)
  const across=side?136:284,rows=side?108:86
  let last=top.ring.map(v=>edge(v,side))
  const columns=Array.from({length:across},(_,i)=>{
   const t=i/across,a=t*tau
   const hi=top.sample(t),lo=bottom?.sample(t)??[0,887,0]
   const at=y=>side?sleeve(a,y,side):shirt(a,y)
   return {hi,lo,t,at,upper:at(hi[1]),lower:at(lo[1])}
  })
  // Fair the displacement along the seam before fading into the panel.
  // The raw scan contains fine puckers which should die out near the
  // original edge instead of stretching into long vertical grooves.
  for(const [i,column] of columns.entries()){
   for(const [edge,shape] of [['hi','upper'],['lo','lower']]){
    let dx=0,dz=0,sum=0
    for(let k=-11;k<=11;k++){
     const near=columns[(i+k+across)%across]
     const weight=ridge(k,5.8)
     dx+=weight*(near[edge][0]-near[shape][0])
     dz+=weight*(near[edge][2]-near[shape][1])
     sum+=weight
    }
    column[edge+'Fit']=[dx/sum,dz/sum]
   }
  }
  for(let j=1;j<=(side?rows:rows-1);j++){
   const ring=columns.map(({hi,lo,t,at,upper,lower,hiFit,loFit})=>{
    const y=mix(hi[1],lo[1],j/rows),[x,z,tone]=at(y)
    const height=hi[1]-lo[1]
    const u=ramp(hi[1]-y,Math.min(side?95:82,height),0),v=side?0:ramp(y-lo[1],Math.min(68,height),0)
    const smooth=Math.min(39,height*.48)
    const d=ramp(hi[1]-y,0,smooth),e=ramp(y-lo[1],0,smooth)
    const p=[x+u*mix(hi[0]-upper[0],hiFit[0],d)+v*mix(lo[0]-lower[0],loFit[0],e),y,
     z+u*mix(hi[2]-upper[1],hiFit[1],d)+v*mix(lo[2]-lower[1],loFit[1],e)]
    const w=mix(side?1:0,armWeight(...hi),ramp(hi[1]-y,74,0))
    const normal=hi[1]-y<y-lo[1]?hi.normal:lo.normal
    const fade=ramp(Math.min(hi[1]-y,y-lo[1]),24,0)
    return add(p,tone,w,t,normal,fade)
   })
   stitch(last,ring,faces)
   last=ring
  }
  if(!side){
   stitch(last,bottom.ring.map(v=>edge(v,0)),faces)
   return
  }
  for(const [y,rx,rz,tone] of [[885,37,42,29],[884,34,40,23],[886,30,34,17],[907,23,26,14]]){
   const ring=columns.map(({t})=>add([283*side+rx*sin(t*tau),y,82+rz*cos(t*tau)],tone,1,t))
   stitch(last,ring,faces)
   last=ring
  }
 }
 loft(torso)
 loft(sleeves[0],-1)
 loft(sleeves[1],1)
 const POSITION=Float32Array.from(positions),indices=Uint32Array.from(faces)
 const NORMAL=scanNormals(POSITION,indices)
 for(const {id,normal,amount} of normals){
  const j=3*id
  for(let k=0;k<3;k++)NORMAL[j+k]=mix(NORMAL[j+k],normal[k],amount)
  const length=Math.hypot(NORMAL[j],NORMAL[j+1],NORMAL[j+2])
  for(let k=0;k<3;k++)NORMAL[j+k]/=length
 }
 return {indices,arms:Float32Array.from(arms),
  attrs:{POSITION,NORMAL,COLOR_0:Float32Array.from(colors),TEXCOORD_0:Float32Array.from(uv),
   _FORMA_SKIN:new Float32Array(arms.length),_FORMA_ROUGHNESS:new Float32Array(arms.length).fill(.74)}}
}

// Ease the retained front of the sweater into the reconstructed cloth
// on the same curved surface. Keep the centre folds on the chest and
// seat, and carry the knitted hem across the hidden area at 96 cm.
function drapeFront({attrs,indices}){
 const p=attrs.POSITION,blend=new Float32Array(p.length/3)
 for(let v=0;v<blend.length;v++){
  const x=p[v*3]*1000,y=p[v*3+1]*1000,z=p[v*3+2]*1000,a=Math.abs(x)
  if(a>191||y<770||y>1380||z<19)continue
  const lo=lowerCut(x,y,z),hi=upperCut(x,y,z)
  const weight=ramp(a,191,142)*ramp(z,19,60)*ramp(hi,76,-8)*ramp(lo,51,-4)
  if(!weight)continue
  let angle=Math.asin(Math.max(-.91,Math.min(.91,(x-4)/206)))
  let depth
  for(let i=0;i<3;i++){
   const [width,d]=shirt(angle,y)
   depth=d
   angle+=Math.max(-.1,Math.min(.1,(x-width)/(202*cos(angle))))
  }
  p[v*3+2]=mix(z,depth,weight)*.001
  blend[v]=Math.min(1,weight*1.8)
 }
 const n=scanNormals(p,indices)
 for(let v=0;v<blend.length;v++){
  const w=blend[v]
  if(!w)continue
  const j=v*3,out=attrs.NORMAL
  for(let k=j;k<j+3;k++)out[k]=mix(out[k],n[k],w)
  const length=Math.hypot(out[j],out[j+1],out[j+2])
  if(length>1e-8)for(let k=j;k<j+3;k++)out[k]/=length
 }
}
export function tailorSlate(input,triangles){
 const {upper,lower,attrs,indices}=cutSweater(input,triangles)
 const {torso,sleeves}=splitArms(upper)
 const arms=new Float32Array(attrs.POSITION.length/3)
 const p=attrs.POSITION
 for(let i=0;i<arms.length;i++)arms[i]=armWeight(1000*p[i*3],1000*p[i*3+1],1000*p[i*3+2])
 const sweater=panels(torso,lower,sleeves)
 drapeFront({attrs,indices})
 drapeFront(sweater)
 return {attrs,indices,arms,sweater}
}
