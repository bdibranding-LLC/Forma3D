import {ramp} from './scanAnatomy.js'

// The margin curves were traced on the LOD0 texture at 12 samples/mm,
// looking down -Z. Each row is [column, upper waterline, lower waterline].
// Keeping the actual canthi and asymmetry matters at portrait distances.
const margins=[
 [
  [[134,215,215],[166,206,222],[206,185,244],[253,170,262],[309,168,271],[356,173,265],[402,196,257],[441,222,257],[464,245,254],[468,251,251]],
  [[832,259,259],[856,238,267],[903,208,273],[951,193,286],[1003,191,294],[1059,196,291],[1104,215,282],[1141,238,267],[1167,255,255]]
 ],
 [
  [[193,221,221],[224,214,230],[273,197,255],[321,179,270],[378,166,274],[427,169,269],[478,188,258],[525,215,253],[556,244,255],[563,258,258]],
  [[1022,265,265],[1045,235,266],[1087,207,269],[1152,186,285],[1215,182,292],[1272,188,284],[1324,210,268],[1374,235,249],[1394,246,246]]
 ]
]
export const lidNames=['eyeBlinkRight','lidArcRight','eyeSquintRight','eyeBlinkLeft','lidArcLeft','eyeSquintLeft']
export const eyeHeight=name=>name==='Juniper'?1586:1700
export function eyeColumn(name,side,u){
 const points=margins[+(name!=='Juniper')][side],x=points[0][0]+u*(points.at(-1)[0]-points[0][0])
 let index=1
 while(index<points.length-1&&points[index][0]<x)index++
 const a=points[index-1],b=points[index]
 const prev=points[index-2]??a,next=points[index+1]??b
 const w=b[0]-a[0],t=(x-a[0])/w
 function sample(i){
  const d0=w*(b[i]-prev[i])/(b[0]-prev[0]),d1=w*(next[i]-a[i])/(next[0]-a[0])
  return a[i]+(b[i]-a[i])*t*t*(3-2*t)+t*(1-t)*(d0*(1-t)-d1*t)
 }
 const top=sample(1),bottom=sample(2)
 const blend=ramp(u,0,.076)*ramp(u,1,.924)
 // A closed lid has a continuous shallow arc between its inner and
 // outer corners, independent of irregularities along the open margin.
 const arc=(1-u)*points[0][1]+u*points.at(-1)[1]+(name==='Juniper'?21.5:16)*4*u*(1-u)
 const seal=.25*(top+.829*(bottom-top))+.75*Math.min(bottom,Math.max(top,arc))
 return {x,top,bottom,seal,blend}
}

// Return the photographed point for a vertex on the unfolded lid. The
// eyeliner and lower lashes retain their thickness while the skin above
// the margin unrolls during closure.
export function lidSample(name,side,upper,u,v){
 const {x,top,bottom,seal,blend}=eyeColumn(name,side,u)
 const start=upper?top+2*blend:bottom-2*blend
 const width=upper?94:78
 const t=v*width
 const margin=upper?(name==='Juniper'?26:13):10
 const flex=1-ramp(t,margin,width)
 const y=start+(upper?-t:t)
 const end=y+flex*(seal+(upper?2:-2)*blend-start)
 return {x,y,end,blend,flex}
}

// Rasterize only the orbital area. The same projection supplies exact
// surface depth at runtime and atlas UVs in the offline preparation tool.
export const projectionWidth=1500,projectionHeight=440
export function projectSockets(name,p,indices,uv){
 const w=projectionWidth,h=projectionHeight,cy=eyeHeight(name)
 const depth=new Float32Array(w*h),tex=uv&&new Float32Array(w*h*2)
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2]
  const ax=p[3*a]*12000+750,ay=220+(cy-p[3*a+1]*1000)*12
  if(ay< -120||ay>h+120||p[3*a+2]<.05)continue
  const bx=p[3*b]*12000+750,by=220+(cy-p[3*b+1]*1000)*12
  const cx=p[3*c]*12000+750,cy2=220+(cy-p[3*c+1]*1000)*12
  const d=(by-cy2)*(ax-cx)+(cx-bx)*(ay-cy2)
  if(Math.abs(d)<1e-9)continue
  const x0=Math.max(0,Math.ceil(Math.min(ax,bx,cx))),x1=Math.min(w-1,Math.max(ax,bx,cx))
  const y0=Math.max(0,Math.ceil(Math.min(ay,by,cy2))),y1=Math.min(h-1,Math.max(ay,by,cy2))
  for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++){
   const l=((by-cy2)*(x-cx)+(cx-bx)*(y-cy2))/d,r=((cy2-ay)*(x-cx)+(ax-cx)*(y-cy2))/d,k=1-l-r
   if(l< -1e-6||r< -1e-6||k< -1e-6)continue
   const z=(p[a*3+2]*l+p[b*3+2]*r+p[c*3+2]*k)*1000,j=y*w+x
   if(z<=depth[j])continue
   depth[j]=z
   if(uv)for(let m=0;m<2;m++)tex[2*j+m]=uv[2*a+m]*l+uv[2*b+m]*r+uv[2*c+m]*k
  }
 }
 function sample(x,y){
  const i=Math.floor(x)+Math.floor(y)*w,fx=x%1,fy=y%1
  const z=(1-fy)*(depth[i]*(1-fx)+depth[i+1]*fx)+fy*(depth[i+w]*(1-fx)+depth[i+w+1]*fx)
  if(!(z>40))throw Error('The eyelid does not match this scan.')
  return z
 }
 return {sample,tex}
}

