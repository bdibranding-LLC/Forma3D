import * as T from 'three'
import {prepareFingers} from './fingerMotion.js'

const c=Math.cos(.55),s=Math.sin(.55)

// Bind axes match bodyModel (Y up, +Z forward). Place pivots in its
// millimetre coordinate system, then convert to parent-local metres.
function skeleton(scale,legs,span){
 const bones={}
 const add=(parent,name,x,y,z)=>{
  const bone=new T.Bone()
  bones[name]=bone
  bone.name=name
  bone.position.set(x,y,z).multiplyScalar(scale)
  if(parent){
   parent.add(bone)
   bone.position.sub(parent.getWorldPosition(new T.Vector3()))
  }
  return bone
 }
 const root=add(null,'Root',0,0,0)
 const hips=add(root,'Hips',0,915,-9)
 const spine=add(hips,'Spine',0,1060,-14)
 const chest=add(spine,'Chest',0,1260,-15)
 const neck=add(chest,'Neck',0,1492,-14)
 add(neck,'Head',0,1585,-10)
 for(const side of [-1,1]){
  const prefix=side>0?'Left':'Right'
  const limb=(parent,name,x,y,z)=>add(parent,prefix+name,x*side,y,z)
  const thigh=limb(hips,'UpperLeg',86*legs,915,-9)
  const shin=limb(thigh,'LowerLeg',103*legs,484,17)
  const foot=limb(shin,'Foot',121*legs,89,0)
  limb(foot,'Toes',121*legs+12,0,132)
  const shoulder=limb(chest,'Shoulder',43*span,1430,-12)
  const upper=limb(shoulder,'UpperArm',177*span,1424,0)
  const lower=limb(upper,'LowerArm',177*span+315*s,1424-315*c,-6)
  limb(lower,'Hand',177*span+578*s,1424-578*c,46)
 }
 return bones
}

function smooth(a,b,value){
 const t=Math.max(0,Math.min(1,(value-a)/(b-a)))
 return t*t*(3-2*t)
}

// Work from the generator's part names. Spatial proximity alone would
// attach fingertips to trousers and split the mirrored pants at the inseam.
function partType(mesh){
 const name=(mesh.userData.name||mesh.name).replaceAll('_',' ').replace(/ \d+$/,'')
 const label=name.replace(/^(Left|Right) /,'')
 if(['arm','short sleeve','long sleeve','sleeve trim','sleeve piping','sleeve stripe','palm','thumb','nail'].includes(label)||label.endsWith(' finger'))return 'arm'
 if(['joggers','ankle ribbing','articulated knee','outside seam','pocket binding','pocket tape','cuff accent','cargo pocket','cargo flap'].includes(label))return 'leg'
 if(['outsole','midsole','knit trainer','heel piping','toe seam','eyelet stay','lace','ankle binding'].includes(label))return 'shoe'
 if(['Performance tee','Undershirt','Turned hem','Crew collar','Front raglan stitch','Side panel','Reflective detail','Neck',
  'Sweatshirt','Track jacket','Utility vest','Standing collar','Waist ribbing','Chest stripe','Welt pocket',
  'Zip binding','Zipper','Zip pull','Vest pocket','Pocket flap','Pocket snap'].includes(label))return 'torso'
 return 'head'
}

