import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,AnimationMixer,BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial,PerspectiveCamera,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {bindStudio} from '../src/studioMotion.js'
import {walkingBody} from '../src/riggedBody.js'
import {prepareFace} from '../src/faceMotion.js'
import {frameFace} from '../src/scenePlacement.js'
import {expressionTracks} from '../src/expressionTracks.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {compactFaceTargets,readMotionGLB} from '../src/motionGLB.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 test.after(()=>{delete globalThis.FileReader})
}
const encode=(model,animations=[])=>new GLTFExporter().parseAsync(model,{binary:true,animations})
const decode=bytes=>new GLTFLoader().parseAsync(bytes,'')
const sample={eyeBlinkLeft:1,eyeBlinkRight:0,browInnerUp:.8,jawOpen:.9,mouthSmileLeft:.8,mouthSmileRight:.6}
const neutral=Object.fromEntries(Object.keys(sample).map(name=>[name,0]))
const face=[neutral,sample,neutral]
const capture={body:false,frames:[null,null,null],face,duration:1,fps:3}
const delta=(mesh,key)=>mesh.geometry.morphAttributes.position[mesh.morphTargetDictionary[key]]
function material(root,name){
 let item
 root.traverse(m=>{if(m.material?.name===name)item=m})
 return item
}
function nearest(mesh,x,y,z){
 const p=mesh.geometry.attributes.position
 let best=Infinity,id
 for(let i=0;i<p.count;i++){
  const d=(p.getX(i)-x)**2+(p.getY(i)-y)**2+(p.getZ(i)-z)**2
  if(d<best){best=d;id=i}
 }
 return id
}

test('face close-up follows a placed character without moving as the mouth articulates',()=>{
 const placement=new Group(),camera=new PerspectiveCamera(35,.65)
 const controls={target:new Vector3(),update(){camera.lookAt(this.target);camera.updateMatrixWorld(true)}}
 assert.equal(frameFace(camera,controls,placement),false)
 const {root}=rigBody(bodyModel())
 prepareFace(root,'local')
 placement.add(root)
 placement.scale.setScalar(1.4)
 placement.rotation.y=.7
 placement.position.set(-1,.5,2)
 assert.ok(frameFace(camera,controls,placement))
 const eye=camera.position.clone(),center=controls.target.clone()
 const mouth=root.getObjectByName('OralInterior')
 const tooth=mouth.getVertexPosition(0,new Vector3()).applyMatrix4(mouth.matrixWorld).project(camera)
 assert.ok(Math.abs(tooth.x)<.15&&tooth.y<0&&tooth.y>-.6&&Math.abs(tooth.z)<1)
 assert.ok(camera.getWorldDirection(new Vector3()).dot(new Vector3(0,0,-1).applyQuaternion(placement.quaternion))>.99)
 for(const k of ['jawOpen','tongueUp','tongueOut'])mouth.morphTargetInfluences[mouth.morphTargetDictionary[k]]=1
 assert.ok(frameFace(camera,controls,placement))
 assert.deepEqual(camera.position,eye)
 assert.deepEqual(controls.target,center)
})

