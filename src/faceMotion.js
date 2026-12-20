import {BufferAttribute,BufferGeometry,SkinnedMesh} from 'three'
import {sculptFor,lipMode} from './sculpt.js'
import {localEyes,studioEyes} from './eyeMotion.js'
import {mouth} from './mouthMotion.js'
import {addMouthInterior} from './mouthInterior.js'

const {abs,max,min,sign}=Math
function smooth(a,b,x){
 const t=max(0,min(1,(x-a)/(b-a)))
 return t*t*(3-2*t)
}

// A local body batches 20 materials into one vertex buffer. glTF assigns
// morphs to every primitive on a mesh, so first give each material only
// its own vertices. A reloaded walk already has one mesh per material,
// but each primitive can still reference the same body-sized attributes.
function compact(g,start,count,indices=g.index.array){
 const slots=new Map(),ids=[]
 for(let i=start;i<start+count;i++){
  const id=indices[i]
  if(!slots.has(id))slots.set(id,slots.size)
  ids.push(slots.get(id))
 }
 const result=new BufferGeometry().setIndex(ids)
 for(const [key,attr] of Object.entries(g.attributes)){
  const n=attr.itemSize,data=new attr.array.constructor(slots.size*n)
  const stride=attr.isInterleavedBufferAttribute?attr.data.stride:n,offset=attr.offset??0
  for(const [src,dst] of slots){
   for(let k=0;k<n;k++)data[dst*n+k]=attr.array[src*stride+offset+k]
  }
  result.setAttribute(key,new BufferAttribute(data,n,attr.normalized))
 }
 return result
}

// A separate face avoids storing a dense position AND normal target on
// every hand, arm and leg. Keep triangles touching the boundary together
// with their unmoved vertices and the same bind weights on either side.
function facePatch(mesh,{unit,base}){
 const g=mesh.geometry,p=g.attributes.position
 if(mesh.material.name!=='Skin'||!g.index)return mesh
 const active=new Uint8Array(p.count)
 for(let i=0;i<p.count;i++){
  const y=p.getY(i)/unit-base
  active[i]=y>1468&&y<1704&&p.getZ(i)>-unit&&abs(p.getX(i))<77*unit
 }
 const face=[],body=[]
 for(let i=0;i<g.index.count;i+=3){
  const a=g.index.getX(i),b=g.index.getX(i+1),c=g.index.getX(i+2)
  const group=active[a]||active[b]||active[c]?face:body
  group.push(a,b,c)
 }
 if(!face.length||!body.length)return mesh
 const patch=mesh.clone(false)
 patch.name='Body_Face'
 patch.geometry=compact(g,0,face.length,face)
 mesh.geometry=compact(g,0,body.length,body)
 mesh.parent.add(patch)
 return patch
}

// Preserve the sculpt's authored normals and only add the change in the
// surface direction. Light can move across lifted cheeks and folded lids.
function normalDeltas(g){
 const scratch=new BufferGeometry().setIndex(g.index)
 const p=g.attributes.position
 const neutral=new BufferAttribute(new Float32Array(3*p.count),3)
 for(let i=0;i<p.count;i++)neutral.copyAt(i,p,i)
 scratch.setAttribute('position',neutral.clone())
 scratch.computeVertexNormals()
 const basis=scratch.attributes.normal.array.slice()
 const moved=scratch.attributes.position.array
 return g.morphAttributes.position.map(target=>{
  const delta=new BufferAttribute(new Float32Array(basis.length),3)
  delta.name=target.name
  // The seam is tucked behind the teeth, invisible from the skin surface.
  if(target.name==='lipAperture')return delta
  for(let i=0;i<moved.length;i++)moved[i]=neutral.array[i]+target.array[i]
  scratch.computeVertexNormals()
  const normals=scratch.attributes.normal.array
  for(let i=0;i<moved.length;i++)delta.array[i]=.78*(normals[i]-basis[i])
  return delta
 })
}

function parts(mesh){
 const {geometry:g,material}=mesh
 if(!g.index)return [mesh]
 if(!Array.isArray(material)){
  if(g.index.count<g.attributes.position.count*3)mesh.geometry=compact(g,0,g.index.count)
  return [mesh]
 }
 return g.groups.map(({start,count,materialIndex},i)=>{
  const part=i?new SkinnedMesh():mesh
  part.material=material[materialIndex]
  part.geometry=compact(g,start,count)
  if(i){
   part.name='Body_'+part.material.name.replace(/\W/g,'_')
   part.position.copy(mesh.position)
   part.quaternion.copy(mesh.quaternion)
   part.scale.copy(mesh.scale)
   part.castShadow=mesh.castShadow
   part.receiveShadow=mesh.receiveShadow
   part.bind(mesh.skeleton,mesh.bindMatrix)
   mesh.parent.add(part)
  }
  return part
 })
}

// The local body and the Blender walk both carry the same sculpt in
// different units and at different shoulder heights. Measure the lip rim,
// whose corners are 48 mm apart and whose upper edge peaks at 1598.65235
// mm on the reference head.
function localFit(meshes){
 const lips=meshes.find(m=>m.material.name==='Lips')?.geometry
 if(!lips)return null
 lips.computeBoundingBox()
 const {min,max}=lips.boundingBox
 const unit=(max.x-min.x)/48
 if(!(unit>0))return null
 return {unit,base:max.y/unit-1598.65235}
}

