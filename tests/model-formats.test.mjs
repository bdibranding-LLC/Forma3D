import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,Box3,BoxGeometry,Mesh,MeshStandardMaterial,Scene,VectorKeyframeTrack} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {readGLB} from '../src/expandGLB.js'
import {glbToVRM,humanBones,missingBones,restInTPose,vrmToGLB,writeGLB} from '../src/vrm.js'
import {glbToUSDZ,usdToGLB,usdToGroup} from '../src/usd.js'
import {convertModel,converted,storedName} from '../src/modelFormats.js'
import {checkAsset} from '../server/app.mjs'

globalThis.FileReader??=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}

const usda=`#usda 1.0
(
    defaultPrim = "Root"
    metersPerUnit = 1
    upAxis = "Y"
)
def Xform "Root"
{
    def Mesh "Tri"
    {
        int[] faceVertexCounts = [3, 3]
        int[] faceVertexIndices = [0, 1, 2, 0, 2, 3]
        point3f[] points = [(0, 0, 0), (2, 0, 0), (2, 1, 0), (0, 1, 0)]
    }
}
`

function rig(names){
 const nodes=[{name:'Body',mesh:0,skin:0},...names.map(name=>({name}))]
 return {asset:{version:'2.0'},scene:0,scenes:[{nodes:nodes.map((_,i)=>i)}],nodes,meshes:[{primitives:[{attributes:{}}]}],
  skins:[{joints:names.map((_,i)=>i+1)}],animations:[{name:'Walk',channels:[],samplers:[]}]}
}
const sides=parts=>['Left','Right'].flatMap(side=>parts.map(part=>side+part))
const formaBones=['Root','Hips','Spine','Chest','Neck','Head',...sides(['Shoulder','UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot','Toes'])]

test('a USD text file becomes a GLB the server accepts',async()=>{
 const {bytes,missing}=await usdToGLB(new TextEncoder().encode(usda))
 assert.equal(missing,0)
 const {json}=readGLB(bytes)
 assert.equal(json.meshes.length,1)
 const position=json.accessors[json.meshes[0].primitives[0].attributes.POSITION]
 assert.deepEqual(position.max.map(v=>Math.round(v)),[2,1,0])
 checkAsset('glb',Buffer.from(bytes))
})

test('a damaged or empty USD file is refused in plain words',async()=>{
 await assert.rejects(usdToGLB(new TextEncoder().encode('#usda 1.0\ndef Xform "Empty"\n{\n}\n')),/no surfaces/)
})

test('a GLB saved as USDZ opens again at the same size, with its movement',async()=>{
 const scene=new Scene(),box=new Mesh(new BoxGeometry(2,1,.5),new MeshStandardMaterial({color:0x3366cc,roughness:.4}))
 box.name='Crate';box.position.set(0,.5,0);scene.add(box)
 const clip=new AnimationClip('Slide',1,[new VectorKeyframeTrack('Crate.position',[0,1],[0,.5,0,1,.5,0])])
 const glb=new Uint8Array(await new GLTFExporter().parseAsync(scene,{binary:true,animations:[clip]}))
 const usdz=await glbToUSDZ(glb)
 assert.equal(String.fromCharCode(usdz[0],usdz[1]),'PK')
 const {group}=await usdToGroup(usdz)
 group.updateMatrixWorld(true)
 const size=new Box3().setFromObject(group).getSize(box.position.clone())
 assert.deepEqual(size.toArray().map(v=>Math.round(v*100)/100),[2,1,.5])
 assert.equal(group.animations.length,1)
})

test('a rigged body becomes a VRM 1.0 avatar without its animation',()=>{
 const vrm=glbToVRM(writeGLB(rig(formaBones)),{name:' Scout ',author:'Studio'})
 const {json}=readGLB(vrm)
 const avatar=json.extensions.VRMC_vrm
 assert.equal(avatar.specVersion,'1.0')
 assert.deepEqual(avatar.meta,{name:'Scout',authors:['Studio'],licenseUrl:'https://vrm.dev/licenses/1.0/'})
 assert.equal(json.nodes[avatar.humanoid.humanBones.leftUpperArm.node].name,'LeftUpperArm')
 assert.equal(Object.keys(avatar.humanoid.humanBones).length,21)
 assert.ok(!('Root' in avatar.humanoid.humanBones))
 assert.equal(json.animations,undefined)
 assert.ok(json.extensionsUsed.includes('VRMC_vrm'))
 checkAsset('glb',Buffer.from(vrm))
})

