import {Box3,Quaternion,Vector3,MathUtils} from 'three'
import {clothContact} from './clothContact.js'

// Eight linked guides around the hem (or hair tips). Offsets are measured
// in metres in the bind pose. A stiff root spring, softer cross springs,
// inertia and drag let adjacent sections move together without detaching.
const count=8,tau=2*Math.PI
const normals=Array.from({length:count},(_,i)=>new Vector3(Math.cos(i*tau/count),0,Math.sin(i*tau/count)))
const clamp=MathUtils.clamp
export function springRing(hair,fabric=''){
 const travel=hair?.055:.08
 const stiffness=hair?132:/denim|leather|canvas/i.test(fabric)?245:/silk|satin/i.test(fabric)?72:115
 const pos=normals.map(()=>new Vector3()),velocity=normals.map(()=>new Vector3())
 const force=new Vector3()
 function reset(){
  for(const v of [...pos,...velocity])v.set(0,0,0)
 }
 function step(dt,t,wind,gravity,inertia,options){
  const drag=2*Math.sqrt(stiffness)*options.damping
  const loops=Math.ceil(dt*120)
  if(!loops)return
  const h=dt/loops
  for(let k=0;k<loops;k++){
   const now=t-dt+h*(k+1)
   for(let i=0;i<count;i++){
    const p=pos[i],v=velocity[i],normal=normals[i]
    const gust=1+.25*Math.sin(now*3.6+i*.78)+.19*Math.cos(now*6.4-i*1.57)
    const pressure=.49+.51*Math.abs(normal.dot(wind)/(wind.length()||1))
    force.copy(wind).multiplyScalar((hair?.69:.48)*gust*pressure)
    force.addScaledVector(gravity,hair?.16:.095).addScaledVector(inertia,-.52)
    force.addScaledVector(p,-stiffness-74).addScaledVector(v,-drag)
    force.addScaledVector(pos[(i+1)%count],37).addScaledVector(pos[(i+count-1)%count],37)
    v.addScaledVector(force,h)
   }
   for(let i=0;i<count;i++){
    const p=pos[i].addScaledVector(velocity[i],h),n=normals[i]
    p.clampLength(0,travel)
    if(options.collisions){
     // Resolve inward contact with a head/torso shell before blending
     // the guides onto the surface. Remove only inward normal velocity.
     const d=p.dot(n)+(hair?.0015:.003)
     if(d<0){
      p.addScaledVector(n,-d)
      velocity[i].addScaledVector(n,-Math.min(0,velocity[i].dot(n)))
     }
    }
   }
  }
 }
 return {pos,step,reset}
}
export function simulatedPart(mesh,mat=mesh.material){
 if(!mesh.isMesh||!mat||Array.isArray(mat))return
 if(mesh.userData.clothPart)return 'cloth'
 if(mat.uniforms?.strandMotion&&!mat.defines?.FACE_FIBER)return 'strands'
 const name=mesh.name+' '+(mat.name??'')
 if(/brow|lash|beard|moustache|mustache/i.test(name))return
 if(mat.userData?.formaHair||/hair|close.?crop|side.?sweep|curls|high.?bun|\bbob\b|ponytail/i.test(name))return 'hair'
 if(mat.userData?.clothFabric||/jersey|ribbed|raglan|knee.panels|pants|shirt|jacket|trousers|denim|hoodie|cloth|dress|skirt|tunic|coat|sleeve|cape/i.test(name))return 'cloth'
}
// Some rigs share a single indexed mesh between face, hair and clothes.
// Keep seam vertices shared with a rigid material pinned. Both moving
// regions use one copy of the original position buffer.
function regions(mesh){
 if(!mesh.isMesh)return []
 if(!Array.isArray(mesh.material)){
  const kind=simulatedPart(mesh)
  if(!kind)return []
  // GLTFLoader can split a rig into many material primitives that all
  // reference the same attribute buffer. Only vertices reached by this
  // primitive's indices belong in its guide bounds and collision pass.
  const {index,attributes}=mesh.geometry
  if(kind!=='strands'&&index&&attributes.position){
   const seen=new Uint8Array(attributes.position.count),vertices=[]
   for(let j=0;j<index.count;j++){
    const i=index.getX(j)
    if(!seen[i]){seen[i]=1;vertices.push(i)}
   }
   if(!vertices.length)return []
   if(vertices.length<seen.length)return [{kind,material:mesh.material,vertices}]
  }
  return [{kind,material:mesh.material}]
 }
 const {attributes,groups,index}=mesh.geometry
 if(!attributes.position)return []
 const ids=new Uint8Array(attributes.position.count),materials=[]
 for(const group of groups){
  const mat=mesh.material[group.materialIndex]
  const kind=simulatedPart(mesh,mat)
  const flag=kind==='cloth'?1:kind==='hair'?2:4
  materials[flag]??=mat
  const end=Math.min(group.start+group.count,index?.count??ids.length)
  for(let i=group.start;i<end;i++)ids[index?index.getX(i):i]|=flag
 }
 const shared={base:mesh.geometry},list=[]
 for(const flag of [1,2]){
  if(!materials[flag]||!ids.includes(flag))continue
  const vertices=[]
  for(let i=0;i<ids.length;i++)if(ids[i]===flag)vertices.push(i)
  list.push({kind:flag===1?'cloth':'hair',material:materials[flag],vertices,shared})
 }
 return list
}
function surface(mesh,{kind,material,vertices,shared},root){
 const base=shared?.base??mesh.geometry,attr=base.attributes.position
 if(!attr||attr.itemSize!==3||attr.count<3)return
 if(kind==='strands'){
  const u=mesh.material.uniforms.strandMotion
  return {write(ring,options){
   for(let i=0;i<count;i++)u.value[i].copy(ring.pos[i])
   mesh.material.uniforms.strandContact.value=options.collisions?1:0
  },restore(){
   for(const p of u.value)p.set(0,0,0)
   mesh.material.uniforms.strandContact.value=-1
  }}
 }
 // Source buffers can also be shared by two character placements. Give
 // this animated layer its own position attribute and restore on change.
 const owns=!shared?.geometry
 const geometry=shared?.geometry??base.clone(),dst=geometry.attributes.position
 if(shared)shared.geometry=geometry
 mesh.geometry=geometry
 const box=new Box3(),center=new Vector3()
 if(vertices)for(const i of vertices)box.expandByPoint(center.fromBufferAttribute(attr,i))
 else box.setFromBufferAttribute(attr)
 box.getCenter(center)
 const span=Math.max(.0001,box.max.y-box.min.y)
 const n=vertices?.length??attr.count
 const sector=new Uint8Array(n),weights=new Float32Array(n*2)
 const short=/crop|bun|sweep/i.test(material.name)
 const amp=kind==='hair'?(short?.12:.56):1
 const flex=kind==='hair'&&base.attributes._forma_flex
 const contact=kind==='cloth'?clothContact(root,mesh):null
 for(let j=0;j<n;j++){
  const i=vertices?vertices[j]:j
  const x=attr.getX(i)-center.x,z=attr.getZ(i)-center.z
  const t=(Math.atan2(z,x)/tau+1)*count
  const down=clamp((box.max.y-attr.getY(i))/span,0,1)
  sector[j]=Math.floor(t)%count
  weights[2*j]=t-Math.floor(t)
  const mobility=flex?.count===attr.count?flex.getX(i):undefined
  weights[2*j+1]=Number.isFinite(mobility)?clamp(mobility,0,1):amp*down*down*(3-2*down)
 }
 if(!geometry.boundingSphere)geometry.computeBoundingSphere()
 const scale=Math.max(.001,mesh.getWorldScale(new Vector3()).length()/Math.sqrt(3))
 if(owns)geometry.boundingSphere.radius+=.1/scale
 return {
  write(ring,options){
   for(let j=0;j<n;j++){
    const i=vertices?vertices[j]:j
    const k=sector[j],a=ring.pos[k],b=ring.pos[(k+1)%count]
    const w=weights[2*j+1]/scale,v=w*weights[2*j],u=w-v
    dst.setXYZ(i,attr.getX(i)+a.x*u+b.x*v,attr.getY(i)+a.y*u+b.y*v,attr.getZ(i)+a.z*u+b.z*v)
   }
   if(options.collisions)contact?.(dst,n,vertices,weights)
   dst.needsUpdate=true
  },
  restore(){
   if(!owns)return
   if(mesh.geometry===geometry)mesh.geometry=base
   geometry.dispose()
  }
 }
}
function layer(mesh,region,entry,onGuide){
 const hair=region.kind!=='cloth',ring=springRing(hair,mesh.userData.clothFabric??region.material.userData?.clothFabric)
 const target=surface(mesh,region,entry.root)
 if(!target)return
 const re=hair?/head$/i:/chest$|spine2$|spine_03$|hips$/i
 const anchor=mesh.skeleton?.bones.find(b=>re.test(b.name))??mesh
 const prev=new Vector3(),vel=new Vector3(),rotation=new Quaternion(),center=new Vector3()
 const inertia=new Vector3(),wind=new Vector3(),gravity=new Vector3()
 let last
 return {restore:target.restore,update(time,options){
  const dt=time-last
  anchor.getWorldQuaternion(rotation).invert()
  anchor.getWorldPosition(center)
  const angle=options.direction*Math.PI/180
  wind.set(Math.cos(angle),0,Math.sin(angle)).multiplyScalar(options.wind).applyQuaternion(rotation)
  gravity.set(0,-options.gravity,0).applyQuaternion(rotation)
  if(last===undefined||dt<0||dt>.2){
   prev.copy(center)
   vel.set(0,0,0)
   ring.reset()
   last=time
   ring.step(.12,time,wind,gravity,inertia.set(0,0,0),options)
  }else if(dt>0){
   inertia.subVectors(center,prev).multiplyScalar(1/dt)
   prev.copy(center)
   center.copy(inertia)
   inertia.sub(vel).multiplyScalar(1/dt).clampLength(0,20).applyQuaternion(rotation)
   vel.copy(center)
   ring.step(dt,time,wind,gravity,inertia,options)
   last=time
  }else if(hair||!options.collisions)return false
  target.write(ring,options)
  onGuide?.(mesh,region,ring.pos,entry)
  return true
 }}
}