// The two generator lip sheets meet at coincident vertices along the
// closed seam. Use connectivity to keep the lower edge on the jaw.
function lowerLip(g){
 const position=g.attributes.position,index=g.index
 const edges=Array.from({length:position.count},()=>[])
 let bottom=0
 for(let i=0;i<index.count;i+=3){
  const a=index.getX(i),b=index.getX(i+1),c=index.getX(i+2)
  edges[a].push(b,c);edges[b].push(a,c);edges[c].push(a,b)
 }
 for(let i=1;i<position.count;i++)if(position.getY(i)<position.getY(bottom))bottom=i
 const lower=new Set([bottom])
 for(const i of lower)for(const j of edges[i])lower.add(j)
 return lower
}

const localParts=new Set(['Skin','Lips','Creases','Iris','Sclera','Pupil','Brows'])
const studioParts=/^(?:Bare)?(?:Head|Mouth)$|^(?:Eyelids|InnerEyelids|Eyebrows|Upper lashes|Lower lashes|Beard|mustache)/

function shapeMesh(mesh,fit,s){
 const g=mesh.geometry,positions=g.attributes.position
 const part=s?mesh.name.replace(/^Studio_/,'').replaceAll('_',' '):mesh.material.name
 if(s?!studioParts.test(part):!localParts.has(part))return false
 const lower=part==='Lips'?lowerLip(g):null
 const shapes=new Map()
 const sx=s?1+.0008*s.headSize+.001*s.headWidth:1
 const sy=s?1+.0008*s.headSize+.00085*s.headHeight:1
 const sz=s?1+.0008*s.headSize+.001*s.headDepth:1
 const {unit,base}=fit
 let i
 function put(name,x,y,z){
  if(abs(x)+abs(y)+abs(z)<.001)return
  if(!shapes.has(name)){
   const attr=new BufferAttribute(new Float32Array(3*positions.count),3)
   attr.name=name
   shapes.set(name,attr)
  }
  // The lower lid and raised cheek overlap across the upper cheekbone.
  const attr=shapes.get(name)
  attr.setXYZ(i,attr.getX(i)+x*unit*sx,attr.getY(i)+y*unit*sy,attr.getZ(i)+z*unit*sz)
 }
 for(i=0;i<positions.count;i++){
  let x=positions.getX(i)/unit,y=positions.getY(i)/unit-base,z=positions.getZ(i)/unit
  if(s){
   x/=sx
   y=(y-1610-.085*s.neckLength)/sy+1610
   z=(z-12)/sz+12
   if(y>1619)x-=sign(x)*.035*s.eyeSpacing
   else if(y>1565&&y<1602){
    const lip=smooth(39,23,abs(x))*smooth(88,103,z)*smooth(1567,1578,y)*smooth(1601,1591,y)
    x/=1+.00145*s.lipWidth*lip
    y-=.035*s.lipHeight*lip
   }
  }
  if(z<0||abs(x)>75||y<1470||y>1702)continue
  if(y>1625&&z>51){
   if(s)studioEyes(put,part,x,y,z)
   else localEyes(put,part,x,y,z)
  }
  if(y<1644)mouth(put,part,x,y,z,fit.mode,lower?.has(i))
 }
 if(!shapes.size)return false
 g.morphTargetsRelative=true
 g.morphAttributes.position=[...shapes.values()]
 if(g.attributes.normal&&/^(Skin|Lips|Head|BareHead|Eyelids)$/.test(part))g.morphAttributes.normal=normalDeltas(g)
 mesh.updateMorphTargets()
 return true
}

// Only operate on a fresh export rig. Named relative morphs retain the
// edited neutral pose and continue following its skin and head animation.
export function prepareFace(root,source,project){
 const meshes=[]
 root.traverse(mesh=>{if(mesh.isSkinnedMesh)meshes.push(mesh)})
 const studio=source==='studio',pieces=studio?meshes:meshes.flatMap(parts)
 const fit=studio?{unit:.001,base:0}:localFit(pieces)
 if(!fit)return []
 const s=studio?sculptFor(project):null,used=new Set()
 fit.mode=studio?lipMode(project):null
 fit.seam=studio?{matched:1585.95,relaxed:1583.1,previous:1583.35}[fit.mode]:1592.8
 const animated=(studio?pieces:pieces.map(m=>facePatch(m,fit))).filter(mesh=>shapeMesh(mesh,fit,s))
 animated.push(...addMouthInterior(root,source,fit,s))
 for(const mesh of animated){
  if(mesh.name==='OralInterior')mesh.geometry.morphAttributes.normal=normalDeltas(mesh.geometry)
  const name=mesh.name.replace(/[^a-z0-9_]/gi,'_')||'Face'
  mesh.name=name
  for(let i=1;used.has(mesh.name);i++)mesh.name=name+'_'+i
  used.add(mesh.name)
 }
 root.updateMatrixWorld(true)
 return animated
}