function weightField(bones,span,joints,weights){
 const ids=Object.fromEntries(Object.keys(bones).map((key,i)=>[key,i]))
 const sides=['Right','Left'].map(side=>Object.fromEntries(
  Object.keys(ids).filter(key=>key.startsWith(side)).map(key=>[key.slice(side.length),ids[key]])))
 let slot
 const blend=(a,b,t)=>{
  joints[slot]=a;weights[slot]=1-t
  joints[slot+1]=b;weights[slot+1]=t
 }
 return (i,part,x,y,z)=>{
  slot=i*4
  const side=sides[x>0?1:0],ax=Math.abs(x)
  if(part==='head'){
   joints[slot]=ids.Head;weights[slot]=1
  }else if(part==='arm'){
   // Distance down the oblique sleeve axis of the original A-pose.
   const d=(ax-177*span)*s+(1424-y)*c
   if(d<190)blend(side.Shoulder,side.UpperArm,smooth(-22,113,d))
   else if(d<460)blend(side.UpperArm,side.LowerArm,smooth(254,376,d))
   else blend(side.LowerArm,side.Hand,smooth(551,607,d))
  }else if(part==='shoe'){
   // Keep the sole flat when the heel rises, smoothing the toe box above it.
   const upper=smooth(0,64,y)
   blend(side.Foot,side.Toes,smooth(103-28*upper,132+24*upper,z))
  }else if(part==='leg'&&y<946){
   if(y<305)blend(side.Foot,side.LowerLeg,smooth(117,186,y))
   else if(y<640)blend(side.LowerLeg,side.UpperLeg,smooth(418,550,y))
   else{
    // Both halves share the centre line down to y=803. Anchor this to
    // the pelvis and progressively allow more movement on the outside.
    const outside=smooth(0,95,ax)
    blend(side.UpperLeg,ids.Hips,smooth(705+77*outside,803+141*outside,y))
   }
  }else if(y<1145)blend(ids.Hips,ids.Spine,smooth(970,1140,y))
  else if(y<1300)blend(ids.Spine,ids.Chest,smooth(1150,1300,y))
  else if(y<1540){
   const shoulder=smooth(42,162,ax/span)*smooth(1300,1420,y)
   const neck=(1-shoulder)*smooth(1450,1540,y)
   joints[slot]=ids.Chest;weights[slot]=1-shoulder-neck
   joints[slot+1]=side.Shoulder;weights[slot+1]=shoulder
   joints[slot+2]=ids.Neck;weights[slot+2]=neck
  }else blend(ids.Neck,ids.Head,smooth(1540,1600,y))
 }
}

// The procedural forearm and palm overlap slightly at their end caps.
// Share an elliptical shading normal across the join, including during
// wrist rotation. This leaves all saved vertex positions and UVs intact.
function wristNormal(n,k,x,y,z,span){
 const a=Math.abs(x)-177*span,b=1424-y
 const d=a*s+b*c-578
 if(Math.abs(d)>=31)return
 const u=a*c-b*s,v=z-46
 const turn=.38*smooth(-15,60,d),ct=Math.cos(turn),st=Math.sin(turn)
 const thin=(u*ct+v*st)*2.36,wide=v*ct-u*st
 const w=thin*ct-wide*st,r=wide*ct+thin*st
 const length=Math.hypot(w,r)
 if(length<5)return
 const t=smooth(31,10,Math.abs(d))
 const nx=(1-t)*n[k]+t*Math.sign(x)*w*c/length
 const ny=(1-t)*n[k+1]+t*w*s/length
 const nz=(1-t)*n[k+2]+t*r/length
 const sum=Math.hypot(nx,ny,nz)
 if(sum>1e-6){n[k]=nx/sum;n[k+1]=ny/sum;n[k+2]=nz/sum}
}

