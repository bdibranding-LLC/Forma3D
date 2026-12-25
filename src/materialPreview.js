import {createSampler} from './pbrLibrary.js'

export const swatchWidth=288,swatchHeight=216

// A comparison owns its two source tiles. Changing the scale or light sends
// just those settings, even for a pair of full-resolution PBR scans.
export function swatchSampler(){
 let current,candidate
 return ({original,proposed,metres,reverse})=>{
  if(original)current=original
  if(proposed)candidate=proposed
  return [current,candidate].map(tile=>litSample(tile,swatchWidth,swatchHeight,metres,reverse))
 }
}

// All decoded image maps start unflipped. Make an independent candidate so
// toggling the convention or cancelling never mutates the library or input.
export function normalConvention(tile,directX){
 if(!tile?.normal||!directX)return tile
 const normal=new Uint8Array(tile.normal)
 for(let i=1;i<normal.length;i+=3)normal[i]=255-normal[i]
 return {...tile,normal}
}

const srgb=c=>255*(c<=.0031308?12.92*c:1.055*Math.min(1,c)**(1/2.4)-.055)

// A flat sample under a small, off-axis light. Distances on both patches
// are in metres. Use the bake sampler's filtering, wrapping and +Y normals.
export function litSample(tile,width,height,metres,reverse=false){
 const {sample,metallic}=createSampler(tile.kind,[tile],{rawAlbedo:true})
 const pixel=new Float64Array(8),rgba=new Uint8ClampedArray(width*height*4)
 const step=metres/width
 for(let y=0,i=0;y<height;++y)for(let x=0;x<width;++x){
  const u=(x+.5)/width,v=(y+.5)/height
  sample(pixel,(x+.5)*step,(y+.5)*step,0,0,0)
  const nx=pixel[3],ny=pixel[4],nz=pixel[5],rough=pixel[6],ao=pixel[7]
  const lx=-.28-u,ly=reverse?v-1.1:v+.1,lz=.72
  const length=Math.sqrt(lx*lx+ly*ly+lz*lz)
  const diffuse=Math.max(0,(nx*lx+ny*ly+nz*lz)/length)
  const half=Math.max(0,(nx*lx+ny*ly+nz*(lz+length))/Math.sqrt(2*length*(length+lz)))
  const power=4+180*(1-rough)**3
  const highlight=(power+2)*.09*half**power*diffuse
  for(let c=0;c<3;c++){
   const base=pixel[c]
   const sheen=metallic?base:.065
   rgba[i++]=srgb(base*(.23*ao+diffuse*(metallic ? .5 : 1.05))+sheen*highlight)
  }
  rgba[i++]=255
 }
 return rgba
}
