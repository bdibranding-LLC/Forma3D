// Approximate occlusion in the *selected* groom from its total projected
// fiber area. The 64³ grid is temporary, computed in the decoder worker.
// It shades clump interiors without covering the clear space between locks.
const N=64, row=N*N, cells=N*row
const smooth=(a,b,step)=>{
 for(let i=0;i<cells;i++){
  const x=(i/step)&63
  b[i]=a[i]*.5+.25*((x?a[i-step]:0)+(x<63?a[i+step]:0))
 }
}
export function coverageField(xyz,counts,radii,step){
 const projected=new Float32Array(cells)
 const scratch=new Float32Array(cells)
 const [sx,sy,sz]=step
 const dx=sx*1024,dy=sy*1024,dz=sz*1024
 const scale=2e-6/((dx*dy+dx*dz+dy*dz)/3)
 let index=0
 for(let strand=0;strand<counts.length;strand+=4){
  const end=index+counts[strand]
  for(let p=index+1;p<end;p++){
   const a=3*p,x=xyz[a-3],y=xyz[a-2],z=xyz[a-1]
   const ux=xyz[a]-x,uy=xyz[a+1]-y,uz=xyz[a+2]-z
   const lx=ux*sx,ly=uy*sy,lz=uz*sz
   const len=Math.sqrt(lx*lx+ly*ly+lz*lz)
   const samples=Math.min(16,1+(Math.max(Math.abs(ux),Math.abs(uy),Math.abs(uz))>>10))
   const area=len*(radii[p]+radii[p-1])*.5*scale/samples
   for(let j=0;j<samples;j++){
    const f=(j+.5)/samples
    const at=((x+ux*f)>>10)+(((y+uy*f)>>10)<<6)+(((z+uz*f)>>10)<<12)
    projected[at]+=area
   }
  }
  index=end
 }
 smooth(projected,scratch,1)
 smooth(scratch,projected,N)
 smooth(projected,scratch,row)
 for(let i=0;i<cells;i++)projected[i]=Math.exp(-scratch[i]*.72)
 scratch.fill(0)
 // Gather skylight and side light along five directions. Local scattering
 // prevents a completely opaque voxel producing unnaturally black shadows.
 function ray(origin,jump,weight){
  let trans=1
  for(let j=0,i=origin;j<N;j++,i+=jump){
   const next=trans*projected[i]
   scratch[i]+=weight*(trans+next)*.5
   trans=next*.945+.055
  }
 }
 for(let i=0;i<row;i++){
  const plane=(i&63)+(i>>6)*row
  ray(plane+63*N,-N,.40)
  ray(i*N,1,.15);ray(i*N+63,-1,.15)
  ray(i,row,.15);ray(i+63*row,-row,.15)
 }
 smooth(scratch,projected,1)
 smooth(projected,scratch,N)
 smooth(scratch,projected,row)
 return projected
}
export function sampleCoverage(grid,x,y,z){
 const a=x*(63/65536),b=y*(63/65536),c=z*(63/65536)
 const base=(a|0)+((b|0)<<6)+((c|0)<<12)
 const u=a-(a|0),v=b-(b|0),w=c-(c|0)
 const p=base+row
 const lo=(grid[base]*(1-u)+grid[base+1]*u)*(1-v)+(grid[base+64]*(1-u)+grid[base+65]*u)*v
 const hi=(grid[p]*(1-u)+grid[p+1]*u)*(1-v)+(grid[p+64]*(1-u)+grid[p+65]*u)*v
 return lo*(1-w)+hi*w
}