const columns=88,rows=24
const mix=(a,b,t)=>a.map((v,j)=>v+(b[j]-v)*t)
const delta=(a,b)=>a.map((v,j)=>v-b[j])
function unitNormal(a,b){
 const x=a[1]*b[2]-a[2]*b[1],y=a[2]*b[0]-a[0]*b[2],z=a[0]*b[1]-a[1]*b[0]
 const length=Math.hypot(x,y,z)||1
 return [x/length,y/length,z/length]
}

export function eyelids(name,p,indices){
 const {sample}=projectSockets(name,p,indices)
 const positions=[],normals=[],st=[],mask=[],roughness=[],faces=[]
 const moving=lidNames.map(()=>({position:[],normal:[]}))
 const cy=eyeHeight(name)
 const vertex=(side,states,ns,uv,fibre=false)=>{
  const [open,closed,mid,squint]=states
  positions.push(...open.map(v=>v*.001))
  normals.push(...ns[0])
  st.push(...uv)
  mask.push(fibre?0:.96)
  roughness.push(fibre?.82:.58)
  const changes=[delta(closed,open),delta(mid,mix(open,closed,.5)),delta(squint,open)]
  const directions=[delta(ns[1],ns[0]),delta(ns[2],mix(ns[0],ns[1],.5)),delta(ns[3],ns[0])]
  for(const [i,target] of moving.entries()){
   const k=i-3*side
   target.position.push(...(changes[k]??[0,0,0]).map(v=>v*.001))
   target.normal.push(...(directions[k]??[0,0,0]))
  }
 }
 for(let side=0;side<2;side++)for(const upper of [true,false]){
  const start=positions.length/3
  const row=(i,j)=>j*(columns+1)+i
  const grid=[]
  for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
   const u=i/columns,v=j/rows
   const {x,y,end,blend,flex}=lidSample(name,side,upper,u,v)
   const bulge=blend*(1-v)
   function point(py,amount){
    const rim=(upper?.38:.23)+.27*amount
    const z=sample(x,py)+rim*bulge+.12*bulge*Math.sin(Math.PI*v)-.07*(1-bulge)
    return [(x-750)/12,cy+(220-py)/12,z]
   }
   grid.push([point(y,0),point(end,1),point((y+end)*.5,.83),point(y+(upper?3:-13)*blend*flex,.22)])
  }
  for(let j=0;j<=rows;j++)for(let i=0;i<=columns;i++){
   const k=row(i,j),states=grid[k]
   const nx=grid[row(Math.min(columns,i+1),j)],px=grid[row(Math.max(0,i-1),j)]
   const ny=grid[row(i,Math.min(rows,j+1))],py=grid[row(i,Math.max(0,j-1))]
   const ns=states.map((_,m)=>unitNormal(delta(nx[m],px[m]),upper?delta(ny[m],py[m]):delta(py[m],ny[m])))
   vertex(side,states,ns,[(side*512+16+i/columns*480)/1024,((upper?0:240)+12+j/rows*216)/512])
   if(i&&j){
    const a=start+k,b=a-1,c=a-columns-1,d=c-1
    if(upper)faces.push(d,c,a,a,b,d)
    else faces.push(d,b,a,a,c,d)
   }
  }
  if(!upper)continue
  // Small curved, tapered fibres. Their roots follow the moving margin
  // while the tips turn down on closure instead of penetrating the eye.
  for(let i=4;i<columns-4;i++){
   const u=i/columns,outer=side?u:1-u
   const length=(name==='Juniper'?3.8:2.3)*(.41+.61*outer)*(.86+.14*Math.sin(17*i))
   const root=grid[row(i,1)],offset=positions.length/3
   const dirs=[[0,.1,1],[0,-.77,.63],[0,-.33,.94],[0,.04,1]]
   for(let j=0;j<=4;j++){
    const t=j/4
    // Shading follows the slope of each curved lash. Its growth direction
    // is tangent to the ribbon, not the surface normal.
    const ns=dirs.map(([,y,z])=>unitNormal([1,0,0],[0,y-.22+.98*t,z+.05-.24*t]))
    for(const sign of [-1,1]){
     const states=root.map(([x,y,z],m)=>[
      x+sign*.054*(1-.95*t)+length*t*((u-.5)*.93+.13*Math.cos(i*5)),
      y+length*t*(dirs[m][1]-.22+.49*t),z+length*t*(dirs[m][2]+.05-.12*t)
     ])
     vertex(side,states,ns,[.5,.972],true)
    }
    if(j){
     const a=offset+j*2
     faces.push(a-2,a-1,a+1,a+1,a,a-2)
    }
   }
  }
 }
 return {positions:new Float32Array(positions),normals:new Float32Array(normals),
  uv:new Float32Array(st),skin:new Float32Array(mask),roughness:new Float32Array(roughness),indices:new Uint32Array(faces),
  targets:moving.map(t=>({position:new Float32Array(t.position),normal:new Float32Array(t.normal)}))}
}