test('lowered arms are raised to a T-pose under a turned parent, and nothing else moves',async()=>{
 const {Bone,Vector3}=await import('three')
 const json=rig(formaBones),node=name=>json.nodes.find(n=>n.name===name)
 const link=(a,b)=>{(node(a).children??=[]).push(json.nodes.indexOf(node(b)))}
 node('Chest').rotation=[0,0,Math.sin(.2),Math.cos(.2)];node('Chest').translation=[0,1.3,0]
 for(const [side,x] of [['Left',1],['Right',-1]]){
  link('Chest',side+'Shoulder');link(side+'Shoulder',side+'UpperArm');link(side+'UpperArm',side+'LowerArm');link(side+'LowerArm',side+'Hand')
  node(side+'Shoulder').translation=[x*.1,.1,0];node(side+'UpperArm').translation=[x*.1,0,0]
  node(side+'LowerArm').translation=[x*.15,-.2,.02];node(side+'Hand').translation=[x*.1,-.22,.05]
  // One arm is stored as matrices, the way some exporters write bones.
  if(x<0)for(const part of ['UpperArm','LowerArm']){const n=node(side+part),[a,b,c]=n.translation;delete n.translation;n.matrix=[1,0,0,0,0,1,0,0,0,0,1,0,a,b,c,1]}
 }
 const pose=()=>{
  const bones=json.nodes.map(n=>{const b=new Bone();if(n.matrix){b.matrix.fromArray(n.matrix);b.matrix.decompose(b.position,b.quaternion,b.scale)}else{b.position.fromArray(n.translation??[0,0,0]);b.quaternion.fromArray(n.rotation??[0,0,0,1])}return b})
  json.nodes.forEach((n,i)=>n.children?.forEach(c=>bones[i].add(bones[c])))
  bones[json.nodes.indexOf(node('Chest'))].updateMatrixWorld(true)
  return name=>bones[json.nodes.indexOf(node(name))].getWorldPosition(new Vector3())
 }
 const before=pose()
 restInTPose(json)
 const after=pose()
 for(const [side,x] of [['Left',1],['Right',-1]]){
  const [a,b,c]=['UpperArm','LowerArm','Hand'].map(part=>after(side+part))
  assert.ok(a.distanceTo(before(side+'UpperArm'))<1e-6,'the shoulder joint moved')
  for(const p of [b,c]){assert.ok(Math.abs(p.y-a.y)<1e-6&&Math.abs(p.z-a.z)<1e-6,'an arm is not level')}
  assert.ok(x*(c.x-b.x)>0&&x*(b.x-a.x)>0)
  assert.ok(Math.abs(a.distanceTo(b)-before(side+'UpperArm').distanceTo(before(side+'LowerArm')))<1e-6,'a bone changed length')
 }
})

test('bones named by other tools are recognised, and an incomplete rig is refused',()=>{
 const mixamo=['Hips','Spine','Spine1','Spine2','Neck','Head',...sides(['Arm','ForeArm','Hand','UpLeg','Leg','Foot','ToeBase'])].map(n=>'mixamorig:'+n)
 const bones=humanBones(rig(mixamo))
 assert.deepEqual(missingBones(rig(mixamo)),[])
 assert.ok(bones.chest&&bones.upperChest&&bones.rightLowerLeg&&bones.leftToes)
 const partial=formaBones.filter(name=>name!=='LeftHand')
 assert.deepEqual(missingBones(rig(partial)),['leftHand'])
 assert.throws(()=>glbToVRM(writeGLB(rig(partial)),{name:'A',author:'B'}),/full skeleton/)
 assert.throws(()=>glbToVRM(writeGLB(rig(formaBones)),{name:'A',author:' '}),/author/)
})

test('an old VRM avatar is turned to face forward and a new one is left alone',()=>{
 const old={...rig(formaBones),extensions:{VRM:{exporterVersion:'UniVRM-0.99'}}}
 const {json}=readGLB(vrmToGLB(writeGLB(old)))
 assert.equal(json.scenes[0].nodes.length,1)
 const root=json.nodes[json.scenes[0].nodes[0]]
 assert.deepEqual(root.rotation,[0,1,0,0])
 assert.equal(root.children.length,formaBones.length+1)
 const current=writeGLB({...rig(formaBones),extensions:{VRMC_vrm:{specVersion:'1.0'}}})
 assert.equal(vrmToGLB(current),current)
})

test('files are renamed to GLB only when they are converted',async()=>{
 assert.ok(converted('Chair.USDZ')&&converted('a.vrm')&&!converted('a.glb')&&!converted('a.obj'))
 assert.equal(storedName('My chair.usda'),'My chair.glb')
 const plain=new File(['v 0 0 0'],'a.obj')
 assert.equal(await convertModel(plain),plain)
 const file=await convertModel(new File([usda],'Tri.usda'))
 assert.equal(file.name,'Tri.glb')
 assert.equal(file.missingPictures,0)
 assert.equal(readGLB(await file.arrayBuffer()).json.meshes.length,1)
})
