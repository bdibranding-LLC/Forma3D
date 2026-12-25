// Locations measured in mm on the two oriented LOD0 surfaces. A photograph
// captures the live iris, but reconstruction often projects lashes in front
// of the lids or indents the pupil. Retain the UVs and fit the eye surface.
const eyes=[
 [[-36.3,1587.3,88,.35],[20.3,1586,97,-.026]],
 [[-32,1700.3,102,.19],[39,1698.7,97.4,-.27]]
]
const smooth=v=>{
 v=Math.min(1,Math.max(0,v))
 return v*v*(3-2*v)
}
const oval=(u,v)=>smooth((1-u*u-v*v)*1.8)
function zone(index,x,y,z){
 const first=!index,mid=first?-8:4,h=first?1550:1680
 const front=smooth((z-27)/36)
 const face=front*oval((x-mid)/(first?64:92),(y-h)/(first?138:161))
 const brow=front*oval((x-mid)/62,(y-h-(first?57:44))/13)
 const hair=first?Math.max(smooth((y-1646)/22),smooth((Math.abs(x+6)-47)/18)*smooth((y-1395)/67)):smooth((y-1775)/30)
 let socket=0,cornea=0,depth=0,wet=0
 if(z>55)for(const [cx,cy,cz,slope] of eyes[index]){
  const u=x-cx,v=y-cy
  socket=Math.max(socket,oval(u/20,v/13))
  const dx=u/(first?14:16.5),dy=(v+.04*u)/(first?5:5.4)
  // Carry the lower lid past the whole projecting ridge before blending
  // back to the cheek. Preserve the nose bridge and upper eyelid fold.
  const a=Math.max(oval(u/23,v/15.5),first?oval((u+(cx<0?3:-3))/25,(v+4)/13):0)
  if(a){
   const lid=Math.sqrt(dx*dx+dy*dy)
   cornea=a
   depth=cz+slope*u-.014*u*u-.007*v*v+1.12*Math.exp(-.043*(u*u+v*v))+
    .47*Math.exp(-(((lid-1.02)*4)**2))+.09*v
   wet=smooth((1-dx*dx-dy*dy)*2)
  }
 }
 const lip=oval((x-mid)/(first?25:34),(y-h+(first?34:51))/9)*front
 const forehead=oval((x-mid)/61,(y-h-91)/35)*front
 const blemish=first?oval((x+51)/11,(y-1631)/15):oval((x+32)/8,(y-1639)/8)
 const fabric=first?0:.19*smooth((1560-y)/35)*smooth((y-1070)/90)
 const weight=Math.max(.034,.065*face,.47*hair,.56*brow,.85*forehead,blemish,socket,fabric)
 const skin=face*(1-hair)
 // Darken only the underside of the captured hair and the sparse crown,
 // where the original reconstruction includes light from the background.
 const curtain=smooth((Math.abs(x+5)-42)/15)*smooth((y-1398)/33)*smooth((1630-y)/85)
 const temple=smooth((x-33)/12)*smooth((z-70)/12)*smooth((y-1530)/24)*smooth((1655-y)/27)
 const base=first?Math.max(curtain,temple):Math.max(smooth((y-1787)/28),
  smooth((Math.abs(x)-76)/14)*smooth((y-1733)/42))
 return {weight,cornea,depth,skin,wet,lip,hair,base}
}

// Relax on the original welded topology. Strong local filtering targets
// the floating ridges, with a much smaller pass on the surrounding cloth.
export function refineScan(points,triangles,index){
 const n=points.length/3,deg=new Uint16Array(n),prev=points.slice()
 const move=new Float32Array(n),sum=new Float32Array(points.length)
 const mask=new Float32Array(n),roughness=new Float32Array(n),shade=new Uint8Array(n)
 for(let i=0;i<n;i++){
  const j=i*3
  move[i]=zone(index,points[j]*1000,points[j+1]*1000,points[j+2]*1000).weight
 }
 for(const v of triangles)deg[v]+=2
 for(let step=0;step<28;step++){
  sum.fill(0)
  for(let i=0;i<triangles.length;i+=3){
   const a=triangles[i]*3,b=triangles[i+1]*3,c=triangles[i+2]*3
   for(let d=0;d<3;d++){
    const x=points[a+d],y=points[b+d],z=points[c+d]
    sum[a+d]+=y+z
    sum[b+d]+=x+z
    sum[c+d]+=x+y
   }
  }
  for(let i=0;i<n;i++)if(deg[i]){
   const m=.74*move[i]
   for(let j=i*3;j<i*3+3;j++)points[j]+=m*(sum[j]/deg[i]-points[j])
  }
 }
 for(let i=0;i<n;i++){
  const j=i*3
  const {cornea,depth,skin,wet,lip,hair,base}=zone(index,prev[j]*1000,prev[j+1]*1000,prev[j+2]*1000)
  // Keep the captured eye line, and restore the curved sheen of the globe.
  if(cornea){
   for(let d=0;d<2;d++)points[j+d]+=(prev[j+d]-points[j+d])*cornea*.98
   points[j+2]+=(depth/1000-points[j+2])*cornea
  }
  mask[i]=skin*(1-wet)
  shade[i]=Math.round(255*(1-.87*base))
  roughness[i]=.74+.085*hair-.176*skin-.375*wet-.11*lip
 }
 // Blend the perimeter of each fitted eye into the surrounding socket.
 // Only filter depth, leaving the photographic features in register.
 const around=[]
 for(const [cx,cy] of eyes[index]){
  const field=[]
  for(let j=0;j<points.length;j+=3){
   const x=points[j]*1000-cx,y=points[j+1]*1000-cy,z=points[j+2]*1000
   if(z<58||Math.abs(x)>32||Math.abs(y)>29)continue
   const blend=oval(x/27,(y+3)/23)*smooth((Math.hypot(x*.61,y)-4)/3)
   field.push({j,x,y,z,blend})
  }
  for(const a of field){
   if(!a.blend)continue
   let weight=0,total=0
   for(const b of field){
    const r2=(a.x-b.x)**2+(a.y-b.y)**2
    if(r2>100)continue
    const w=Math.exp(-r2/23)
    weight+=w
    total+=w*b.z
   }
   around.push([a.j+2,(total/weight-a.z)*a.blend*.00093])
  }
 }
 for(const [j,delta] of around)points[j]+=delta
 return {mask,roughness,shade}
}
