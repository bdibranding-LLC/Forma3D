import {BufferAttribute} from 'three'
import {columns,rows} from './skinMaps.js'

// Subdivide only the nasal region. Keep the original rows and columns
// available to the eyelid fitter and the rest of the face atlas. Adjacent
// coarse quads fan onto the same edge vertices as the fine ones.
const patchByGeometry=new WeakMap()
const x0=-30,x1=30,y0=70,y1=104,factor=4
const width=(x1-x0)*factor+1,height=(y1-y0)*factor+1
const base=(x,y)=>y*columns+(x+columns)%columns

export function shapeNose(mesh,surface,scale,sculpt){
 const g=mesh.geometry,original=g.attributes.position
 const count=original.count+width*height-(x1-x0+1)*(y1-y0+1)
 const xyz=new Float32Array(count*3),coords=new Float32Array((count-original.count)*2)
 const shade=new Float32Array(count).fill(1),light=new Float32Array(count).fill(1)
 const slots=new Uint32Array(width*height)
 const id=(x,y)=>slots[(y-y0)*factor*width+(x-x0)*factor]
 xyz.set(original.array)
 let next=original.count
 for(let j=0;j<height;j++)for(let i=0;i<width;i++){
  const x=x0+i/factor,y=y0+j/factor
  const coarse=i%factor===0&&j%factor===0
  const index=coarse?base(x,y):next++
  slots[j*width+i]=index
  if(!coarse){
   const p=surface((x+columns)%columns/columns,y/rows)
   for(let k=0;k<3;k++)xyz[index*3+k]=scale*p[k]
   coords.set([.5+x/columns,1-y/rows],2*(index-original.count))
  }
 }
 for(let k=0;k<count;k++){
  const q=3*k
  if(xyz[q+2]<.06)continue
  const sample=sculpt(xyz[q]/scale,xyz[q+1]/scale)
  if(!sample)continue
  xyz[q+1]+=sample.rise*scale
  shade[k]=sample.shade
  light[k]=sample.visibility
 }
 const triangles=[]
 for(let j=0;j<rows;j++)for(let i=-columns/2;i<columns/2;i++){
  const insideX=i>=x0&&i<x1,insideY=j>=y0&&j<y1
  if(insideX&&insideY)continue
  const a=base(i,j),b=base(i+1,j),c=b+columns,d=a+columns
  if(insideY&&(i===x0-1||i===x1)){
   const left=i===x0-1,x=left?x0:x1
   if(left)triangles.push(a,c,d)
   else triangles.push(a,b,c)
   for(let k=0;k<factor;k++){
    const v=id(x,j+k/factor),w=id(x,j+(k+1)/factor)
    if(left)triangles.push(a,v,w)
    else triangles.push(c,w,v)
   }
  }else if(insideX&&(j===y0-1||j===y1)){
   const below=j===y0-1,y=below?y0:y1
   if(below)triangles.push(a,b,c)
   else triangles.push(a,c,d)
   for(let k=0;k<factor;k++){
    const v=id(i+k/factor,y),w=id(i+(k+1)/factor,y)
    if(below)triangles.push(a,w,v)
    else triangles.push(c,v,w)
   }
  }else triangles.push(a,b,c,a,c,d)
 }
 for(let i=0;i<width-1;i++)for(let j=0;j<height-1;j++){
  const k=j*width+i
  const a=slots[k],b=slots[k+1],c=slots[k+width+1],d=slots[k+width]
  if(i<width/2)triangles.push(a,b,c,a,c,d)
  else triangles.push(a,b,d,b,c,d)
 }
 for(const k of g.index.array.subarray(rows*columns*6))triangles.push(k)
 g.setIndex(triangles)
 g.setAttribute('position',new BufferAttribute(xyz,3))
 g.deleteAttribute('normal')
 g.computeVertexNormals()
 patchByGeometry.set(g,{slots,coords,shade,light})
}

export const noseShade=g=>patchByGeometry.get(g)?.shade
export const noseUV=g=>patchByGeometry.get(g)?.coords
export function noseSamples(g,scale){
 const patch=patchByGeometry.get(g)
 if(!patch)return
 const {position,color}=g.attributes
 const points=new Float32Array(patch.slots.length*6)
 for(const [k,id] of patch.slots.entries())for(let j=0;j<3;j++){
  points[k*6+j]=position.getComponent(id,j)*scale
  points[k*6+j+3]=color.getComponent(id,j)
 }
 const visibility=Float32Array.from(patch.slots,i=>patch.light[i])
 return {x0,x1,y0,y1,width,height,factor,points,visibility}
}
