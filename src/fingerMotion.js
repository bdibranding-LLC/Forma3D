import {Bone,Quaternion,QuaternionKeyframeTrack,Skeleton,Vector3} from 'three'

const sides=['Left','Right']
const digits=['Thumb','Index','Middle','Ring','Pinky']
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x))
const point=bone=>bone.getWorldPosition(new Vector3())
const rotation=bone=>bone.getWorldQuaternion(new Quaternion()).normalize()
const xAxis=new Vector3(1,0,0)

// BodyRig v48 thumb and finger joints, relative to the wrist in millimetres.
// Each row ends at the fingertip. Display poses rotate the whole hand.
const studioHand=[
 [[40,-3,26],[53,-24,48],[80,-43,70],[104,-59,78]],
 [[111,-4,28],[138,-11,32],[160,-23,35],[183,-39,38]],
 [[111,0,0],[145,-12,-4],[171,-25,-6],[195,-41,-8]],
 [[104,0,-21],[133,-10,-30],[157,-21,-36],[180,-37,-43]],
 [[94,-7,-41],[113,-15,-50],[126,-24,-55],[143,-35,-62]]
]

function studioPoints(wrist,sign){
 const x=Math.abs(wrist.x)
 // Shoulders are fixed. Wrist X distinguishes relaxed, A and T poses.
 const [direction,roll]=x<.32?[new Vector3(.05234,-.99863,.04),.054]:
  x<.63?[new Vector3(1,-1,0),.007]:[xAxis.clone(),0]
 const tilt=new Quaternion().setFromUnitVectors(xAxis,direction.normalize())
 tilt.multiply(new Quaternion().setFromAxisAngle(xAxis,roll))
 return studioHand.map(row=>row.map(coords=>{
  const p=new Vector3(...coords).applyQuaternion(tilt)
  p.x*=sign
  return p.multiplyScalar(.001).add(wrist)
 }))
}

// Match the palm rotation, finger fan and resting curl used by bodyModel.
// The native walk moves these same vertices rigidly from the original wrist
// into the native DEF-hand frame (worker/brandon_walk.py).
function localPoints(wrist,sign,brandon,settings){
 const axis=new Vector3(sign*Math.sin(.55),-Math.cos(.55),0)
 const tilt=brandon?new Quaternion().setFromUnitVectors(axis,new Vector3(sign*46.98,-52.93,85.04).normalize()):new Quaternion()
 const scale=brandon?Math.abs(wrist.x)/491.51:wrist.y/(1424-578*Math.cos(.55))
 const width=1+((settings?.build??1)-1)*.23
 function hand(v,length,u){
  const t=clamp((length-563)/75,0,1),turn=.38*t*t*(3-2*t)
  const x=(v*Math.cos(turn)-u*Math.sin(turn))*width
  const z=(u*Math.cos(turn)+v*Math.sin(turn))*width
  return new Vector3(sign*x*Math.cos(.55),x*Math.sin(.55),z)
   .addScaledVector(axis,length-578).applyQuaternion(tilt).multiplyScalar(scale).add(wrist)
 }
 const thumb=[[-11,600,23],[-20,622,42],[-25,642,54],[-30,669,57]].map(p=>hand(...p))
 return [thumb,...[76,84,78,65].map((len,i)=>[0,.44,.74,1].map(t=>
  hand(3-3*t-(10+3*i)*t*t,[655,658,653,643][i]+t*len,28-18.5*i+t*(3-i*2.5))))]
}

export function bindHand(wrist,side,points,bones,radius=.02){
 const chains=points.map((row,i)=>{
  let parent=wrist
  return row.slice(0,3).map((p,j)=>{
   const bone=new Bone()
   bone.name=side+'Hand'+digits[i]+(j+1)
   bone.position.copy(parent.worldToLocal(p.clone()))
   parent.add(bone)
   const index=bones.length
   bones.push(bone)
   const axis=row[j+1].clone().sub(p),len=axis.length()
   axis.normalize()
   const previous=j?row[j].clone().sub(row[j-1]).normalize():axis
   const normal=axis.clone().add(previous).normalize()
   parent=bone
   return {index,p,axis,len,normal,width:len*(j ? .33 : .42)}
  })
 })
 const delta=new Vector3()
 function closest(position){
  let distance=Infinity,best
  for(const chain of chains)for(const {p,axis,len} of chain){
   delta.subVectors(position,p)
   const t=clamp(delta.dot(axis),0,len)
   const d=delta.addScaledVector(axis,-t).lengthSq()
   if(d<distance){distance=d;best=chain}
  }
  return distance<radius*radius?best:null
 }
 const handIndex=bones.indexOf(wrist)
 function weight(i,position,indices,weights,chain=closest(position)){
  if(!chain)return
  let previous=handIndex
  for(const {index,p,normal,width} of chain){
   const t=clamp(.5+.5*delta.subVectors(position,p).dot(normal)/width,0,1)
   if(t<1){
    if(!t&&previous===handIndex)return
    const w=t*t*(3-2*t)
    indices.setXYZW(i,previous,index,0,0)
    weights.setXYZW(i,1-w,w,0,0)
    return
   }
   previous=index
  }
  indices.setXYZW(i,previous,0,0,0)
  weights.setXYZW(i,1,0,0,0)
 }
 return {chains,closest,weight,handIndex,first:chains[0][0].index}
}

