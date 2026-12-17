import {coverageField,sampleCoverage} from './strandShadow.js'

// FHR2 retains every fitted control point. Work in small independent indexed
// chunks, so no guide crosses a draw boundary and all indices fit in 16 bits.
const maxKnots = 32760
const invalid = () => {throw Error('The full hairstyle file is damaged.')}
// Two small crown loops on Wavy sit well above the surrounding part.
// Ease the free lengths towards its rounded envelope before deriving
// tangents, shadows and hairline arc lengths. Never move a follicle.
function settleCrown(xyz,meta,x,y,z,sx,sy,sz){
 const fade=t=>{t=Math.max(0,Math.min(t,1));return t*t*(3-2*t)}
 for(let k=0,p=0;k<meta.length;k+=4){
  const end=p+3*meta[k],rx=xyz[p],ry=xyz[p+1],rz=xyz[p+2]
  for(p+=3;p<end;p+=3){
   const Y=y+sy*xyz[p+1]
   if(Y<1.712)continue
   const Z=z+sz*xyz[p+2],X=Math.abs(x+sx*xyz[p]+.006)
   if(Z<=-.033||X>=.062)continue
   const d=Y-1.753+2.9*Math.max(0,Z-.01)**2+.8*X*X
   if(d<=0)continue
   const length=Math.hypot(sx*(xyz[p]-rx),sy*(xyz[p+1]-ry),sz*(xyz[p+2]-rz))
   const bend=fade((length-.006)/.036)*fade((Z+.033)/.040)*fade((.062-X)/.022)
   xyz[p+1]=Math.max(0,xyz[p+1]-Math.round(.84*bend*d*d/(d+.010)/sy))
  }
 }
}

export function decodeStrands(data,key) {
 if(data.byteLength<36)invalid()
 const h=new DataView(data)
 const strands=h.getUint32(4,true),points=h.getUint32(8,true)
 if(h.getUint32(0)!==0x46485232||!strands||points<strands*2||points>8000000||
    data.byteLength!==36+strands*4+points*7)invalid()
 const [x,y,z,sx,sy,sz]=new Float32Array(data,12,6)
 if(![x,y,z,sx,sy,sz].every(Number.isFinite)||Math.min(sx,sy,sz)<=0||Math.max(sx,sy,sz)>.0001)invalid()
 const meta=new Uint8Array(data,36,strands*4)
 const xyz=new Uint16Array(data,36+strands*4,points*3)
 const radii=new Uint8Array(data,36+strands*4+points*6,points)
 const low=[x,y,z],size=[65535*sx,65535*sy,65535*sz]
 const ranges=[]
 let start=0,offset=0
 for(let i=0,p=0;i<strands;i++){
  const n=meta[4*i]
  if(n<2)invalid()
  if(p-offset+n>maxKnots){
   ranges.push([start,i,offset,p])
   start=i; offset=p
  }
  p+=n
  if(i===strands-1&&p!==points)invalid()
 }
 ranges.push([start,strands,offset,points])
 if(key==='studio-2')settleCrown(xyz,meta,x,y,z,sx,sy,sz)
 const cover=coverageField(xyz,meta,radii,[sx,sy,sz])
 // One immutable root per guide, in file order, even across draw boundaries.
 const roots=new Float32Array(3*strands)
 const chunks=[]
 for(const [first,last,from,to] of ranges){
  const count=to-from
  const positions=new Uint16Array(count*6)
  const vectors=new Int8Array(count*8)
  const colors=new Uint8Array(count*8)
  const bindings=new Uint16Array(count*4)
  const indices=new Uint16Array((count-last+first)*6)
  // Interleave a uniformly distributed subset first. Only while actively
  // moving a heavy groom, the renderer may draw this prefix for responsiveness.
  let motion=0
  for(let i=first;i<last;i+=6)motion+=6*(meta[i*4]-1)
  let firstIndex=0,restIndex=motion
  for(let i=first,p=from;i<last;i++){
   const n=meta[4*i],r=meta[4*i+1],g=meta[4*i+2],b=meta[4*i+3]
   roots[3*i]=x+sx*xyz[3*p]
   roots[3*i+1]=y+sy*xyz[3*p+1]
   roots[3*i+2]=z+sz*xyz[3*p+2]
   let arc=0
   const moving=(i-first)%6===0
   let cursor=moving?firstIndex:restIndex
   for(let j=0;j<n;j++,p++){
    const a=p*3,k=p-from,t=k*8,v=k*6
    positions[v]=positions[v+3]=xyz[a]
    positions[v+1]=positions[v+4]=xyz[a+1]
    positions[v+2]=positions[v+5]=xyz[a+2]
    // 22 bits address all possible guides (8M knots, >=2 per guide).
    // Use the remaining 10 for distance along the 12–85 mm transition.
    if(j && arc<.085){
     const dx=sx*(xyz[a]-xyz[a-3]),dy=sy*(xyz[a+1]-xyz[a-2]),dz=sz*(xyz[a+2]-xyz[a-1])
     arc+=Math.sqrt(dx*dx+dy*dy+dz*dz)
    }
    const u=Math.round(1023*Math.min(1,Math.max(0,(arc-.012)/.073)))
    bindings[4*k]=bindings[4*k+2]=i&65535
    bindings[4*k+1]=bindings[4*k+3]=((i>>16)<<10)|u
    const l=j?a-3:a,h=j+1===n?a:a+3
    const tx=sx*(xyz[h]-xyz[l]),ty=sy*(xyz[h+1]-xyz[l+1]),tz=sz*(xyz[h+2]-xyz[l+2])
    const sq=tx*tx+ty*ty+tz*tz
    const unit=sq>1e-16?127/Math.sqrt(sq):0
    vectors[t]=vectors[t+4]=Math.round(tx*unit)
    vectors[t+1]=vectors[t+5]=unit?Math.round(ty*unit):127
    vectors[t+2]=vectors[t+6]=Math.round(tz*unit)
    const sky=sampleCoverage(cover,xyz[a],xyz[a+1],xyz[a+2])
    const rootFade=.56+.44*Math.min(1,j*5/(n-1))
    vectors[t+3]=vectors[t+7]=Math.round(127*rootFade*(.24+.76*sky))
    colors[t]=colors[t+4]=r
    colors[t+1]=colors[t+5]=g
    colors[t+2]=colors[t+6]=b
    colors[t+3]=colors[t+7]=radii[p]
    if(j+1<n){
     const side=2*k
     indices[cursor++]=side;indices[cursor++]=side+1;indices[cursor++]=side+2
     indices[cursor++]=side+1;indices[cursor++]=side+3;indices[cursor++]=side+2
    }
   }
   if(moving)firstIndex=cursor
   else restIndex=cursor
  }
  if(firstIndex!==motion||restIndex!==indices.length)invalid()
  chunks.push({positions,vectors,colors,bindings,indices,motion})
 }
 return {strands,points,low,size,roots,chunks}
}
