import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,BufferAttribute,Group,InterleavedBuffer,InterleavedBufferAttribute,Mesh,MeshStandardMaterial,PlaneGeometry} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {retargetMotion} from '../src/retargetMotion.js'

test('one material can combine colored and plain parts without tinting the latter',()=>{
 const group=new Group(),material=new MeshStandardMaterial()
 function part(name,color){
  const mesh=new Mesh(new PlaneGeometry(.02,.03),material)
  mesh.name=name
  if(color)mesh.geometry.setAttribute('color',color)
  group.add(mesh)
 }
 part('Hair')
 assert.equal(rigBody(group).root.getObjectByName('Body').geometry.attributes.color,undefined)
 const interleaved=new InterleavedBuffer(new Uint8Array(16),4)
 for(let i=0;i<4;i++)interleaved.array.set([19,i*80,31,212],i*4)
 part('Hair wisps',new InterleavedBufferAttribute(interleaved,3,1,true))
 part('Hairline',new BufferAttribute(new Float32Array(12).fill(.5),3))
 const {root,bones}=rigBody(group),body=root.getObjectByName('Body')
 const {color,skinIndex,skinWeight}=body.geometry.attributes
 assert.ok(color.normalized&&color.array instanceof Uint8Array)
 assert.equal(color.itemSize,3)
 assert.equal(body.material.length,1)
 assert.equal(body.material[0].vertexColors,true)
 assert.equal(material.vertexColors,false)
 assert.deepEqual([...color.array],[
  ...Array(12).fill(255),0,31,212,80,31,212,160,31,212,240,31,212,...Array(12).fill(128)
 ])
 for(let i=0;i<skinWeight.count;i++){
  assert.equal(body.skeleton.bones[skinIndex.getX(i)],bones.Head)
  assert.equal(skinWeight.getX(i),1)
 }
})

test('saved iris color survives a walking GLB and a facial take with a blink',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings={...bodyDefaults,detail:'game'},model=bodyModel(settings)
 const iris=model.getObjectByName('Left iris')
 iris.material.vertexColors=true
 const rgb=[176,138,201]
 const data=new Uint8Array(iris.geometry.attributes.position.count*3)
 for(let i=0;i<data.length;i+=3)data.set(rgb,i)
 iris.geometry.setAttribute('color',new BufferAttribute(data,3,true))
 const source=await new GLTFExporter().parseAsync(model,{binary:true})
 const walk=await walkingBody(source,settings)
 const file={generatedBy:'local',walkCycle:true,bodySettings:settings}
 const capture={body:false,frames:[null,null,null],duration:1,fps:3,
  face:[{eyeBlinkLeft:0},{eyeBlinkLeft:1},{eyeBlinkLeft:0}]}
 const take=await retargetMotion(walk,file,capture)
 for(const bytes of [walk,take]){
  const {scene,animations}=await new GLTFLoader().parseAsync(bytes,'')
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  mixer.setTime(1/3)
  const sides=new Set()
  scene.traverse(mesh=>{
   if(mesh.material?.name!=='Iris')return
   assert.ok(mesh.isSkinnedMesh&&mesh.material.vertexColors)
   const {index,attributes:{position,color}}=mesh.geometry
   assert.ok(color.normalized&&color.array instanceof Uint8Array)
   for(const i of new Set(index.array)){
    const left=position.getX(i)>0
    sides.add(left)
    const actual=[color.getX(i),color.getY(i),color.getZ(i)].map(v=>Math.round(255*v))
    assert.deepEqual(actual,left?rgb:[255,255,255])
    if(left&&bytes===take)assert.ok(mesh.morphTargetInfluences[mesh.morphTargetDictionary.eyeBlinkLeft]>.99)
   }
  })
  assert.equal(sides.size,2)
 }
})
