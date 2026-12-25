import {BufferAttribute,BufferGeometry,Color,MeshStandardMaterial,Quaternion,SkinnedMesh,Vector3} from 'three'
import {articulatedHands} from './slateHands.js'
import {digits,phalanges} from './slateDigits.js'
import {bindHand} from './fingerMotion.js'

// Only the opt-in "Build new hands" operation cuts geometry. Work on
// normalized copies, keeping the artist's materials, normals and UV seams.
export function replacementHands(bones,height,{handSize=100,handColor='#ba8368'}){
 if(!Number.isFinite(handSize)||handSize<65||handSize>140||!/^#[0-9a-f]{6}$/i.test(handColor))
  throw Error('Check hand size and colour.')
 const scale=height/1.82*handSize/100
 const list=Object.values(bones),frames=[]
 for(const [side,sign] of [['Right',-1],['Left',1]]){
  const wrist=bones[side+'Hand'],origin=wrist.getWorldPosition(new Vector3())
  const axis=origin.clone().sub(bones[side+'LowerArm'].getWorldPosition(new Vector3())).normalize()
  const rotation=new Quaternion().setFromUnitVectors(new Vector3(0,-1,0),axis)
  function point([x,y,z]){
   // Taper the hidden end of the wrist inside the original sleeve.
   const width=Math.min(1,Math.max(.16,1+y/44))
   return new Vector3(sign*x*width,-y,z*width).applyQuaternion(rotation).multiplyScalar(.001*scale).add(origin)
  }
  bindHand(wrist,side,digits.map(d=>phalanges[d].map(point)),list)
  frames.push({origin,axis,point,sign})
 }
 for(const b of list)bones[b.name]=b
 return {
  trim:g=>trim(g,frames,height),
  add(root,skeleton){
   const skin=new Color(handColor),light=skin.r>.38
   const ref=new Color(light?'#c69788':'#855a48')
   const make=(sign,p)=>frames[+(sign>0)].point(p).multiplyScalar(1000).toArray()
   const parts=articulatedHands({point:make,joints:list.map(b=>b.name)},light)
   const color=new Color()
   for(const [i,{attrs:a,indices}] of parts.entries()){
    const g=new BufferGeometry()
    for(let v=0;v<a.COLOR_0.length;v+=3){
     color.fromArray(a.COLOR_0,v)
     color.r*=skin.r/ref.r;color.g*=skin.g/ref.g;color.b*=skin.b/ref.b
     color.setRGB(Math.min(1,color.r),Math.min(1,color.g),Math.min(1,color.b)).toArray(a.COLOR_0,v)
    }
    g.setIndex(new BufferAttribute(indices,1))
    g.setAttribute('position',new BufferAttribute(a.POSITION,3))
    g.setAttribute('normal',new BufferAttribute(a.NORMAL,3))
    g.setAttribute('color',new BufferAttribute(a.COLOR_0,3))
    g.setAttribute('skinIndex',new BufferAttribute(new Uint16Array(a.JOINTS_0),4))
    g.setAttribute('skinWeight',new BufferAttribute(Float32Array.from(a.WEIGHTS_0,v=>v/65535),4))
    const material=new MeshStandardMaterial({vertexColors:true,roughness:i?.35:.58})
    const part=new SkinnedMesh(g,material)
    part.name=material.name=i?'Fitted nails':'Fitted hands'
    part.bind(skeleton)
    root.add(part)
   }
  }
 }
}

// Clip the triangles that cross the wrist. The cut is confined to the
// end of each forearm so an angled cutting plane never reaches the legs.
// Fold the open edge inward to meet the skin, even on coarse shirt cuffs.
function trim(g,frames,height){
 const pos=g.attributes.position,point=new Vector3()
 const n=pos.count,cut=new Int8Array(n)
 let count=0
 for(let i=0;i<n;i++){
  for(const [k,{origin,axis,sign}] of frames.entries()){
   point.fromBufferAttribute(pos,i)
   if(sign*point.x<.084*height)continue
   point.sub(origin)
   const d=point.dot(axis)
   if(d>0&&d<.21*height&&point.addScaledVector(axis,-d).lengthSq()<(.082*height)**2){
    cut[i]=k+1;count++;break
   }
  }
 }
 if(!count)return true
 if(count===n)return false
 const extra=[],edges=new Map(),indices=[]
 const at=i=>g.index?g.index.getX(i):i
 function rim(a,b){
  const id=a*n+b
  if(edges.has(id))return edges.get(id)
  const {axis,origin}=frames[cut[b]-1]
  const lo=point.fromBufferAttribute(pos,a).sub(origin).dot(axis)
  const hi=point.fromBufferAttribute(pos,b).sub(origin).dot(axis)
  const t=lo>=0?0:-lo/(hi-lo)
  const index=n+extra.push({a,b,t})-1
  edges.set(id,index)
  return index
 }
 const groups=g.groups.length?g.groups:[{start:0,count:g.index?.count??n,materialIndex:0}]
 const next=[]
 for(const {start,count,materialIndex} of groups){
  const offset=indices.length
  for(let i=start;i<start+count;i+=3){
   const a=at(i),b=at(i+1),c=at(i+2)
   if(!cut[a]&&!cut[b]&&!cut[c]){indices.push(a,b,c);continue}
   if(cut[a]&&cut[b]&&cut[c])continue
   const face=[],v=[a,b,c]
   let enter,leave,frame
   for(let j=0;j<3;j++){
    const p=v[j],q=v[(j+1)%3]
    if(!cut[p]){
     face.push(p)
     if(cut[q]){
      frame=frames[cut[q]-1]
      face.push(leave=rim(p,q))
     }
    }else if(!cut[q])face.push(enter=rim(q,p))
   }
   for(let j=2;j<face.length;j++)indices.push(face[0],face[j-1],face[j])
   const center=frame.origin.clone().addScaledVector(frame.axis,.003*height)
   const cap=n+extra.push({...extra[enter-n],center})-1
   indices.push(enter,leave,cap)
  }
  if(indices.length>offset)next.push({start:offset,count:indices.length-offset,materialIndex})
 }
 if(!indices.length)return false
 // Compact away every unused vertex, including any detached original hand.
 const source=[],ids=new Map()
 for(let i=0;i<indices.length;i++){
  const id=indices[i]
  if(!ids.has(id))ids.set(id,source.push(id)-1)
  indices[i]=ids.get(id)
 }
 for(const [key,attr] of Object.entries(g.attributes)){
  const size=attr.itemSize
  const out=new BufferAttribute(new Float32Array(source.length*size),size)
  for(let i=0;i<source.length;i++){
   const id=source[i]
   if(id<n){
    for(let k=0;k<size;k++)out.setComponent(i,k,attr.getComponent(id,k))
   }else{
    const {a,b,t,center}=extra[id-n]
    for(let k=0;k<size;k++)out.setComponent(i,k,(1-t)*attr.getComponent(a,k)+t*attr.getComponent(b,k))
    if(center&&key==='position')out.setXYZ(i,center.x,center.y,center.z)
    if(key==='normal'||key==='tangent'){
     point.fromBufferAttribute(out,i).normalize()
     out.setXYZ(i,point.x,point.y,point.z)
     if(key==='tangent')out.setW(i,out.getW(i)<0?-1:1)
    }
   }
  }
  g.setAttribute(key,out)
 }
 g.groups=next
 g.setIndex(indices)
 g.boundingBox=g.boundingSphere=null
 return true
}
