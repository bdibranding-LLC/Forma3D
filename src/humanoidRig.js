import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {replacementHands} from './replacementHands.js'
import {fitImportedHands} from './importHands.js'
import {setPart} from './model.js'

// All guides are proportions of full standing height except wrist reach,
// which follows the actual horizontal extent of the outstretched hands.
export const rigGuides={
 height:[100,260,178],shoulder:[70,86,80],width:[6,17,10],elbow:[35,70,54],
 wrist:[38,90,52],reach:[66,99,86],hips:[42,60,51],stance:[3,16,6],knee:[17,39,27],depth:[-10,10,0]
}
export const rigDefaults={yaw:0,...Object.fromEntries(Object.entries(rigGuides).map(([key,row])=>[key,row[2]]))}
const V=(...xyz)=>new T.Vector3(...xyz)

export async function readHumanoid(bytes,type){
 if(type==='obj')return new OBJLoader().parse(new TextDecoder().decode(bytes))
 const manager=new T.LoadingManager()
 manager.setURLModifier(uri=>{
  if(!/^(blob:|data:)/.test(uri))throw Error('Use a self-contained GLB.')
  return uri
 })
 const {scene,animations}=await new GLTFLoader(manager).parseAsync(bytes,'')
 if(animations.length)throw Error('Choose a static body without animation.')
 return scene
}

// Inspect the outer hand bands before the first bind. Start a straight
// T-pose at shoulder height, leaving manual guide edits untouched.
export function initialGuides(source,yaw=0){
 const matrix=new T.Matrix4().makeRotationY(yaw*Math.PI/180)
 const points=[],bounds=new T.Box3(),p=V()
 source.updateMatrixWorld(true)
 source.traverseVisible(mesh=>{
  const a=mesh.geometry?.attributes.position
  if(!mesh.isMesh||!a)return
  const m=matrix.clone().multiply(mesh.matrixWorld)
  for(let i=0;i<a.count;i++)bounds.expandByPoint(p.fromBufferAttribute(a,i).applyMatrix4(m))
  points.push({a,m})
 })
 const size=bounds.getSize(V()),center=bounds.getCenter(V())
 const base={...rigDefaults,yaw}
 if(!size.y||size.x<.67*size.y)return base
 const bands=[new T.Box3(),new T.Box3()]
 for(const {a,m} of points)for(let i=0;i<a.count;i++){
  p.fromBufferAttribute(a,i).applyMatrix4(m)
  if(Math.abs(p.x-center.x)>=.4*size.x)bands[+(p.x>center.x)].expandByPoint(p)
 }
 const y=bands.map(b=>(b.getCenter(V()).y-bounds.min.y)/size.y)
 if(bands.some(b=>b.isEmpty())||Math.abs(y[0]-y[1])>.068||Math.min(...y)<.698||Math.max(...y)>.89)return base
 const level=Math.round(50*(y[0]+y[1]))
 return {...base,shoulder:Math.min(86,Math.max(70,level)),wrist:level,reach:82}
}

