import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,Box3,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel,bodyTriangles} from '../src/bodyModel.js'
import {bodyChoices,bodyDefaults} from '../src/bodyOptions.js'
import {newAssembly,attachGenerated,walkingProject} from '../src/generatedModel.js'
import {setPart} from '../src/model.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {prepareFingers} from '../src/fingerMotion.js'

const ranger={...bodyDefaults,head:'tapered',hair:'curls',outfit:'jacket'}
const bounds=m=>new Box3().setFromObject(m,true)

test('Game detail reduces geometry while keeping the same parts, colors, dimensions and grounded feet',()=>{
 assert.equal(bodyDefaults.detail,'detailed')
 assert.equal(bodyTriangles(bodyModel(ranger)),208980)
 assert.throws(()=>bodyModel({detail:'unknown'}),/style/)
 const styles=Object.keys(bodyChoices.outfit),heads=Object.keys(bodyChoices.head)
 for(const [i,hair] of Object.keys(bodyChoices.hair).entries()){
  const settings={hair,head:heads[i%4],outfit:styles[i%4],height:i%2?2.1:1.5,shoulders:i%2?1.2:.8,build:i%2 ? .8 : 1.2}
  const full=bodyModel(settings),game=bodyModel({...settings,detail:'game'})
  assert.ok(bodyTriangles(game)<65000)
  assert.ok(bodyTriangles(game)<.33*bodyTriangles(full))
  const a=bounds(game),b=bounds(full)
  assert.equal(a.min.y,0)
  assert.ok(a.min.distanceTo(b.min)<.002&&a.max.distanceTo(b.max)<.002)
  assert.deepEqual(game.children.map(o=>o.name),full.children.map(o=>o.name))
  for(const [i,mesh] of game.children.entries()){
   const {geometry,material}=mesh
   assert.equal(material.name,full.children[i].material.name)
   assert.ok(material.color.equals(full.children[i].material.color))
   assert.ok(geometry.attributes.position.array.every(Number.isFinite))
   assert.ok(geometry.attributes.normal.array.every(Number.isFinite))
   assert.ok(geometry.index.array.every(n=>n<geometry.attributes.position.count))
  }
 }
})

test('switching to a game body retains a recoverable detailed copy and normalized rig weights',()=>{
 const asset=()=>({key:crypto.randomUUID()+'.glb',size:32000})
 const first={stage:3,provider:'local',asset:asset(),bodySettings:ranger}
 const p=newAssembly([],first)
 const settings={...p.files[0].bodySettings,detail:'game'}
 const second={...first,asset:asset(),bodySettings:settings}
 const updated=JSON.parse(JSON.stringify({...p,...attachGenerated(p,second)}))
 assert.equal(p.files[0].enabled,true)
 assert.match(updated.files[1].name,/ game /)
 assert.deepEqual(updated.files.map(o=>[o.key,o.enabled,o.bodySettings.detail]),
  [[first.asset.key,false,'detailed'],[second.asset.key,true,'game']])
 const restored=setPart(updated,{...updated.files[0],enabled:true})
 assert.deepEqual(restored.map(f=>f.enabled),[true,false])
 assert.deepEqual(setPart({...updated,files:restored},{...restored[1],enabled:true}),updated.files)
 const game=bodyModel(settings)
 const {root}=rigBody(game,settings)
 const mesh=root.getObjectByName('Body')
 assert.equal(mesh.skeleton.bones.length,52)
 assert.equal(mesh.geometry.index.count/3,bodyTriangles(game))
 const {skinIndex,skinWeight}=mesh.geometry.attributes
 assert.ok(skinIndex.array.every(index=>index<52))
 for(let i=0;i<skinWeight.count;i++){
  const sum=skinWeight.getX(i)+skinWeight.getY(i)+skinWeight.getZ(i)+skinWeight.getW(i)
  assert.ok(Math.abs(sum-1)<1e-5)
 }
 prepareFingers(root,'local',settings)
 const driven=new Set()
 for(let i=0;i<skinIndex.count;i++)if(skinIndex.getX(i)>=22)driven.add(skinIndex.getX(i))
 assert.equal(driven.size,30)
})

test('Game Ranger keeps the measured triangle count, walk timing and face controls through GLB export',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings={...ranger,detail:'game'}
 const model=bodyModel(settings)
 const asset=bytes=>({key:crypto.randomUUID()+'.glb',size:bytes.byteLength})
 const original=await new GLTFExporter().parseAsync(model,{binary:true})
 const actor=newAssembly([],{provider:'local',stage:3,bodySettings:settings,asset:asset(original)})
 const data=await walkingBody(original,settings)
 const file=walkingProject([actor],actor,actor.files[0],asset(data)).files[0]
 assert.deepEqual(file.bodySettings,settings)
 const {scene,animations}=await new GLTFLoader().parseAsync(data,'')
 assert.equal(bodyTriangles(scene),bodyTriangles(model))
 assert.equal(animations.length,1)
 assert.ok(Math.abs(animations[0].duration-1.1)<1e-6)
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 const stride=t=>{
  mixer.setTime(t)
  const foot=side=>scene.getObjectByName(side+'Foot').getWorldPosition(new Vector3()).z
  return foot('Left')-foot('Right')
 }
 assert.ok(stride(0)>.3&&stride(.55)<-.3)
 assert.ok(Math.abs(stride(1.1)-stride(0))<.0001)
 const neutral={jawOpen:0,eyeBlinkLeft:0}
 const capture={body:false,frames:[null,null,null],duration:1,fps:3,
  face:[neutral,{jawOpen:.9,eyeBlinkLeft:1},neutral]}
 const take=await retargetMotion(data,file,capture)
 const animated=await new GLTFLoader().parseAsync(take,'')
 const motion=new AnimationMixer(animated.scene)
 motion.clipAction(animated.animations[0]).play()
 motion.setTime(1/3)
 assert.ok(animated.scene.getObjectByName('OralRim'))
 const mouth=animated.scene.getObjectByName('OralInterior')
 assert.ok(mouth.morphTargetInfluences[mouth.morphTargetDictionary.jawOpen]>.89)
 const eye=animated.scene.getObjectByProperty('isSkinnedMesh',true).parent.children.find(o=>o.material?.name==='Pupil')
 assert.ok(eye.morphTargetInfluences[eye.morphTargetDictionary.eyeBlinkLeft]>.99)
})
