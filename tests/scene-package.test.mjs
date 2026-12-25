import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {createHash} from 'node:crypto'
import {unzipSync,strFromU8} from 'fflate'
import {BoxGeometry,Group,Mesh,MeshStandardMaterial,Quaternion,Vector3} from 'three'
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
import {scenePackageBlockers} from '../src/scenePackageChecks.js'
import {measureAsset,inspectLevels} from '../src/gameInspection.js'
import {inspectionClips} from '../src/inspectionClips.js'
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
 assert.equal(Object.keys(files).length,manifest.assets.length+4)
 assert.match(strFromU8(files['ImportBlender.py']),/import bpy/)
 assert.match(strFromU8(files['ImportForma.py']),/import unreal/)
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

for(const kind of ['Top','Trousers'])test('bakes '+kind+' fit and finish and reuses only matching garment designs',async()=>{
 const scene=sceneProject('Wardrobe'),actor=character('Wardrobe')
 const design={length:1,fit:1,layer:'base',fabric:'cotton',roughness:.83}
 actor.files=[{...model(kind),design}]
 add(scene,actor)
 add(scene,actor)
 actor.files[0].design={...design,length:1.2,fit:1.05,layer:'outer',roughness:.29}
 add(scene,actor)
 let loads=0
 const models={loadModel:async()=>{
  loads++
  return new Group().add(new Mesh(new BoxGeometry(1,2,1),new MeshStandardMaterial()))
 },disposeModel(){}}
 const result=await buildScenePackage(scene,{revision,models,read:()=>assert.fail('Bypassed garment design')})
 const opened=await unpack(result)
 assert.equal(loads,2)
 assert.equal(opened.size,2)
 const [base,repeat,tailored]=result.manifest.instances.map(i=>i.components[0].assetId)
 assert.equal(base,repeat)
 assert.notEqual(base,tailored)
 const {json}=opened.get(tailored)
 const bounds=json.accessors[json.meshes[0].primitives[0].attributes.POSITION]
 assert.equal(bounds.max[1],1)
 assert.ok(Math.abs(bounds.min[1]+1.4)<1e-6)
 assert.ok(Math.abs(bounds.max[0]-.5625)<1e-6)
 assert.equal(json.materials[0].pbrMetallicRoughness.roughnessFactor,.29)
})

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
 const walker=opened.get(assets[1].id)
 walker.scene.animations=walker.animations
 assert.deepEqual(inspectLevels({main:measureAsset(walker.scene,walker.json)},'walk'),[])
 const player=inspectionClips(walker.scene)
 player.select(0)
 const foot=walker.scene.getObjectByName('LeftFoot'),start=foot.getWorldPosition(new Vector3())
 player.seek(player.clips[0].duration/4)
 assert.ok(foot.getWorldPosition(new Vector3()).distanceTo(start)>.01)
 player.dispose()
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

test('a face-only take keeps the jaw and blink in the ZIP and player, but cannot pass as a walk',async()=>{
 const geometry=new BoxGeometry(),positions=geometry.attributes.position
 geometry.morphAttributes.position=[positions.clone().setY(0,0),positions.clone().setY(1,.1)]
 const mesh=new Mesh(geometry,new MeshStandardMaterial())
 mesh.name='Face'
 mesh.morphTargetDictionary={jawOpen:0,eyeBlinkLeft:1}
 const bytes=await new GLTFExporter().parseAsync(mesh,{binary:true})
 const body=model(),actor=character('Head'),scene=sceneProject('Review')
 actor.files=[body]
 const item=add(scene,actor)
 const capture={body:false,frames:[null,null,null],duration:.25,fps:12,coverage:{face:3},
  face:[{jawOpen:0,eyeBlinkLeft:0},{jawOpen:.85,eyeBlinkLeft:.95},{jawOpen:0,eyeBlinkLeft:0}]}
 let bound
 const take=await retargetMotion(bytes,body,capture,x=>{bound=x})
 Object.assign(item,animatedCopy(item,model(),capture,bound))
 const result=await buildScenePackage(scene,{revision,read:async()=>take})
 const [asset]=result.manifest.assets
 assert.equal(asset.kind,'take')
 assert.equal(asset.rigged,false)
 const {scene:root,animations,json,bin}=(await unpack(result)).get(asset.id)
 root.animations=animations
 for(const main of [measureAsset(root,json),measureAsset(root)]){
  assert.equal(main.bones,0)
  assert.deepEqual(inspectLevels({main},'take'),[])
  assert.deepEqual(inspectLevels({main},'walk'),['rig'])
 }
 const player=inspectionClips(root),face=root.getObjectByName('Face')
 assert.deepEqual(face.morphTargetDictionary,{jawOpen:0,eyeBlinkLeft:1})
 player.select(0)
 assert.deepEqual(face.morphTargetInfluences,[0,0])
 player.seek(1/12)
 assert.ok(face.morphTargetInfluences[0]>.8)
 assert.ok(face.morphTargetInfluences[1]>.9)
 player.seek(0)
 assert.deepEqual(face.morphTargetInfluences,[0,0])
 player.dispose()
 const broken=async json=>buildScenePackage(scene,{revision,read:async()=>writeMotionGLB(json,[bin],bin.length)})
 const short=structuredClone(json)
 short.accessors[short.animations[0].samplers[0].output].count=1
 await assert.rejects(broken(short),/blendshapes/)
 assert.deepEqual(inspectLevels({main:measureAsset(root,short)},'take'),['rig'])
 const missing=structuredClone(json)
 delete missing.accessors[missing.animations[0].samplers[0].output].bufferView
 await assert.rejects(broken(missing),/blendshapes/)
 const orphan=structuredClone(json)
 orphan.animations[0].channels[0].target.node=999
 await assert.rejects(broken(orphan),/blendshapes/)
 const empty=structuredClone(json)
 delete empty.meshes[0].primitives[0].targets
 await assert.rejects(broken(empty),/blendshapes/)
 delete item.motion
 delete item.project.files[0].videoMotion
 item.project.files[0].walkCycle=true
 await assert.rejects(buildScenePackage(scene,{revision,read:async()=>take}),/rig or clip/)
})

test('scene package reports every blocked placement before reading assets and clears each fix independently',async()=>{
 const scene=sceneProject('Review'),actor=character('Clothed actor')
 actor.files=[{...model(),hiddenLayers:['shirt']}]
 const studio=add(scene,character('Studio actor','brandon'))
 const other=add(scene,actor)
 const issues=scenePackageBlockers(scene)
 assert.deepEqual(issues.map(i=>i.id),[studio.id,other.id])
 assert.deepEqual(issues.map(i=>i.name),[studio.name,other.name])
 assert.match(issues[0].reasons.join(' '),/Hide studio/)
 assert.match(issues[1].reasons.join(' '),/Restore hidden clothing/)
 assert.deepEqual(scenePackageBlockers({...scene,instances:[other,studio]}),[issues[1],issues[0]])
 assert.match(scenePackageBlockers(scene,'es')[1].reasons.join(' '),/ropa/)
 await assert.rejects(buildScenePackage(scene,{revision,read:async()=>assert.fail('unexpected read')}),/Studio actor.*\nClothed actor/)
 studio.enabled=false
 assert.deepEqual(scenePackageBlockers(scene),[issues[1]])
 other.project.files[0].hiddenLayers=[]
 assert.deepEqual(scenePackageBlockers(scene),[])
 studio.enabled=true
 assert.deepEqual(scenePackageBlockers(scene),[issues[0]])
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