function guides(height,extent,opt){
 const bones={},positions={},segments=[]
 const joint=(name,parent,p)=>{
  const bone=bones[name]=new T.Bone()
  positions[name]=p
  bone.name=name
  bone.position.copy(p).multiplyScalar(height)
  if(parent){
   bone.position.addScaledVector(positions[parent],-height)
   bones[parent].add(bone)
  }
 }
 const line=(name,end)=>{
  const a=positions[name],b=positions[end]??end,d=b.clone().sub(a)
  segments.push({id:Object.keys(bones).indexOf(name),a,d,inv:1/d.lengthSq()})
 }
 const shoulder=opt.shoulder/100,hip=opt.hips/100,depth=opt.depth/100
 const center=y=>V(0,y,depth)
 joint('Root',null,V())
 joint('Hips','Root',center(hip))
 joint('Spine','Hips',center(hip+(shoulder-hip)*.3))
 joint('Chest','Spine',center(hip+(shoulder-hip)*.7))
 joint('Neck','Chest',center(shoulder+.035))
 joint('Head','Neck',center(shoulder+.48*(1-shoulder)))
 line('Hips','Spine');line('Spine','Chest');line('Chest','Neck');line('Neck','Head');line('Head',center(1))
 for(const sign of [1,-1]){
  const side=sign>0?'Left':'Right'
  const limb=(name,parent,p)=>joint(side+name,parent,p)
  const point=(x,y,z=0)=>V(sign*x,y,depth+z)
  const span=opt.width/100
  const upper=point(span,shoulder),hand=point(extent*opt.reach/100,opt.wrist/100)
  if(Math.abs(hand.x)<span+.012)throw Error('Increase wrist reach or check facing direction.')
  const elbow=upper.clone().lerp(hand,opt.elbow/100)
  elbow.z-=.006
  limb('Shoulder','Chest',point(.36*span,shoulder))
  limb('UpperArm',side+'Shoulder',upper)
  limb('LowerArm',side+'UpperArm',elbow)
  limb('Hand',side+'LowerArm',hand)
  const leg=opt.stance/100
  limb('UpperLeg','Hips',point(.78*leg,hip))
  limb('LowerLeg',side+'UpperLeg',point(.92*leg,opt.knee/100,.013))
  limb('Foot',side+'LowerLeg',point(leg,.05))
  limb('Toes',side+'Foot',point(leg,.021,.075))
  for(const [start,end] of [['Shoulder','UpperArm'],['UpperArm','LowerArm'],['LowerArm','Hand'],
   ['UpperLeg','LowerLeg'],['LowerLeg','Foot'],['Foot','Toes']])line(side+start,side+end)
  line(side+'Hand',hand.clone().lerp(upper,-.32))
  line(side+'Toes',point(leg,.018,.11))
 }
 return {bones,segments}
}

// Blend the four nearest bone segments, with a small soft radius around
// pivots. Calculate in height units so a metre and a cm input bind alike.
function skinGeometry(g,segments,height){
 const pos=g.attributes.position
 const ids=new Uint16Array(pos.count*4),weights=new Float32Array(pos.count*4)
 const scores=new Float64Array(4)
 for(let i=0;i<pos.count;i++){
  const x=pos.getX(i)/height,y=pos.getY(i)/height,z=pos.getZ(i)/height,j=i*4
  scores.fill(Infinity)
  for(const {a,d,inv,id} of segments){
   const u=x-a.x,v=y-a.y,w=z-a.z
   const t=Math.max(0,Math.min(1,(u*d.x+v*d.y+w*d.z)*inv))
   const dist=(u-t*d.x)**2+(v-t*d.y)**2+(w-t*d.z)**2
   if(dist>=scores[3])continue
   let k=3
   for(;k>0&&dist<scores[k-1];k--){
    scores[k]=scores[k-1];ids[j+k]=ids[j+k-1]
   }
   scores[k]=dist;ids[j+k]=id
  }
  let sum=0
  for(let k=0;k<4;k++)sum+=scores[k]=1/(scores[k]+.00035)**3
  if(!Number.isFinite(sum)||sum<=0)throw Error('Check mesh positions.')
  for(let k=0;k<4;k++)weights[j+k]=scores[k]/sum
 }
 g.setAttribute('skinIndex',new T.BufferAttribute(ids,4))
 g.setAttribute('skinWeight',new T.BufferAttribute(weights,4))
}

