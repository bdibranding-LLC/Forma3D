import {BufferAttribute,Matrix4,Skeleton,Vector3} from 'three'
import {bindHand,handRig,smoothWebbing,clearUnusedJoints} from './fingerMotion.js'
import {humanoid} from './humanoidBones.js'

const pos=bone=>bone.getWorldPosition(new Vector3())
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n))
function quantile(values,q){
 values.sort((a,b)=>a-b)
 return values[Math.floor(q*(values.length-1))]
}
function centre(samples){
 return samples.reduce((c,p)=>c.add(p),new Vector3()).divideScalar(samples.length)
}

// A dense mitten can pass all the size tests. Check that the distal
// surfaces really separate into fingers. Weld coincident positions just
// for this test so an OBJ triangle soup or a UV seam counts as one shell.
function separateTips(vertices,wrist,down,length){
 const point=new Vector3(),locations=new Map(),byGeometry=new Map(),parent=[]
 function find(i){
  while(i!==parent[i]){parent[i]=parent[parent[i]];i=parent[i]}
  return i
 }
 for(const {geometry,i,point:p} of vertices){
  const t=point.subVectors(p,wrist).dot(down)/length
  if(t<.672||t>1.06)continue
  const v=point.multiplyScalar(5000/length)
  const key=Math.round(v.x)+','+Math.round(v.y)+','+Math.round(v.z)
  if(!locations.has(key)){
   locations.set(key,{id:parent.length,t})
   parent.push(parent.length)
  }
  if(!byGeometry.has(geometry))byGeometry.set(geometry,new Map())
  byGeometry.get(geometry).set(i,locations.get(key).id)
 }
 for(const [{index,attributes},ids] of byGeometry){
  const count=index?.count??attributes.position.count
  for(let i=0;i<count;i+=3){
   let a
   for(let j=i;j<i+3;j++){
    const id=ids.get(index?index.getX(j):j)
    if(id===undefined)continue
    if(a===undefined)a=find(id)
    else parent[find(id)]=a
   }
  }
 }
 const spans=new Map()
 for(const {id,t} of locations.values()){
  const root=find(id)
  if(!spans.has(root))spans.set(root,{lo:t,hi:t,count:0})
  const span=spans.get(root)
  span.count++
  span.lo=Math.min(span.lo,t);span.hi=Math.max(span.hi,t)
 }
 // A short little finger can end very close to the cutting plane.
 return [...spans.values()].filter(s=>s.count>=5&&s.hi-s.lo>.068).length>=3
}

// Fit in hand space. An imported T-pose can be palm-down, palm-forward
// or somewhere between. Measure the fan across the knuckles rather than
// projecting the same axis onto every imported character.
function fingerLines(vertices,wrist,elbow,front,side){
 const axis=wrist.clone().sub(elbow),forearm=axis.length()
 if(forearm<1e-6)return
 axis.normalize()
 const points=vertices.map(v=>v.point.clone().sub(wrist)).filter(p=>
  p.dot(axis)>.042*forearm&&p.length()<1.15*forearm)
 if(points.length<36)return
 const extent=quantile(points.map(p=>p.dot(axis)),.995)
 if(extent<.24*forearm)return
 const tips=points.filter(p=>p.dot(axis)>.65*extent)
 if(tips.length<12)return
 const down=centre(tips).normalize()
 const length=quantile(points.map(p=>p.dot(down)),.995)
 if(!separateTips(vertices,wrist,down,length))return
 const bank=points.filter(p=>{
  const t=p.dot(down)/length
  return t>.63&&t<.89
 })
 if(bank.length<12)return
 const seed=front.clone().addScaledVector(down,-front.dot(down))
 if(seed.lengthSq()<.001)seed.set(0,1,0).cross(down)
 seed.normalize()
 const other=down.clone().cross(seed),mid=centre(bank)
 let xx=0,xy=0,yy=0
 for(const p of bank){
  const d=p.clone().sub(mid),x=d.dot(seed),y=d.dot(other)
  xx+=x*x;xy+=x*y;yy+=y*y
 }
 const angle=.5*Math.atan2(2*xy,xx-yy)
 const across=seed.multiplyScalar(Math.cos(angle)).addScaledVector(other,Math.sin(angle))
 const width=bank.map(p=>p.dot(across))
 let lo=quantile(width,.012),hi=quantile(width,.988)
 if(hi-lo<.125*length)return
 // The thumb protrudes farther on one side of the proximal palm.
 const base=points.filter(p=>p.dot(down)<length*.625).map(p=>p.dot(across))
 if(base.length&&lo-quantile(base,.01)>quantile(base,.99)-hi+.048*length){
  across.negate()
  ;[lo,hi]=[-hi,-lo]
 }
 const normal=down.clone().cross(across).multiplyScalar(side==='Left'?1:-1)
 const rays=Array.from({length:4},(_,i)=>hi+(lo-hi)*(i+.5)/4)
 const step=(hi-lo)/4
 // Separate adjacent fingertips, including hands with unequal spreads.
 for(let pass=0;pass<6;pass++){
  const sums=[0,0,0,0],counts=[0,0,0,0]
  for(const p of bank){
   const u=p.dot(across)
   let i=0
   while(i<3&&u<(rays[i]+rays[i+1])*.5)i++
   if(Math.abs(u-rays[i])>step*.76)continue
   sums[i]+=u;counts[i]++
  }
  for(let i=0;i<4;i++)if(counts[i])rays[i]=sums[i]/counts[i]
 }
 const line=(along,u,depth)=>wrist.clone().addScaledVector(down,along)
  .addScaledVector(across,u).addScaledVector(normal,depth)
 const palm=centre(bank).dot(normal)
 const fingers=rays.map((u,i)=>{
  const row=points.filter(p=>Math.abs(p.dot(across)-u)<step*.54&&p.dot(down)>.48*length)
  const end=clamp(row.length?quantile(row.map(p=>p.dot(down)),.994):length,.74*length,1.04*length)
  const start=Math.min(length*[.512,.516,.485,.45][i],.59*end)
  return [0,.44,.74,1].map(t=>{
   const d=start+(end-start)*t
   const hits=row.filter(p=>Math.abs(p.dot(down)-d)<length*.062)
   const near=hits.length?centre(hits):null
   return line(d,near?.dot(across)??u,near?.dot(normal)??palm)
  })
 })
 const edge=points.filter(p=>p.dot(across)>hi-.08*step&&p.dot(down)<length*.645)
 const thumb=edge.length?centre(edge):null
 const reach=clamp(thumb?.dot(across)??hi+step,hi+.22*step,hi+1.8*step)
 const opposition=clamp(thumb?.dot(normal)??palm+step,palm+.38*step,palm+2.1*step)
 const thumbLine=[[.14,.39,.35],[.32,.78,.75],[.46,.98,.95],[.596,1.09,1.14]]
  .map(([d,u,n])=>line(length*d,reach*u,palm+(opposition-palm)*n))
 return {points:[thumbLine,...fingers],radius:Math.max(step*1.38,length*.192)}
}

