const {floor,min,sqrt}=Math
const mix=(a,b,t)=>a+(b-a)*t
// A continuous 3D lattice in undeformed, reference millimetres. A sample
// at the same point must agree across islands, resolutions and the UV seam.
// Hashing cell coordinates avoids allocating a volume or a field per octave.
const smooth=t=>t*t*(3-2*t)
const strideY=2339,strideZ=1060331
function hash(code){
 let h=Math.imul(code^(code>>>16),0x7feb352d)
 h=Math.imul(h^(h>>>15),0x846ca68b)
 return (h^(h>>>16))>>>0
}
function plane(code,u,v){
 const a=mix(hash(code),hash(code+1),u)
 const b=mix(hash(code+strideY),hash(code+strideY+1),u)
 return mix(a,b,v)
}
function noise(x,y,z,frequency){
 x*=frequency;y*=frequency;z*=frequency
 const i=floor(x),j=floor(y),k=floor(z)
 const cell=i+strideY*j+strideZ*k,u=smooth(x-i),v=smooth(y-j)
 return mix(plane(cell,u,v),plane(cell+strideZ,u,v),smooth(z-k))/2147483648-1
}

// Compact Voronoi profile. Only cells whose bounds touch the support
// radius can contribute. Seed one independent centre per lattice cell.
function cells(x,y,z,frequency,radius){
 x*=frequency;y*=frequency;z*=frequency
 let d=radius*radius
 for(let k=floor(z-radius);k<=z+radius;k++)
  for(let j=floor(y-radius);j<=y+radius;j++)
   for(let i=floor(x-radius);i<=x+radius;i++){
    const h=hash(i+j*strideY+k*strideZ+6129)
    const dx=x-i-(h&1023)/1024,dy=y-j-((h>>>10)&1023)/1024,dz=z-k-(h>>>20)/4096
    d=min(d,dx*dx+dy*dy+dz*dz)
   }
 return smooth(min(1,(radius-sqrt(d))/(radius-.045)))
}

export {hash,noise,cells}