// Keep all vertices, sharing one skin and batching the triangle groups by
// material. White is the neutral multiplier for parts without vertex color.
function skin(group,bones,scale,span){
 const batches=new Map()
 let count=0,indices=0,hasColor=false,hasAtlas=false,hasDiffusion=false,hasFlex=false
 group.traverse(mesh=>{
  if(!mesh.isMesh)return
  const {geometry:g,material}=mesh
  if(mesh.isSkinnedMesh||Array.isArray(material)||!g.index||!g.attributes.normal)
   throw Error('Choose an original generated Forma body.')
  const {color,position}=g.attributes
  if(g.attributes._forma_flex){
   const flex=g.attributes._forma_flex
   if(flex.itemSize!==1||flex.count!==position.count)throw Error('Check the hair mobility mask.')
   hasFlex=true
  }
  if(g.attributes._forma_sss){
   const attr=g.attributes._forma_sss
   if(attr.itemSize!==1||attr.count!==position.count)throw Error('Check the Portrait skin mask.')
   hasDiffusion=true
  }
  if(material.userData.formaAtlas===1){
   if(g.attributes.uv?.count!==position.count)throw Error('Check the Portrait texture coordinates.')
   hasAtlas=true
  }
  if(color){
   if(color.count!==position.count||color.itemSize<3)throw Error('Check body vertex colors.')
   hasColor=true
  }
  if(!batches.has(material))batches.set(material,[])
  batches.get(material).push(mesh)
  count+=g.attributes.position.count
  indices+=g.index.count
 })
 if(!count)throw Error('The body contains no geometry.')
 const geometry=new T.BufferGeometry()
 const uv=hasAtlas||hasFlex?new T.BufferAttribute(new Float32Array(count*2),2):null
 const flex=hasFlex?new T.BufferAttribute(new Float32Array(count),1):null
 const diffusion=hasDiffusion?new T.BufferAttribute(new Float32Array(count),1):null
 const positions=new Float32Array(count*3),normals=new Float32Array(count*3)
 const colors=hasColor?new T.BufferAttribute(new Uint8Array(count*3).fill(255),3,true):null
 const joints=new Uint8Array(count*4),weights=new Float32Array(count*4)
 const faces=new Uint32Array(indices)
 const setWeights=weightField(bones,span,joints,weights)
 let vertex=0,face=0
 const materials=[]
 for(const [material,meshes] of batches){
  const start=face
  for(const mesh of meshes){
   const {index,attributes:{position,normal,color,uv:coords,_forma_sss:mask,_forma_flex:motion}}=mesh.geometry
   const part=partType(mesh)
   const wrist=part==='arm'&&/(?:arm|palm)$/i.test(mesh.name)
   for(let i=0;i<index.count;i++)faces[face++]=vertex+index.getX(i)
   for(let i=0;i<position.count;i++,vertex++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i),k=3*vertex
    positions[k]=x;positions[k+1]=y;positions[k+2]=z
    normals[k]=normal.getX(i);normals[k+1]=normal.getY(i);normals[k+2]=normal.getZ(i)
    if(wrist)wristNormal(normals,k,x/scale,y/scale,z/scale,span)
    if(uv&&coords)uv.setXY(vertex,coords.getX(i),coords.getY(i))
    if(flex&&motion)flex.setX(vertex,motion.getX(i))
    if(diffusion&&mask)diffusion.setX(vertex,mask.getX(i))
    // GLB loads byte RGB with a padded stride. Accessors handle the
    // padding and decode normalized values before writing the new buffer.
    if(color)colors.setXYZ(vertex,T.MathUtils.clamp(color.getX(i),0,1),
     T.MathUtils.clamp(color.getY(i),0,1),T.MathUtils.clamp(color.getZ(i),0,1))
    setWeights(vertex,part,x/scale,y/scale,z/scale)
   }
  }
  geometry.addGroup(start,face-start,materials.length)
  const copy=material.clone()
  if(colors)copy.vertexColors=true
  materials.push(copy)
 }
 geometry.setIndex(new T.BufferAttribute(faces,1))
 geometry.setAttribute('position',new T.BufferAttribute(positions,3))
 geometry.setAttribute('normal',new T.BufferAttribute(normals,3))
 if(colors)geometry.setAttribute('color',colors)
 if(uv)geometry.setAttribute('uv',uv)
 if(flex)geometry.setAttribute('_forma_flex',flex)
 if(diffusion)geometry.setAttribute('_forma_sss',diffusion)
 geometry.setAttribute('skinIndex',new T.BufferAttribute(joints,4))
 geometry.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
 const mesh=new T.SkinnedMesh(geometry,materials)
 mesh.name='Body'
 mesh.castShadow=mesh.receiveShadow=true
 mesh.bind(new T.Skeleton(Object.values(bones)))
 return mesh
}

export function rigBody(group,{height=1.78,build=1,shoulders=1}={},{fingers=true}={}){
 const scale=height/1780,legs=1+(build-1)*.7,span=1+(shoulders-1)*.85+(build-1)*.22
 const root=new T.Group()
 root.name='Forma'
 const bones=skeleton(scale,legs,span)
 root.add(bones.Root)
 root.updateMatrixWorld(true)
 root.add(skin(group,bones,scale,span))
 // The native Blender adapter alone requires the old 22-joint input.
 // Keep the body controls separate for the walk solver.
 if(fingers)prepareFingers(root,'local',{build})
 return {root,bones}
}