// Only examine vertices actually attached to this wrist. A nearby shirt,
// thigh or prop is not a finger. Convert storage units through the bind
// matrices so centimetre and metre rigs use identical measurements.
function candidates(meshes,wrist){
 const vertices=[]
 for(const mesh of meshes){
  const {skeleton,geometry}=mesh,index=skeleton.bones.indexOf(wrist)
  if(index<0)continue
  const {position,skinIndex,skinWeight}=geometry.attributes
  const matrix=new Matrix4().multiplyMatrices(wrist.matrixWorld,skeleton.boneInverses[index]).multiply(mesh.bindMatrix)
  for(let i=0;i<position.count;i++){
   for(let j=0;j<4;j++)if(skinIndex.getComponent(i,j)===index&&skinWeight.getComponent(i,j)>.36){
    vertices.push({i,geometry,point:new Vector3().fromBufferAttribute(position,i).applyMatrix4(matrix)})
    break
   }
  }
 }
 return vertices
}

export function fitImportedHands(root){
 root.updateMatrixWorld(true)
 const names=humanoid(root),meshes=[]
 root.traverse(mesh=>{if(mesh.isSkinnedMesh)meshes.push(mesh)})
 const front=pos(names.LeftUpperArm).sub(pos(names.RightUpperArm))
  .cross(pos(names.LeftUpperArm).sub(pos(names.Hips))).normalize()
 const rig=meshes[0]?.skeleton
 const skeleton=rig&&meshes.every(m=>m.skeleton.bones.length===rig.bones.length&&
  m.skeleton.bones.every((b,i)=>b===rig.bones[i]))?rig:null
 if(!skeleton)return
 const bones=[...skeleton.bones],fitted=[]
 for(const side of ['Left','Right']){
  const wrist=names[side+'Hand']
  if(handRig(root,side)||wrist.children.some(b=>b.isBone&&/thumb|index|middle|ring|pinky|little/i.test(b.name)))continue
  const vertices=candidates(meshes,wrist)
  const lines=fingerLines(vertices,pos(wrist),pos(names[side+'LowerArm']),front,side)
  if(!lines)continue
  const hand=bindHand(wrist,side,lines.points,bones,lines.radius)
  fitted.push({hand,vertices})
 }
 if(!fitted.length)return
 const geometries=new Set(meshes.map(m=>m.geometry))
 for(const g of geometries){
  const {skinIndex,skinWeight}=g.attributes
  if(bones.length>255&&skinIndex.array.BYTES_PER_ELEMENT===1||skinIndex.isInterleavedBufferAttribute){
   const ids=new Uint16Array(skinIndex.count*4)
   for(let i=0;i<ids.length;i++)ids[i]=skinIndex.getComponent(i>>2,i%4)
   g.setAttribute('skinIndex',new BufferAttribute(ids,4))
  }
  if(skinWeight.normalized||skinWeight.isInterleavedBufferAttribute){
   const w=new Float32Array(skinWeight.count*4)
   for(let i=0;i<w.length;i++)w[i]=skinWeight.getComponent(i>>2,i%4)
   g.setAttribute('skinWeight',new BufferAttribute(w,4))
  }
 }
 for(const {hand,vertices} of fitted){
  for(const {i,geometry,point} of vertices){
   hand.weight(i,point,geometry.attributes.skinIndex,geometry.attributes.skinWeight)
  }
  for(const g of new Set(vertices.map(v=>v.geometry)))if(g.index)smoothWebbing(g,hand)
 }
 root.updateMatrixWorld(true)
 const inverses=[...skeleton.boneInverses]
 for(const b of bones.slice(inverses.length)){
  const w=b.parent
  const inverse=inverses[bones.indexOf(w)].clone().premultiply(b.matrix.clone().invert())
  inverses.push(inverse)
 }
 for(const geometry of geometries)clearUnusedJoints(geometry)
 const result=new Skeleton(bones,inverses)
 for(const m of meshes)m.skeleton=result
 return result
}
