import {BufferAttribute,BufferGeometry,DoubleSide,Mesh,MeshStandardMaterial,Vector3} from 'three'
import {headOffsetAt} from './proportion.js'

const clamp=(x,lo,hi)=>Math.min(hi,Math.max(lo,x))

// Dense grooms have two coincident vertices per knot. The studio shader
// opens them into camera-facing ribbons, which don't exist in glTF. Keep
// whole guides, widen them for coverage, and bake fixed double-sided strips.
export function studioFibers(group,settings){
 const face=group.name==='BeardFibers'
 const stride=Math.max(1,Math.ceil(group.userData.points/(face?56000:115000)))
 const guide=(arc,i)=>arc.getX(i)+((arc.getY(i)>>10)<<16)
 const u=group.children[0].material.uniforms
 const active=id=>id<u.visibleGuides.value&&id%stride===0
 let count=0,segments=0
 for(const {geometry:g} of group.children){
  const arc=g.attributes.strandArc
  for(let i=0;i<arc.count;i+=2){
   const id=guide(arc,i)
   if(!active(id))continue
   count+=2
   if(i&&id===guide(arc,i-2))segments++
  }
 }
 if(!segments)return null
 const positions=new Float32Array(count*3),normals=new Float32Array(count*3)
 const colors=new Uint8Array(count*4),indices=new Uint32Array(6*segments)
 const p=new Vector3(),normal=new Vector3(),side=new Vector3(),prev=new Vector3()
 const tangent=new Vector3(),q=new Vector3(),edge=new Vector3(),delta=[]
 const unpack=(v,attr,i)=>v.fromBufferAttribute(attr,i).multiply(u.extent.value).add(u.lowCorner.value)
 const offsets=u.shapeHairline.value?u.rootOffsets.value.image.data:null
 let k=0,j=0
 for(const {geometry:g} of group.children){
  const {position,restPosition,flow,strandArc:arc,pigment,earBend}=g.attributes
  for(let i=0;i<arc.count;i+=2){
   const id=guide(arc,i)
   if(!active(id))continue
   const continuation=i>0&&id===guide(arc,i-2)
   unpack(p,position,i)
   if(offsets){
    const t=(arc.getY(i)&1023)/1023
    p.addScaledVector(q.fromArray(offsets,4*id),1-t*t*(3-2*t))
   }
   if(u.neckLift.value||u.headShape.value.lengthSq()){
    if(face)unpack(q,restPosition,i)
    else q.copy(p)
    q.applyMatrix4(u.groomToHead.value).multiplyScalar(1000)
    headOffsetAt(q.x,q.y,q.z,settings,delta)
    p.addScaledVector(q.fromArray(delta).applyMatrix3(u.headToGroom.value),.001)
   }
   if(earBend)p.addScaledVector(u.earAxis.value,.000002*earBend.getX(i))
   normal.set(p.x+.005,p.y-(face?1.57:clamp(p.y,1.50,1.646)),p.z+.008).normalize()
   tangent.fromBufferAttribute(flow,i).normalize()
   side.crossVectors(tangent,normal)
   if(side.lengthSq()<1e-8)side.crossVectors(tangent,Math.abs(tangent.y)>.9?q.set(1,0,0):q.set(0,1,0))
   side.normalize()
   if(continuation&&side.dot(prev)<0)side.negate()
   prev.copy(side)
   let width=pigment.getW(i)*255*.000001*(face?2.8:4)*Math.sqrt(stride)
   if(face&&id>=u.lipStart.value)width*=u.lipWidthScale.value
   const r=pigment.getX(i),g=pigment.getY(i),b=pigment.getZ(i)
   const luma=.2126*r+.7152*g+.0722*b
   const gain=255*(.45+.7*flow.getW(i))
   if(u.hasHairDye.value){
    const dye=u.hairDye.value,base=face ? .13 : u.fiberBase.value
    q.set(dye.r,dye.g,dye.b).multiplyScalar(clamp(Math.pow(luma/base,face ? .4 : .5),.4,1.7))
   }else q.set(r,g,b)
   q.multiplyScalar(gain).clampScalar(0,255)
   if(continuation){
    indices[j++]=k-2;indices[j++]=k-1;indices[j++]=k
    indices[j++]=k-1;indices[j++]=k+1;indices[j++]=k
   }
   for(const sign of [-1,1]){
    edge.copy(p).addScaledVector(side,width*sign).toArray(positions,k*3)
    normal.toArray(normals,k*3)
    q.toArray(colors,k*4)
    colors[4*k+3]=255
    k++
   }
  }
 }
 const geometry=new BufferGeometry()
 geometry.setAttribute('position',new BufferAttribute(positions,3))
 geometry.setAttribute('normal',new BufferAttribute(normals,3))
 geometry.setAttribute('color',new BufferAttribute(colors,4,true))
 geometry.setIndex(new BufferAttribute(indices,1))
 const mesh=new Mesh(geometry,new MeshStandardMaterial({vertexColors:true,side:DoubleSide,roughness:.8}))
 mesh.name=face?'BeardFibers':'Hair'
 return mesh
}
