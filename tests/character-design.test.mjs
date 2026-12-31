import test from 'node:test'
import assert from 'node:assert/strict'
import * as T from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {OBJExporter} from 'three/addons/exporters/OBJExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {fitLikeness,likenessRecord} from '../src/likeness.js'
import {createHumanoidRig,initialGuides,rigGLB,readHumanoid,testRigPose,attachRig} from '../src/humanoidRig.js'
import {inspectMotionRig} from '../src/retargetMotion.js'
import {designDefaults} from '../src/garmentOptions.js'
import {applyGarmentDesign,checkGarmentClipping,garmentGLB} from '../src/garmentDesign.js'
import {portableContent} from '../src/portableProject.js'
import {character} from '../src/model.js'
import {wardrobeItem,applyItem} from '../src/wardrobe.js'

function fileReader(t){
 if(globalThis.FileReader)return
 globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 t.after(()=>{delete globalThis.FileReader})
}
const file=(kind,extra={})=>({kind,type:'glb',key:crypto.randomUUID()+'.glb',enabled:true,
 stage:3,name:kind+'.glb',position:[0,0,0],rotation:[0,0,0],scale:1,...extra})
const design={...designDefaults,layer:'outer',length:1.13,fit:1.06,fabric:'satin',roughness:.29}
function photo(side=0){
 const points=[]
 for(const [id,x,y] of [[10,0,0],[152,0,1],[234,-.42,.48],[454,.42,.48],[172,-.36,.7],
  [397,.36,.7],[176,-.21,.86],[400,.21,.86],[1,.28*side,.54],[168,.09*side,.35],[9,.12*side,.27],
  [0,.1*side,.73],[199,.1*side,.92]])points[id]={x:.5+x*.8,y:.1+y*.8}
 return {points,width:900,height:900}
}
test('front and side fits normalize scale and mirror direction and reject swapped views',()=>{
 const result=fitLikeness(photo(),photo(1))
 assert.deepEqual(result,fitLikeness(photo(),photo(-1)))
 assert.ok(result.jaw>0&&result.nose>0&&result.chin>0&&result.cheeks>0)
 const crop=photo()
 crop.width*=2
 crop.points.forEach(p=>p.x/=2)
 assert.deepEqual(result,fitLikeness(crop,photo(1)))
 assert.equal(fitLikeness(crop).nose,0)
 assert.throws(()=>fitLikeness(photo(1)),/front/)
 assert.throws(()=>fitLikeness(photo(),photo()),/side/)
 assert.throws(()=>likenessRecord({jaw:NaN}),/proportions/)
})
test('a front-only refit updates widths and keeps depth until a side photo is supplied',()=>{
 const depth={nose:-.48,chin:.29,forehead:-.62}
 const previous=Object.freeze({jaw:-.9,cheeks:-.8,chinWidth:-.7,...depth,points:['private']})
 const front=fitLikeness(photo())
 const refit=fitLikeness(photo(),null,previous)
 assert.deepEqual(refit,{...front,...depth})
 assert.deepEqual(fitLikeness(photo(),undefined,{chin:.29}),{...front,chin:.29})
 const both=fitLikeness(photo(),photo(1),refit)
 assert.deepEqual(both,fitLikeness(photo(),photo(1)))
 assert.deepEqual(fitLikeness(photo(),null,both),both)
 assert.throws(()=>fitLikeness(photo(),photo(),refit),/side/)
})
test('portrait fit changes neutral geometry and follows the skin to the rig and portable project',()=>{
 const likeness=fitLikeness(photo(),photo(1))
 const plain={...bodyDefaults,detail:'portrait',hair:'bald'},settings={...plain,likeness,design}
 const model=bodyModel(settings),head=model.getObjectByName('Head sculpt')
 const base=bodyModel(plain),old=base.getObjectByName('Head sculpt')
 assert.ok(new T.Box3().setFromObject(head).max.z>new T.Box3().setFromObject(old).max.z)
 assert.ok(model.getObjectByName('Undershirt'))
 assert.equal(model.getObjectByName('Performance tee').material.roughness,design.roughness)
 assert.ok(new T.Box3().setFromObject(model.getObjectByName('Performance tee')).min.y<
  new T.Box3().setFromObject(base.getObjectByName('Performance tee')).min.y)
 const bound=rigBody(model,settings).root.getObjectByName('Body')
 const xyz=head.geometry.attributes.position.array
 assert.deepEqual(bound.geometry.attributes.position.array.slice(0,xyz.length),xyz)
 const p={...character('Portrait'),files:[file('Body',{bodySettings:{...settings,likeness:{...likeness,points:['private']}}})]}
 assert.deepEqual(portableContent(p).project.files[0].bodySettings,settings)
 p.files[0].bodySettings.likeness.jaw=123
 assert.throws(()=>portableContent(p),/proportions/)
})
const box=(x,y,z,w,h,d)=>{
 const m=new T.Mesh(new T.BoxGeometry(w,h,d,3,3,3),new T.MeshStandardMaterial())
 m.position.set(x,y,z)
 return m
}
function humanoid(){
 const source=new T.Group()
 source.add(box(0,1.2,0,.4,.65,.24),box(0,1.65,0,.18,.25,.17),
  ...[-1,1].flatMap(side=>[box(side*.53,1.43,0,.66,.12,.12),box(side*.12,.46,0,.13,.92,.16)]))
 source.scale.setScalar(100)
 source.position.set(54,31,33)
 source.updateMatrixWorld(true)
 return source
}
test('guided skeleton bakes transforms, weights every vertex and deforms the model without changing imported data',()=>{
 const source=humanoid(),before=source.children[2].geometry.attributes.position.array.slice()
 const rig=createHumanoidRig(source,{height:192,wrist:80,knee:24})
 const {root,bones,skeleton}=rig
 assert.equal(skeleton.bones.length,22)
 assert.ok(Math.abs(bones.LeftLowerLeg.getWorldPosition(new T.Vector3()).y-1.92*.24)<1e-6)
 assert.ok(Math.abs(new T.Box3().setFromObject(root,true).max.y-1.92)<1e-5)
 root.traverse(o=>{
  if(!o.isMesh)return
  const {skinIndex,skinWeight}=o.geometry.attributes
  assert.ok(skinIndex.array.every(n=>n<22))
  for(let i=0;i<skinWeight.count;i++){
   const w=new T.Vector4().fromBufferAttribute(skinWeight,i)
   assert.ok(Math.abs(w.x+w.y+w.z+w.w-1)<1e-6)
  }
 })
 const arm=root.children[3],p=arm.getVertexPosition(0,new T.Vector3())
 testRigPose(rig,true)
 assert.ok(arm.getVertexPosition(0,new T.Vector3()).distanceTo(p)>.01)
 testRigPose(rig,false)
 assert.ok(arm.getVertexPosition(0,new T.Vector3()).distanceTo(p)<1e-6)
 assert.deepEqual(source.children[2].geometry.attributes.position.array,before)
 assert.equal(source.children[2].geometry.attributes.skinIndex,undefined)
 assert.throws(()=>createHumanoidRig(root),/static mesh/)
 assert.throws(()=>createHumanoidRig(source,{knee:100}),/guides/)
 rig.dispose()
})
test('a dense, fused mitt is not split into fake finger chains by nearest-distance fitting',()=>{
 const source=humanoid()
 for(const [sign,i] of [[-1,2],[1,4]]){
  const arm=source.children[i]
  arm.scale.x=.79
  arm.position.x=sign*.46
  const glove=new T.Mesh(new T.SphereGeometry(1,32,32),arm.material)
  glove.scale.set(.108,.029,.052)
  glove.position.set(.78*sign,1.43,0)
  source.add(glove)
 }
 const result=createHumanoidRig(source)
 assert.equal(result.skeleton.bones.length,22)
 result.dispose()
})
test('Auto-rig detects T pose, keeps box hands by default and can build weighted pairs on a copy',async t=>{
 fileReader(t)
 const source=humanoid(),original=source.children[2].geometry.attributes.position.array.slice()
 const guides=initialGuides(source)
 assert.equal(guides.wrist,81)
 assert.equal(guides.reach,82)
 const plain=createHumanoidRig(source)
 assert.equal(plain.skeleton.bones.length,22)
 plain.dispose()
 assert.throws(()=>createHumanoidRig(source,{...guides,newHands:true,handSize:-1}),/hand size/)
 const obj=new TextEncoder().encode(new OBJExporter().parse(source)).buffer
 for(const model of [source,await readHumanoid(obj,'obj')]){
  const rig=createHumanoidRig(model,{...guides,newHands:true,handSize:93,handColor:'#a96953'})
  assert.equal(rig.skeleton.bones.length,52)
  const skin=rig.root.getObjectByName('Fitted hands'),nails=rig.root.getObjectByName('Fitted nails')
  assert.ok(skin.isSkinnedMesh&&nails.isSkinnedMesh)
  const used=new Set()
  for(const node of rig.root.children.filter(n=>n.isMesh)){
   const {position,skinIndex,skinWeight}=node.geometry.attributes
   assert.equal(position.count,skinIndex.count)
   if(node.geometry.index)assert.ok(node.geometry.index.array.every(id=>id<position.count))
   for(let i=0;i<position.count;i++){
    let sum=0
    for(let j=0;j<4;j++){
     const w=skinWeight.getComponent(i,j),id=skinIndex.getComponent(i,j)
     assert.ok(id<52&&w>=0)
     if(id>=22&&w>.5)used.add(id)
     sum+=w
    }
    assert.ok(Math.abs(sum-1)<1e-5)
   }
  }
  assert.equal(used.size,30)
  rig.dispose()
  const bytes=await rigGLB(model,{...guides,newHands:true})
  assert.deepEqual(inspectMotionRig(bytes,{}).handSides,['Left','Right'])
  const {scene}=await new GLTFLoader().parseAsync(bytes,'')
  assert.equal(scene.getObjectByName('Fitted_hands').skeleton.bones.length,52)
 }
 assert.deepEqual(source.children[2].geometry.attributes.position.array,original)
 assert.equal(source.children[2].geometry.attributes.skinIndex,undefined)
})
test('OBJ and GLB bind to a motion-ready GLB, preserving the disabled source and unrelated pieces',async t=>{
 fileReader(t)
 const fixture=humanoid()
 const glb=await new GLTFExporter().parseAsync(fixture,{binary:true})
 const obj=new TextEncoder().encode(new OBJExporter().parse(fixture)).buffer
 for(const [type,bytes] of [['glb',glb],['obj',obj]]){
  const source=await readHumanoid(bytes,type)
  const output=await rigGLB(source,{wrist:80})
  assert.equal(inspectMotionRig(output,{}).body,true)
  const {scene}=await new GLTFLoader().parseAsync(output,'')
  assert.equal(scene.getObjectByProperty('isSkinnedMesh',true).skeleton.bones.length,22)
 }
 const original=file('Body'),top=file('Top')
 const p={...character('Rig'),files:[original,top]}
 const saved={...p,...attachRig(p,original,{key:crypto.randomUUID()+'.glb',size:8900})}
 assert.deepEqual(saved.files.map(f=>f.enabled),[false,true,true])
 assert.ok(original.enabled)
 assert.equal(portableContent(saved).project.files.find(f=>f.kind==='Body').autoRig,true)
})
test('garment designer holds the top edge, never compounds and restores source and pose buffers',()=>{
 const shirt=new T.Group(),mesh=box(0,1,0,.32,.5,.22)
 shirt.add(mesh)
 const pos=mesh.geometry.attributes.position,source=pos.array.slice()
 const before=new T.Box3().setFromObject(shirt)
 applyGarmentDesign(shirt,{design})
 const after=new T.Box3().setFromObject(shirt)
 assert.ok(Math.abs(before.max.y-after.max.y)<1e-5&&after.min.y<before.min.y)
 assert.ok(after.max.x>before.max.x)
 assert.equal(mesh.material.roughness,.29)
 const changed=pos.array.slice()
 applyGarmentDesign(shirt,{design:{...design,roughness:.65}})
 assert.deepEqual(pos.array,changed)
 applyGarmentDesign(shirt,{})
 assert.deepEqual(pos.array,source)
 assert.equal(mesh.material.roughness,1)
 applyGarmentDesign(shirt,{design})
 pos.array.set(source.map(x=>x*1.1));pos.needsUpdate=true
 const pose=pos.array.slice()
 applyGarmentDesign(shirt,{design})
 applyGarmentDesign(shirt,{})
 assert.deepEqual(pos.array,pose)
})
test('pose scan uses world-space visible surfaces and garment GLB preserves the visible designed piece',async t=>{
 fileReader(t)
 const body=box(0,1,0,.4,.65,.24),shirt=new T.Group(),mesh=box(0,1,0,.32,.5,.22)
 const hidden=box(4,0,0,1,1,1)
 hidden.material.visible=false
 shirt.add(mesh,hidden)
 const report=checkGarmentClipping(shirt,[body])
 assert.ok(report.intersections>0&&report.intersections===report.sampled)
 body.position.x=1
 assert.equal(checkGarmentClipping(shirt,[body]).intersections,0)
 shirt.remove(hidden)
 applyGarmentDesign(shirt,{design})
 shirt.add(hidden)
 const bytes=await garmentGLB(shirt)
 const {scene}=await new GLTFLoader().parseAsync(bytes,'')
 assert.equal(scene.children.length,1)
 assert.ok(Math.abs(scene.getObjectByProperty('isMesh',true).material.roughness-design.roughness)<1e-6)
 assert.ok(new T.Box3().setFromObject(scene).max.x<.2)
 const top=file('Top',{design})
 const p={...character('Garment'),files:[top]},look=wardrobeItem(p,'Custom')
 assert.deepEqual(applyItem({...p,files:[]},look).files[0].design,design)
 assert.deepEqual(portableContent(p).project.files[0].design,design)
 top.design={...design,fabric:'unlisted'}
 assert.throws(()=>portableContent(p),/clothing/)
})
