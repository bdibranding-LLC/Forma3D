import {AttachedBindMode,MathUtils,Matrix4,Vector3} from 'three'
import {readRig} from './choreographyRig.js'

// Radius relative to the live bone length. These conservative capsules
// protect the inner volume while leaving room for a garment to fold.
function bodyCapsules(root){
 const rig=readRig(root),parts=[]
 function add(start,end,radius){
  const a=rig.find(start),b=rig.find(end)
  if(!a?.isBone||!b?.isBone||!a.getObjectById(b.id))return
  parts.push({a,b,radius,p:new Vector3(),axis:new Vector3(),lo:new Vector3(),hi:new Vector3()})
 }
 add('Hips','Chest',.29)
 for(const side of ['Left','Right']){
  add(side+'UpperArm',side+'LowerArm',.15)
  add(side+'LowerArm',side+'Hand',.13)
  add(side+'UpperLeg',side+'LowerLeg',.178)
  add(side+'LowerLeg',side+'Foot',.127)
 }
 return parts
}

function skinTransforms(mesh){
 const {skinIndex,skinWeight}=mesh.geometry.attributes
 if(!mesh.skeleton||!skinIndex||!skinWeight)return {update(){},at:()=>mesh.matrixWorld}
 const {bones,boneInverses}=mesh.skeleton
 const matrices=bones.map(()=>new Matrix4()),blend=new Matrix4(),parent=new Matrix4()
 // The same weighted transform used for linear blend skinning maps a
 // correction back from the posed body to the bind-space cloth buffer.
 return {
  update(){
   if(mesh.bindMode!==AttachedBindMode)parent.multiplyMatrices(mesh.matrixWorld,mesh.bindMatrixInverse)
   for(let i=0;i<bones.length;i++){
    const world=matrices[i].multiplyMatrices(bones[i].matrixWorld,boneInverses[i]).multiply(mesh.bindMatrix)
    if(mesh.bindMode!==AttachedBindMode)world.premultiply(parent)
   }
  },
  at(i){
   const dst=blend.elements
   dst.fill(0)
   for(let k=0;k<4;k++){
    const w=skinWeight.getComponent(i,k)
    if(!w)continue
    const m=matrices[skinIndex.getComponent(i,k)]
    if(!m)continue
    if(w===1)return m
    for(let j=0;j<16;j++)dst[j]+=w*m.elements[j]
   }
   return dst[15]>0?blend:mesh.matrixWorld
  }
 }
}

export function clothContact(root,mesh){
 const parts=bodyCapsules(root)
 if(!parts.length)return
 const skin=skinTransforms(mesh)
 const tip=new Vector3(),candidate=new Vector3(),displacement=new Vector3(),normal=new Vector3()
 const inverse=new Matrix4()
 return (dst,n,vertices,weights)=>{
  skin.update()
  for(const c of parts){
   c.p.setFromMatrixPosition(c.a.matrixWorld)
   tip.setFromMatrixPosition(c.b.matrixWorld)
   c.axis.subVectors(tip,c.p)
   c.length=c.axis.length()
   c.axis.normalize()
   c.r=c.radius*c.length
   c.lo.copy(c.p).min(tip).addScalar(-c.r)
   c.hi.copy(c.p).max(tip).addScalar(c.r)
  }
  for(let j=0;j<n;j++){
   const mobility=weights[2*j+1]
   if(mobility<=0)continue
   const i=vertices?vertices[j]:j,transform=skin.at(i)
   candidate.fromBufferAttribute(dst,i).applyMatrix4(transform)
   displacement.set(0,0,0)
   for(const {p,lo,hi,r,axis,length} of parts){
    if(candidate.x<lo.x||candidate.x>hi.x||candidate.y<lo.y||candidate.y>hi.y||
       candidate.z<lo.z||candidate.z>hi.z)continue
    normal.subVectors(candidate,p)
    normal.addScaledVector(axis,-MathUtils.clamp(normal.dot(axis),0,length))
    const d=normal.lengthSq()
    if(d<1e-14||d>=r*r)continue
    // Cap corrections where proxies overlap or clothing is deeply embedded.
    const depth=r-Math.sqrt(d)
    normal.setLength(Math.min(depth,.28*r)*MathUtils.smoothstep(mobility,0,.28))
    candidate.add(normal)
    displacement.add(normal)
   }
   if(displacement.lengthSq()===0||Math.abs(transform.determinant())<1e-12)continue
   candidate.applyMatrix4(inverse.copy(transform).invert())
   dst.setXYZ(i,candidate.x,candidate.y,candidate.z)
  }
 }
}
