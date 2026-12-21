import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {Group,Quaternion,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {walkClip} from '../src/bodyWalk.js'
import {environmentProject} from '../src/environmentModel.js'
import {character} from '../src/model.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'
import {objectProject} from '../src/objectModel.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {addInstance,duplicateInstance,sceneProject} from '../src/sceneModel.js'
import {animatedCopy} from '../src/sceneMotion.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {bindWorkspace} from '../src/workspaceSession.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}
const revision=crypto.randomUUID()
const model=(kind='Body',type='glb')=>({name:kind+'.'+type,kind,key:crypto.randomUUID()+'.'+type,type,enabled:true})
function add(scene,source,position){
 Object.assign(scene,addInstance(scene,source,position))
 return scene.instances.at(-1)
}
async function unpack({blob,manifest}){
 assert.equal(blob.type,'application/zip')
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 assert.equal(strFromU8(files['Scene.forma.json']),JSON.stringify(manifest,null,2)+'\n')
 assert.equal(Object.keys(files).length,manifest.assets.length+2)
 assert.match(strFromU8(files['README.txt']),/centimetres|cm/)
 assert.equal(manifest.schema,'forma3d/scene/1')
 assert.equal(manifest.source.revision,revision)
 const models=new Map()
 for(const asset of manifest.assets){
  assert.match(asset.file,/^(Assets|Characters)\/[a-z]+-[a-f0-9]+\.glb$/)
  const bytes=files[asset.file]
  assert.equal(bytes.length,asset.bytes)
  assert.equal(createHash('sha256').update(bytes).digest('hex'),asset.sha256)
  const parsed=readMotionGLB(bytes.buffer)
  const loaded=await new GLTFLoader().parseAsync(bytes.buffer,'')
  assert.ok(loaded.scene.getObjectByProperty('isMesh',true))
  assert.equal(loaded.animations.length,asset.animations.length)
  models.set(asset.id,{...loaded,...parsed})
 }
 for(const item of manifest.instances)
  for(const part of item.components)assert.ok(models.has(part.assetId))
 return models
}

test('packages visible room, terrain and distinct edited Scout variants with reusable IDs and GLB pivots',async()=>{
 const scene=sceneProject('Workshop'),prop=objectProject('Scout'),room=environmentProject('Room')
 scene.notes={0:'PRIVATE'};scene.lighting={preset:'daylight',exposure:1,apiKey:'PRIVATE'}
 prop.files=[{...model('Prop'),objectEdits:{spin:'y',pivot:[.5,1,0]},job:'PRIVATE'}]
 const first=add(scene,prop,[1,2,3])
 first.rotation=[0,90,0];first.scale=2
 Object.assign(scene,duplicateInstance(scene,first.id))
 prop.files[0].objectEdits.color='#ab4444'
 add(scene,prop)
 Object.assign(room.environment,{doorLeaf:true,doorAngle:45})
 add(scene,room)
 add(scene,environmentProject('Pine clearing','terrain'))
 add(scene,character('PRIVATE','brandon')).enabled=false
 const before=structuredClone(scene),loads=[]
 const source=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const models={async loadModel(key,signal,pose,lip,onParser){
  loads.push(key)
  const gltf=await new GLTFLoader().parseAsync(source.buffer.slice(source.byteOffset,source.byteOffset+source.length),'')
  onParser(gltf.parser)
  return new Group().add(gltf.scene)
 },disposeModel(){}}
 const result=await buildScenePackage(scene,{revision,models})
 const opened=await unpack(result)
 const {assets,instances}=result.manifest
 assert.deepEqual(scene,before)
 assert.equal(instances.length,5)
 assert.equal(instances[0].id,first.id)
 assert.equal(instances[0].sourceId,instances[2].sourceId)
 assert.deepEqual(instances[0].components[0].unrealWorld.position,[300,-100,200])
 assert.equal(instances[0].components[0].assetId,instances[1].components[0].assetId)
 assert.notEqual(instances[0].components[0].assetId,instances[2].components[0].assetId)
 assert.deepEqual(loads,Array(2).fill(prop.files[0].key))
 assert.deepEqual(assets.map(a=>a.kind),['prop','prop','room','terrain'])
 assert.equal(assets[0].animations[0].duration,6)
 const propMeta=opened.get(assets[0].id).json.scenes[0].extras.forma3d
 assert.deepEqual(propMeta.parts[0].pivot,[.5,1,0])
 assert.equal(propMeta.profile,'unreal')
 assert.equal(opened.get(assets[2].id).scene.getObjectByName('Door').children.length,2)
 assert.ok(opened.get(assets[3].id).scene.getObjectByName('Ground'))
 assert.doesNotMatch(JSON.stringify(result.manifest),/PRIVATE/)
 assert.ok(!JSON.stringify(result.manifest).includes(prop.files[0].key))
 assert.deepEqual((await buildScenePackage(scene,{revision,models})).manifest,result.manifest)
})

