import {Bone,BufferAttribute,Matrix4,Skeleton,Vector3} from 'three'

// Both the flattened Blender walk and the static Studio preview come from
// BodyRig v48. Reconstruct a joint hierarchy with the same names as bodyRig.
// All supplied pivots are in the +Y up, +Z forward glTF bind frame.
export function brandonRig(root,pivot){
 const bones=[]
 function add(name,parent,point){
  const bone=new Bone()
  bone.name=name
  bone.position.copy(point).sub(parent.getWorldPosition(new Vector3()))
  parent.add(bone)
  bones.push(bone)
  return bone
 }
 const origin=add('Root',root,new Vector3())
 const hips=add('Hips',origin,pivot('thigh.L').clone().lerp(pivot('thigh.R'),.5))
 const spine=add('Spine',hips,pivot('spine.001'))
 const chest=add('Chest',spine,pivot('spine.003'))
 const neck=add('Neck',chest,pivot('spine.005'))
 add('Head',neck,pivot('spine.006'))
 for(const side of ['Right','Left']){
  const joint=(name,parent,source)=>add(side+name,parent,pivot(source+'.'+side[0]))
  const thigh=joint('UpperLeg',hips,'thigh')
  const shin=joint('LowerLeg',thigh,'shin')
  const foot=joint('Foot',shin,'foot')
  joint('Toes',foot,'toe')
  const shoulder=joint('Shoulder',chest,'shoulder')
  const arm=joint('UpperArm',shoulder,'upper_arm')
  const forearm=joint('LowerArm',arm,'forearm')
  joint('Hand',forearm,'hand')
 }
 root.updateMatrixWorld(true)
 return new Skeleton(bones)
}

// worker/walk_export.py stores all 31 deform joints as siblings, including
// twist segments. Their inverse bind matrices already include body height.
// Reuse the saved mesh and its weights, collapsing each twist pair to one
// anatomical joint. The original walk action and its sole offset go away.
export function normalizeBrandonWalk(root){
 const meshes=[]
 root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o)})
 const source=meshes[0]?.skeleton
 const invalid=()=>{throw Error('Select the saved Forma3D body or its original Brandon walk.')}
 if(source?.bones.length!==31||meshes.some(m=>m.skeleton!==source||!m.bindMatrix.equals(new Matrix4())))invalid()
 const names=source.bones.map(b=>(b.userData.name||b.name).replace(/^DEF-/,''))
 const points=new Map(names.map((name,i)=>[name,new Vector3().setFromMatrixPosition(source.boneInverses[i].clone().invert())]))
 root.clear()
 root.animations=[]
 const rig=brandonRig(root,name=>points.get(name)??invalid())
 const spine=['Hips','Spine','Spine','Chest','Chest','Neck','Head']
 const limbs={shoulder:'Shoulder',upper_arm:'UpperArm',forearm:'LowerArm',hand:'Hand',
  thigh:'UpperLeg',shin:'LowerLeg',foot:'Foot',toe:'Toes'}
 const ids=names.map(name=>{
  const [label,side]=name.split('.')
  const target=label==='spine'?spine[Number(side||0)]:(side==='L'?'Left':'Right')+limbs[label]
  const id=rig.bones.findIndex(b=>b.name===target)
  return id<0?invalid():id
 })
 const seen=new Set()
 for(const mesh of meshes){
  const g=mesh.geometry
  if(!seen.has(g)){
   seen.add(g)
   const {skinIndex,skinWeight}=g.attributes
   const index=new Uint16Array(4*skinIndex.count),weight=new Float32Array(index.length)
   for(let i=0;i<skinIndex.count;i++){
    const start=4*i
    let next=start
    for(let k=0;k<4;k++){
     const w=skinWeight.getComponent(i,k)
     if(!w)continue
     const id=ids[skinIndex.getComponent(i,k)]
     let j=start
     while(j<next&&index[j]!==id)j++
     if(j===next)index[next++]=id
     weight[j]+=w
    }
   }
   g.setAttribute('skinIndex',new BufferAttribute(index,4))
   g.setAttribute('skinWeight',new BufferAttribute(weight,4))
  }
  root.add(mesh)
  mesh.position.set(0,0,0)
  mesh.scale.setScalar(1)
  mesh.quaternion.identity()
  mesh.bind(rig,new Matrix4())
  mesh.boundingBox=mesh.boundingSphere=null
 }
 root.updateMatrixWorld(true)
}