// The Studio palm is continuous between the knuckles. Smooth along triangle
// edges (never across the gap between adjacent fingers) so webbing follows
// both fingers instead of stretching a single row of triangles at a seam.
export function smoothWebbing(g,{handIndex,first}){
 const {skinIndex,skinWeight}=g.attributes
 // Store dense rows for this hand only. Large meshes can contain a
 // million vertices, of which only a few thousand touch one wrist.
 const offsets=new Int32Array(skinIndex.count)
 let count=0
 for(let i=0;i<skinIndex.count;i++){
  let sum=0
  for(let k=0;k<4;k++){
   const bone=skinIndex.getComponent(i,k)
   if(bone===handIndex||bone>=first&&bone<first+15)sum+=skinWeight.getComponent(i,k)
  }
  if(sum>.5)offsets[i]=16*++count
 }
 if(!count)return
 const weights=new Float32Array((count+1)*16)
 for(let i=0;i<offsets.length;i++){
  const base=offsets[i]
  if(!base)continue
  weights[base]=1
  for(let k=0;k<4;k++){
   const bone=skinIndex.getComponent(i,k)
   if(bone>=first&&bone<first+15){
    const w=skinWeight.getComponent(i,k)
    weights[base+1+bone-first]+=w
    weights[base]-=w
   }
  }
 }
 // Grow only on non-manifold meshes with more than three edges per vertex.
 let edges=new Uint32Array(Math.min(count*6,g.index.count*2)),n=0
 for(let i=0;i<g.index.count;i++){
  const a=offsets[g.index.getX(i)],b=offsets[g.index.getX(i%3===2?i-2:i+1)]
  if(!a||!b||a>=b)continue
  if(n===edges.length){
   const next=new Uint32Array(2*n)
   next.set(edges);edges=next
  }
  edges[n++]=a;edges[n++]=b
 }
 for(let pass=0;pass<7;pass++)for(let e=0;e<n;e+=2){
  const a=edges[e],b=edges[e+1]
  for(let k=0;k<16;k++){
   const delta=.15*(weights[a+k]-weights[b+k])
   weights[a+k]-=delta
   weights[b+k]+=delta
  }
 }
 for(let i=0;i<offsets.length;i++){
  const base=offsets[i]
  if(!base||weights[base]>.99999)continue
  weights[base]=Math.max(0,weights[base])
  let total=0
  for(let k=0;k<4;k++){
   let best=0
   for(let j=1;j<16;j++)if(weights[base+j]>weights[base+best])best=j
   const w=weights[base+best]
   skinIndex.setComponent(i,k,best?first+best-1:handIndex)
   skinWeight.setComponent(i,k,w)
   total+=w
   weights[base+best]=0
  }
  for(let k=0;k<4;k++)skinWeight.setComponent(i,k,skinWeight.getComponent(i,k)/total)
 }
}