export function createHumanoidRig(source,options=initialGuides(source)){
 const opt={...rigDefaults,...options}
 for(const [key,[min,max]] of Object.entries(rigGuides))
  if(!Number.isFinite(opt[key])||opt[key]<min||opt[key]>max)throw Error('Check the joint guides.')
 if(![0,90,180,270].includes(opt.yaw))throw Error('Check facing direction.')
 const rotation=new T.Matrix4().makeRotationY(opt.yaw*Math.PI/180)
 const bounds=new T.Box3(),point=V(),pieces=[]
 source.updateMatrixWorld(true)
 source.traverseVisible(mesh=>{
  if(mesh.isSkinnedMesh||mesh.isInstancedMesh||mesh.morphTargetInfluences?.length||mesh.isBone)
   throw Error('Choose a static mesh without bones, instances or shape keys.')
  if(!mesh.isMesh)return
  const matrix=rotation.clone().multiply(mesh.matrixWorld),pos=mesh.geometry.attributes.position
  if(!pos||!matrix.determinant())throw Error('Check mesh positions.')
  for(let i=0;i<pos.count;i++)bounds.expandByPoint(point.fromBufferAttribute(pos,i).applyMatrix4(matrix))
  pieces.push({mesh,matrix})
 })
 const {x,y,z}=bounds.getSize(V()),center=bounds.getCenter(V())
 if(!pieces.length||!Number.isFinite(x+y+z)||y<=0||x/y<.2||x/y>1.85||z/y<.01||z/y>.85)
  throw Error('Use one upright, front-facing A or T pose. Check facing direction.')
 const height=opt.height/100
 const normalize=new T.Matrix4().makeScale(height/y,height/y,height/y)
  .multiply(new T.Matrix4().makeTranslation(-center.x,-bounds.min.y,-center.z))
 const {bones,segments}=guides(height,x/(2*y),opt)
 const root=new T.Group()
 root.name='Forma humanoid'
 root.add(bones.Root)
 root.updateMatrixWorld(true)
 const hands=opt.newHands===true?replacementHands(bones,height,opt):null
 if(hands)root.updateMatrixWorld(true)
 const skeleton=new T.Skeleton(Object.values(bones))
 for(const {mesh,matrix} of pieces){
  const g=mesh.geometry.clone()
  g.applyMatrix4(matrix.premultiply(normalize))
  if(matrix.determinant()<0){
   const indices=g.index?Array.from(g.index.array):Array.from({length:g.attributes.position.count},(_,i)=>i)
   for(let i=0;i<indices.length;i+=3)[indices[i],indices[i+1]]=[indices[i+1],indices[i]]
   g.setIndex(indices)
  }
  if(hands&&!hands.trim(g)){g.dispose();continue}
  if(!g.attributes.normal)g.computeVertexNormals()
  skinGeometry(g,segments,height)
  const node=new T.SkinnedMesh(g,mesh.material)
  node.name=mesh.name||'Body'
  node.bind(skeleton)
  node.frustumCulled=false
  root.add(node)
 }
 const original=new Set(root.children)
 hands?.add(root,skeleton)
 const fitted=hands?null:fitImportedHands(root)
 if(fitted){
  for(const joint of fitted.bones)bones[joint.name]=joint
 }
 return {root,bones,skeleton:fitted??skeleton,dispose(){
  fitted?.dispose()
  skeleton.dispose()
  for(const mesh of root.children)if(mesh.isMesh){
   mesh.geometry.dispose()
   if(!original.has(mesh))mesh.material.dispose()
  }
 }}
}

export function testRigPose({root,bones},enabled){
 for(const b of Object.values(bones))b.quaternion.identity()
 if(enabled){
  bones.LeftUpperArm.rotation.z=.42
  bones.RightUpperArm.rotation.z=-.42
  bones.LeftLowerArm.rotation.y=-.8
  bones.RightLowerArm.rotation.y=.8
  bones.LeftUpperLeg.rotation.x=-.66
  bones.LeftLowerLeg.rotation.x=1.09
  bones.Chest.rotation.y=.15
  for(const side of ['Left','Right'])for(const d of ['Middle','Ring','Pinky']){
   const joint=bones[side+'Hand'+d+2]
   if(joint)joint.rotation.z=side==='Left'?-1:1
  }
 }
 root.updateMatrixWorld(true)
}

export async function rigGLB(source,options,onRig){
 const rig=createHumanoidRig(source,options)
 try{
  onRig?.(rig.skeleton.bones.length)
  return await new GLTFExporter().parseAsync(rig.root.children,{binary:true})
 }
 finally{rig.dispose()}
}
export function attachRig(project,original,asset){
 const file={...asset,kind:'Body',type:'glb',stage:3,enabled:true,autoRig:true,
  name:original.name.replace(/\.[^.]+$/,'').slice(0,220)+' rigged.glb',
  originalKey:original.originalKey||original.key,position:[0,0,0],rotation:[0,0,0],scale:1}
 const files=setPart(project,file).map(f=>f.enabled&&f.kind==='Body'&&f.key!==asset.key?{...f,enabled:false}:f)
 return {files,stage:3,active:file.key}
}