// Rebuild only when a source/pose changes. Dynamic buffers never enter a
// reusable library project, undo record or portable asset.
export function sceneDynamics(onGuide){
 const sets=new Map()
 function reset(entry){
  const set=sets.get(entry)
  if(set)for(const item of set)item.restore()
  sets.delete(entry)
 }
 function clear(){for(const entry of sets.keys())reset(entry)}
 function apply(entries,time,settings,changed){
  if(!settings?.enabled){if(sets.size)clear();return}
  for(const entry of entries.values()){
   const {root,item}=entry
   if(item.project.mode==='environment'||item.project.mode==='object'||entry.assembly&&!entry.assembly.loaded())continue
   if(!sets.has(entry)||settings.cloth&&settings.collisions)root.updateWorldMatrix(true,true)
   if(!sets.has(entry)){
    const list=[],materials=new Set()
    root.traverseVisible(mesh=>{
     for(const region of regions(mesh)){
      if(!(region.kind==='cloth'?settings.cloth:settings.hair))continue
      if(region.kind==='strands'){
       if(materials.has(mesh.material))continue
       materials.add(mesh.material)
      }
      const result=layer(mesh,region,entry,onGuide)
      if(result)list.push(result)
     }
    })
    sets.set(entry,list)
   }
   let moved=false
   for(const layer of sets.get(entry))if(layer.update(time,settings))moved=true
   if(moved)changed(entry)
  }
 }
 return {clear,apply,reset}
}