test('the local head keeps its bind pose and skin, with independent eyes, brows, jaw and lip corners',()=>{
 const {root}=rigBody(bodyModel())
 const original=root.getObjectByName('Body'),skeleton=original.skeleton
 const triangles=original.geometry.index.count
 const meshes=prepareFace(root,'local')
 let indices=0
 root.traverse(m=>{
  if(!m.isMesh)return
  if(!m.name.startsWith('Oral'))indices+=m.geometry.index.count
  assert.equal(m.skeleton,skeleton)
 })
 assert.equal(indices,triangles)
 assert.equal(meshes.filter(m=>!m.name.startsWith('Oral')).length,7)
 assert.ok(root.getObjectByName('OralInterior').geometry.index.count>0)
 assert.equal(new Set(meshes.map(m=>m.name)).size,meshes.length)
 for(const m of meshes){
  assert.ok(m.morphTargetInfluences.every(x=>x===0))
  assert.ok(m.geometry.morphTargetsRelative)
  for(const attr of m.geometry.morphAttributes.position){
   assert.ok(attr.array.every(v=>Number.isFinite(v)&&Math.abs(v)<.031))
  }
 }
 const lips=material(root,'Lips'),skin=material(root,'Skin'),pupil=material(root,'Pupil')
 assert.equal(skin.geometry.morphAttributes.normal.length,skin.geometry.morphAttributes.position.length)
 const normals=skin.geometry.morphAttributes.normal[skin.morphTargetDictionary.mouthSmileLeft]
 assert.ok(normals.array.some(v=>Math.abs(v)>.02))
 assert.ok(normals.array.every(Number.isFinite))
 const left=nearest(lips,.024,1.594,.09),right=nearest(lips,-.024,1.594,.09)
 assert.ok(delta(lips,'mouthSmileLeft').getY(left)>.008)
 assert.equal(delta(lips,'mouthSmileLeft').getY(right),0)
 assert.ok(delta(lips,'mouthFrownLeft').getY(left)<-.005)
 assert.ok(delta(lips,'mouthPucker').getX(left)<0)
 assert.ok(delta(lips,'jawOpen').getY(nearest(lips,0,1.586,.10))<-.018)
 assert.equal(delta(lips,'jawOpen').getY(nearest(lips,0,1.596,.10)),0)
 assert.ok(delta(skin,'jawOpen').getY(nearest(skin,0,1.56,.092))<-.018)
 const blink=delta(pupil,'eyeBlinkLeft')
 assert.ok(blink.getZ(nearest(pupil,.032,1.66,.08))<-.004)
 assert.equal(blink.getZ(nearest(pupil,-.032,1.66,.08)),0)
 const brow=material(root,'Brows')
 assert.ok(delta(brow,'browInnerUp').getY(nearest(brow,.016,1.678,.095))>.005)
 assert.equal(material(root,'Jersey').morphTargetInfluences,undefined)
})

test('local bodies and saved walks retain facial animation through GLB reload, including short and tall actors',async()=>{
 for(const [height,walkCycle] of [[1.51,false],[2.07,true]]){
  const bodySettings={height,shoulders:.94,build:1.1}
  const base=await encode(bodyModel(bodySettings))
  const original=walkCycle?await walkingBody(base,bodySettings):base
  const bytes=await retargetMotion(original,{bodySettings,generatedBy:'local',walkCycle},capture)
  // A walk's 20 primitives originally share body-sized attributes. Expanding
  // them per target would balloon a single take by hundreds of megabytes.
  assert.ok(bytes.byteLength<16*1024*1024)
  const {scene,animations}=await decode(bytes)
  assert.equal(animations.length,1)
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  const lips=material(scene,'Lips'),scale=height/1.78
  assert.equal(lips.geometry.morphAttributes.normal.length,lips.geometry.morphAttributes.position.length)
  const bottom=nearest(lips,0,1.586*scale,.1*scale)
  const y=t=>{
   mixer.setTime(t)
   scene.updateMatrixWorld(true)
   return lips.getVertexPosition(bottom,new Vector3()).y
  }
  const initial=y(0)
  const interior=scene.getObjectByName('OralInterior')
  const skin=scene.getObjectByName('Body_Face')
  assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.lipAperture],0)
  assert.ok(initial-y(1/3)>.016*scale)
  assert.ok(interior.morphTargetInfluences[interior.morphTargetDictionary.jawOpen]>.89)
  assert.ok(skin.morphTargetInfluences[skin.morphTargetDictionary.lipAperture]>.99)
  const pupil=material(scene,'Pupil')
  assert.ok(pupil.morphTargetInfluences[pupil.morphTargetDictionary.eyeBlinkLeft]>.99999)
  assert.equal(pupil.morphTargetInfluences[pupil.morphTargetDictionary.eyeBlinkRight],0)
  assert.ok(Math.abs(y(2/3)-initial)<1e-6)
 }
})