// Local bodies have disconnected palm, fingertip, nail and thumb surfaces.
// Pick the digit per connected component so touching fingers never exchange
// vertices. A GLB can split these across primitives sharing the same buffers.
function bindGeometry(mesh,hands,studio){
 const g=mesh.geometry
 const {position,skinIndex,skinWeight}=g.attributes
 const candidate=i=>{
  for(let k=0;k<4;k++){
   const hand=hands.get(skinIndex.getComponent(i,k))
   if(hand&&skinWeight.getComponent(i,k)>.5)return hand
  }
 }
 const p=new Vector3()
 if(studio||!g.index){
  for(let i=0;i<position.count;i++){
   const hand=candidate(i)
   if(hand)hand.weight(i,p.fromBufferAttribute(position,i),skinIndex,skinWeight)
  }
  if(studio&&g.index&&/^Studio_Arms/.test(mesh.name))
   for(const hand of hands.values())smoothWebbing(g,hand)
  return
 }
 const groups=new Map()
 function join(i,j){
  const a=groups.get(i),b=groups.get(j)
  if(!a||!b||a===b)return
  const [small,large]=a.length<=b.length?[a,b]:[b,a]
  for(const id of small){groups.set(id,large);large.push(id)}
 }
 for(let i=0;i<g.index.count;i+=3){
  const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2)
  for(const v of [a,b,c])if(!groups.has(v)&&candidate(v))groups.set(v,[v])
  join(a,b);join(a,c);join(b,c)
 }
 for(const ids of new Set(groups.values())){
  const center=new Vector3()
  for(const id of ids)center.add(p.fromBufferAttribute(position,id))
  const hand=candidate(ids[0]),chain=hand.closest(center.divideScalar(ids.length))
  if(!chain)continue
  for(const i of ids)hand.weight(i,p.fromBufferAttribute(position,i),skinIndex,skinWeight,chain)
 }
}

// glTF asks for a zero joint index in every unused slot, even if an
// influence vanished only after quantization or smoothing.
export function clearUnusedJoints(geometry){
 const {skinIndex,skinWeight}=geometry.attributes
 for(let i=0;i<skinIndex.count;i++)for(let j=0;j<4;j++){
  if(!skinWeight.getComponent(i,j))skinIndex.setComponent(i,j,0)
 }
}

export function prepareFingers(root,source,settings,attachments){
 const meshes=[]
 root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)})
 const skeleton=meshes[0]?.skeleton
 if(!skeleton||root.getObjectByName('LeftHandIndex1'))return
 const bones=[...skeleton.bones],hands=new Map()
 for(const side of sides){
  const wrist=skeleton.getBoneByName(side+'Hand')
  if(!wrist)continue
  const origin=point(wrist),sign=side==='Left'?1:-1
  const points=source==='studio'?studioPoints(origin,sign):localPoints(origin,sign,source==='brandon',settings)
  hands.set(bones.indexOf(wrist),bindHand(wrist,side,points,bones))
 }
 if(!hands.size)return
 root.updateMatrixWorld(true)
 const extra=bones.slice(skeleton.bones.length).map(b=>b.matrixWorld.clone().invert())
 const rig=new Skeleton(bones,[...skeleton.boneInverses,...extra])
 for(const mesh of meshes){
  // A fitted ring is rigid. Proximity weights can give the stone and
  // band different owners, or even drag the band with a neighbour.
  const joint=attachments?.get(mesh)
  const index=joint?bones.findIndex(b=>b.name===joint):-1
  if(index>=0){
   const {skinIndex,skinWeight}=mesh.geometry.attributes
   for(let i=0;i<skinIndex.count;i++){
    skinIndex.setXYZW(i,index,0,0,0)
    skinWeight.setXYZW(i,1,0,0,0)
   }
  }else bindGeometry(mesh,hands,source==='studio')
  clearUnusedJoints(mesh.geometry)
  mesh.skeleton=rig
  mesh.boundingBox=mesh.boundingSphere=null
 }
}

export function supportedHands(root){
 return sides.filter(side=>handRig(root,side))
}

export function handRig(root,side){
 const prefix=side.toLowerCase(),suffix=prefix[0]
 const chains=digits.map(()=>[])
 let wrist
 root.traverse(bone=>{
  if(!bone.isBone)return
  let key=bone.name.toLowerCase().replace(/^.*[:|]/,'').replace(/[^a-z0-9]/g,'').replace(/^(mixamorig\d*|def|jbip)/,'')
  if(key.startsWith(prefix))key=key.slice(prefix.length)
  else if(key.startsWith(suffix)&&/^(hand|wrist|thumb|index|middle|ring|pinky|little)/.test(key.slice(1)))key=key.slice(1)
  else if(key.endsWith(suffix))key=key.slice(0,-1)
  else if(key.startsWith(suffix))key=key.slice(1)
  else return
  if(key==='hand'||key==='wrist'){wrist=bone;return}
  key=key.replace(/^(hand|f)/,'').replace('little','pinky')
  const match=key.match(/^(thumb|index|middle|ring|pinky)(?:finger)?(0?[1-3]|metacarpal|proximal|intermediate|distal)$/)
  if(!match)return
  const i=digits.findIndex(d=>d.toLowerCase()===match[1])
  if(i&&match[2]==='metacarpal')return
  chains[i].push(bone)
 })
 if(!wrist)return
 const starts=[]
 for(const [index,joints] of chains.entries()){
  if(joints.length<2||!wrist.getObjectById(joints[0].id)||
   joints.some((b,i)=>i&&!joints[i-1].getObjectById(b.id)))joints.length=0
  else if(index)starts.push(point(joints[0]))
 }
 if(starts.length<2)return
 const basis=palm(point(wrist),starts[0],starts.at(-1),side)
 if(!basis)return
 return {wrist,basis,chains:chains.map(joints=>joints.map((bone,i)=>{
  const tip=joints[i+1]??bone.children.find(b=>b.isBone)
  const dir=tip?point(tip).sub(point(bone)):point(bone).sub(point(joints[i-1]))
  return {bone,bind:rotation(bone),dir:dir.normalize(),values:[]}
 }))}
}