test('retains only active walk and video GLBs, with facial controls, exact rig buffers and composed Unreal placements',async()=>{
 const bodySettings={...bodyDefaults,detail:'game'}
 const {root,bones}=rigBody(bodyModel(bodySettings),bodySettings)
 root.userData.private='PRIVATE'
 const walk=await new GLTFExporter().parseAsync(root,{binary:true,animations:[walkClip(bones,bodySettings.height)]})
 const body={...model(),walkCycle:true,generatedBy:'local',bodySettings,position:[0,0,1],rotation:[90,0,0],scale:.5}
 const scene=sceneProject('Actors'),actor=character('Walker')
 actor.files=[body]
 const placed=add(scene,actor,[1,2,3])
 placed.rotation=[0,90,0];placed.scale=2
 const take=model()
 const capture={body:false,frames:[null,null,null],duration:.25,fps:12,coverage:{face:3},
  face:[{jawOpen:0},{jawOpen:.85},{jawOpen:0}]}
 let bindings
 const motion=await retargetMotion(walk,body,capture,value=>{bindings=value})
 Object.assign(placed,animatedCopy(placed,take,capture,bindings))
 placed.motion.original.files.push({...model(),name:'PRIVATE.glb'})
 placed.motion.original.notes={0:'PRIVATE'}
 add(scene,actor)
 const loaded=[]
 const result=await buildScenePackage(scene,{revision,read:async key=>{
  loaded.push(key)
  return key===take.key?motion:walk
 }})
 const opened=await unpack(result)
 const {assets,instances}=result.manifest
 assert.deepEqual(loaded,[take.key,body.key])
 assert.deepEqual(assets.map(a=>a.kind),['take','walk'])
 assert.ok(assets.every(a=>a.rigged&&a.animations.length===1))
 const packaged=opened.get(assets[0].id)
 assert.deepEqual(packaged.bin,readMotionGLB(motion).bin)
 assert.ok(packaged.animations[0].tracks.some(track=>track.name.endsWith('.morphTargetInfluences')))
 assert.doesNotMatch(JSON.stringify([result.manifest,...[...opened.values()].map(x=>x.json)]),/PRIVATE/)
 const component=instances[0].components[0],world=component.unrealWorld
 assert.equal(component.captureFps,12)
 assert.deepEqual(component.position,body.position)
 assert.equal(world.scale,1)
 assert.ok(new Vector3(...world.position).distanceTo(new Vector3(300,-300,200))<1e-6)
 const forward=new Vector3(1,0,0).applyQuaternion(new Quaternion(...world.quaternion))
 assert.ok(forward.distanceTo(new Vector3(0,0,-1))<1e-6)
})

test('character attachments retain separate local transforms and OBJ geometry',async()=>{
 const scene=sceneProject('Gear'),actor=character('Runner')
 actor.files=[{...model('Top','obj'),position:[0,1,0]},{...model('Footwear','obj'),scale:1.5}]
 add(scene,actor)
 let disposed=0
 const models={
  async loadModel(){return new Group().add(new OBJLoader().parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'))},
  disposeModel(){disposed++}
 }
 const result=await buildScenePackage(scene,{revision,models})
 await unpack(result)
 const {components}=result.manifest.instances[0]
 assert.equal(disposed,2)
 assert.equal(components.length,2)
 assert.equal(components[0].position[1],1)
 assert.equal(components[1].scale,1.5)
})

test('refuses private, unresolvable, malformed and external assets and checks cancellation and workspace scope',async()=>{
 const scene=sceneProject('Test'),actor=character('A')
 actor.files=[model()]
 const item=add(scene,actor)
 const studio=add(scene,character('Private','brandon'))
 let reads=0
 const build=async options=>buildScenePackage(scene,{revision,read:async()=>{reads++},...options})
 await assert.rejects(build(),/Hide studio/)
 assert.equal(reads,0)
 studio.enabled=false
 const file=item.project.files[0]
 file.rigSource='brandon'
 await assert.rejects(build(),/Hide studio/)
 delete file.rigSource
 item.motion={original:studio.project}
 await assert.rejects(build(),/Hide studio/)
 delete item.motion
 file.hiddenLayers=['shirt']
 await assert.rejects(build(),/hidden clothing/)
 delete file.hiddenLayers
 file.key='../secret.glb'
 await assert.rejects(build(),/local GLB/)
 file.key=actor.files[0].key
 item.scale=Infinity
 await assert.rejects(build(),/placement/)
 item.scale=1
 await assert.rejects(build({signal:AbortSignal.abort()}),{name:'AbortError'})
 assert.equal(reads,0)
 const source=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 const {json,bin}=readMotionGLB(source.buffer.slice(source.byteOffset,source.byteOffset+source.length))
 json.images=[{uri:'https://invalid.example/external.jpg'}]
 await assert.rejects(build({read:async()=>writeMotionGLB(json,[bin],bin.length)}),/self-contained/)
 await assert.rejects(build({read:async()=>{
  bindWorkspace({scope:'another-workspace'})
  return source.buffer.slice(source.byteOffset,source.byteOffset+source.length)
 }}),/workspace changed/)
 bindWorkspace({})
})