test('Studio skin and facial hair follow the same jaw while the eyes stay seated and lashes follow the lids',async()=>{
 const models=new Group()
 const add=(name,point)=>{
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute([...point,.03,1.55,.09,.03,1.66,.11],3))
  g.setIndex([0,1,2])
  const mesh=new Mesh(g,new MeshStandardMaterial())
  mesh.name=name
  models.add(mesh)
 }
 for(const name of ['Head','Beard','BeardUndercoat','BeardFibers'])add(name,[0,1.55,.11])
 add('Mouth',[.012,1.58,.10])
 add('Upper lashes',[.031,1.654,.107])
 add('Eye_L',[.031,1.65,.1])
 add('Arms',[.25,1.37,0])
 const project={source:'brandon',pose:'a',sculpt:{headHeight:18,neckLength:35,lipWidth:14}}
 const root=bindStudio(project,models)
 prepareFace(root,'studio',project)
 const head=delta(root.getObjectByName('Studio_Head'),'jawOpen')
 assert.ok(head.getY(0)<-.018)
 for(const name of ['Beard','BeardUndercoat','BeardFibers'])
  assert.equal(delta(root.getObjectByName('Studio_'+name),'jawOpen').getY(0),head.getY(0))
 assert.equal(root.getObjectByName('Studio_Eye_L').morphTargetInfluences,undefined)
 const lashes=root.getObjectByName('Studio_Upper_lashes')
 assert.ok(delta(lashes,'eyeBlinkLeft').getY(0)<-.004)
 const tracks=expressionTracks(root,face,new Float32Array([0,.4,.8,1]))
 const clip=new AnimationClip('Video motion',1,tracks)
 const {scene,animations}=await decode(await encode(root,[clip]))
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 mixer.setTime(.4)
 const beard=scene.getObjectByName('Studio_Beard')
 assert.ok(beard.morphTargetInfluences[beard.morphTargetDictionary.jawOpen]>.89)
})

test('sparse Studio export preserves normals, skin, dense targets and all animated weights',async()=>{
 const {root}=rigBody(bodyModel())
 prepareFace(root,'local')
 const times=Float32Array.from([0,.4,.8,1])
 const clip=new AnimationClip('Video motion',1,expressionTracks(root,face,times))
 const dense=await encode(root,[clip]),packed=compactFaceTargets(dense)
 assert.ok(packed.byteLength<dense.byteLength*.8)
 const {json}=readMotionGLB(packed)
 assert.ok(json.accessors.some(a=>a.sparse))
 assert.ok(json.bufferViews.every(v=>v.byteOffset%4===0))
 const {scene,animations}=await decode(packed)
 const baseline=await decode(dense)
 assert.equal(animations[0].tracks.length,clip.tracks.length)
 for(const track of animations[0].tracks){
  const name=track.name.split('.')[0]
  const original=baseline.scene.getObjectByName(name),copy=scene.getObjectByName(name)
  const expected=baseline.animations[0].tracks.find(t=>t.name===track.name)
  assert.deepEqual(track.values,expected.values)
  assert.deepEqual(copy.geometry.attributes.skinWeight.array,original.geometry.attributes.skinWeight.array)
  for(const [kind,attrs] of Object.entries(original.geometry.morphAttributes)){
   for(const [i,attr] of attrs.entries()){
    const actual=copy.geometry.morphAttributes[kind][i]
    assert.equal(actual.count,attr.count)
    assert.ok(attr.array.every((value,k)=>value===actual.array[k]),attr.name)
   }
  }
 }
})

test('another take on a reimported Forma rig still opens the mouth behind the lips',async()=>{
 const original=await encode(bodyModel())
 const animated=await retargetMotion(original,{generatedBy:'local',bodySettings:{}},capture)
 const replaced=await retargetMotion(animated,{},{
  ...capture,face:[{}, {jawOpen:.6}, {}]
 })
 const {scene,animations}=await decode(replaced)
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 const skin=scene.getObjectByName('Body_Face')
 const aperture=skin.morphTargetDictionary.lipAperture
 mixer.setTime(1/3)
 assert.ok(skin.morphTargetInfluences[aperture]>.99)
 mixer.setTime(2/3)
 assert.ok(skin.morphTargetInfluences[aperture]<.01)
})