// Use the palm frame rather than camera axes. Mirroring the left/right
// normal makes a fist curl inward on both hands even when the actor turns.
function palm(wrist,index,little,side){
 const forward=index.clone().lerp(little,.5).sub(wrist).normalize()
 const sign=side==='Left'?1:-1
 const inward=forward.clone().cross(index.clone().sub(little)).multiplyScalar(sign)
 if(inward.lengthSq()<1e-12)return
 inward.normalize()
 return {forward,inward,across:inward.clone().cross(forward).multiplyScalar(sign)}
}

function handFrame(sample,side){
 if(sample?.length!==21||sample.some(p=>!p||p.length<3||!p.slice(0,3).every(Number.isFinite)))return
 const points=sample.map(p=>new Vector3(...p))
 const basis=palm(points[0],points[5],points[17],side)
 if(basis)return {points,basis}
}

function directions(frame,target,digit){
 if(!frame)return
 const {points,basis}=frame,offset=1+4*digit
 const segments=[0,1,2].map(j=>points[offset+j+1].clone().sub(points[offset+j]).normalize())
 if(segments.some(d=>!d.lengthSq()))return
 const {forward,across,inward}=target
 if(!digit){
  // Opposition moves the thumb across the palm, outside the hinge plane.
  return segments.map(d=>forward.clone().multiplyScalar(d.dot(basis.forward))
   .addScaledVector(across,d.dot(basis.across)).addScaledVector(inward,d.dot(basis.inward)))
 }
 const [first]=segments
 let curl=clamp(Math.atan2(first.dot(basis.inward),first.dot(basis.forward)),-.22,1.4)
 const spread=clamp(Math.atan2(first.dot(basis.across),first.dot(basis.forward)),-.55,.55)*Math.cos(curl)
 const out=forward.clone().multiplyScalar(Math.cos(spread)).addScaledVector(across,Math.sin(spread))
 return segments.map((d,i)=>{
  if(i)curl+=Math.min(i===1?1.65:1.18,segments[i-1].angleTo(d))
  return out.clone().multiplyScalar(Math.cos(curl)).addScaledVector(inward,Math.sin(curl))
 })
}

export function fingerTracks(root,capture,times,boundSides,authored){
 const tracks=[]
 for(const side of sides){
  const samples=capture.hands?.[side]
  if(!samples?.length)continue
  const frames=samples.map(s=>handFrame(s,side))
  if(!frames.some(Boolean))continue
  const rig=handRig(root,side)
  if(!rig)continue
  for(const [digit,chain] of rig.chains.entries()){
   if(!chain.length)continue
   const base=chain.map(({bone})=>authored?.get(bone.name+'.quaternion')?.values)
   let tracked=false
   for(let i=0;i<times.length;i++){
    const aim=directions(frames[Math.min(i,frames.length-1)],rig.basis,digit)
    const prior=new Quaternion()
    for(const [j,{bone,bind,dir,values}] of chain.entries()){
     const q=bone.quaternion.clone()
     if(aim?.[j]){
      tracked=true
      // Solve each direction in world coordinates, then unroll it into
      // the joint's authored local axes, including inherited digit curl.
      const swing=new Quaternion().setFromUnitVectors(dir.clone().applyQuaternion(prior),aim[j])
      const current=prior.clone().multiply(bind)
      q.multiply(current.clone().invert().multiply(swing).multiply(current)).normalize()
      prior.premultiply(swing)
     }else if(base[j])q.fromArray(base[j],4*i)
     if(values.length&&q.dot(new Quaternion().fromArray(values,values.length-4))<0)values.push(-q.x,-q.y,-q.z,-q.w)
     else values.push(...q.toArray())
    }
   }
   if(!tracked)continue
   boundSides?.add(side)
   for(const {bone,values} of chain)tracks.push(new QuaternionKeyframeTrack(bone.name+'.quaternion',times,values))
  }
 }
 return tracks
}
