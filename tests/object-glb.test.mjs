import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import * as T from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {describeAsset} from '../server/gameHandoff.mjs'
import {objectProject} from '../src/objectModel.js'
import {createObjectPreview} from '../src/objectPreview.js'
import {exportObjectGLB,objectExportInfo} from '../src/objectExport.js'
import {propClips,readPropClips} from '../src/propClips.js'
import {inspectionClips} from '../src/inspectionClips.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {unzipSync} from 'fflate'

if(!globalThis.FileReader){
 globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 test.after(()=>{delete globalThis.FileReader})
}

function prop(name,objectEdits={}){
 const type=name.split('.').at(-1)
 return {name,kind:'Prop',key:crypto.randomUUID()+'.'+type,type,enabled:true,objectEdits}
}
const object=(...files)=>({...objectProject('Demo'),files})
const near=(a,b)=>assert.ok(a.distanceTo(b)<1e-5,`Expected ${b.toArray()}, got ${a.toArray()}`)
async function open(bytes){
 assert.ok(bytes instanceof Uint8Array)
 const data=Buffer.from(bytes)
 const json=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
 assert.ok(!json.buffers[0].uri)
 const model=await new GLTFLoader().parseAsync(bytes.buffer,'')
 return {...model,json}
}
function fixture(){
 const mat=new T.MeshStandardMaterial({color:0xacdeaa})
 const mesh=new T.Mesh(new T.BoxGeometry(1,2,3),mat)
 mesh.position.set(1,-.2,.3)
 mesh.rotation.y=.2
 mesh.userData={token:'SECRET'}
 mesh.geometry.userData={token:'SECRET'}
 mat.userData={token:'SECRET'}
 mat.name='private/SECRET'
 return new T.Group().add(new T.Group().add(mesh))
}
const firstPoint=mesh=>mesh.localToWorld(mesh.getVertexPosition(0,new T.Vector3()))

test('edited GLB contains only named visible parts, baked pivots and finishes, and no private extras',async()=>{
 const wheel=prop('C:\\SECRET\\Wheel.glb',{pivot:[1,2,3],size:[2,3,4],roughness:.25,metalness:.5,color:'#aabbcc'})
 const obj=prop('Wheel.obj')
 const project=object(wheel,obj,{...prop('SECRET.glb'),enabled:false},{...prop('SECRET.png'),kind:'Reference'})
 const before=structuredClone(project)
 const loaded=[],disposed=[]
 const models={
  async loadModel(key){
   loaded.push(key)
   return key===wheel.key?fixture():new T.Group().add(new OBJLoader().parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3'))
  },
  disposeModel(root){disposed.push(root)}
 }
 const {scene,json,animations}=await open(await exportObjectGLB(project,{},models))
 assert.deepEqual(loaded,[wheel.key,obj.key])
 assert.equal(disposed.length,2)
 assert.deepEqual(project,before)
 assert.deepEqual(animations,[])
 assert.deepEqual(json.meshes.map(m=>m.name),['Wheel','Wheel_2'])
 assert.deepEqual(json.scenes[0].extras.forma3d,objectExportInfo(project))
 assert.ok(!JSON.stringify(json).includes(wheel.key))
 assert.doesNotMatch(JSON.stringify(json),/SECRET/)
 const mesh=scene.getObjectByName('Wheel')
 near(mesh.position,new T.Vector3(1,2,3))
 near(mesh.scale,new T.Vector3(1,1,1))
 assert.equal(mesh.material.roughness,.25)
 assert.equal(mesh.material.metalness,.5)
 const tint=new T.Color(0xacdeaa).multiply(new T.Color('#aabbcc'))
 assert.equal(mesh.material.color.getHex(),tint.getHex())
 const reference=fixture()
 createObjectPreview(reference).update(wheel)
 near(firstPoint(mesh),firstPoint(reference.getObjectByProperty('isMesh',true)))
})

test('a full six-second turn matches the viewport at quarter points on each axis with facing and scale',async()=>{
 for(const spin of ['x','y','z']){
  const part={...prop('Door.glb',{pivot:[-.5,.3,1],size:[2,1,.5],spin}),
   position:[.45,2,-3],rotation:[10,35,80],scale:.5}
  const options={profile:'unreal',front:'+X',scale:2,fps:24}
  const project=object(part)
  const models={loadModel:fixture,disposeModel(){}}
  const {scene,animations,json}=await open(await exportObjectGLB(project,options,models))
  assert.deepEqual(json.scenes[0].extras.forma3d,objectExportInfo(project,options))
  assert.equal(json.animations[0].extras.forma3d.loop,true)
  assert.equal(animations[0].duration,6)
  assert.equal(animations[0].tracks[0].times.length,6*24+1)
  const mixer=new T.AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  const group=fixture(),preview=createObjectPreview(group)
  preview.update(part)
  const mesh=scene.getObjectByName('Door')
  assert.equal(mesh.userData.forma3d.spin,spin)
  for(const seconds of [0,1.5,3,4.5,6]){
   preview.animate(seconds*1000)
   mixer.setTime(seconds)
   const point=firstPoint(group.getObjectByProperty('isMesh',true))
   near(firstPoint(mesh),new T.Vector3(point.z,point.y,-point.x).multiplyScalar(2))
  }
 }
})

test('static export keeps multi-mesh parts together and suppresses spin',async()=>{
 const body=prop('Car.glb',{spin:'y'})
 const models={loadModel:()=>new T.Group().add(fixture(),fixture()),disposeModel(){}}
 const {scene,animations,json}=await open(await exportObjectGLB(object(body),{includeSpin:false},models))
 assert.equal(scene.getObjectByName('Car').children.length,2)
 assert.equal(new Set(json.meshes.map(m=>m.name)).size,2)
 assert.equal(animations.length,0)
 assert.equal(json.scenes[0].extras.forma3d.parts[0].spin,null)
})

function glbModels(bytes){
 return {
  async loadModel(key,signal,pose,lip,onParser){
   const model=await new GLTFLoader().parseAsync(bytes,'')
   onParser?.(model.parser)
   return new T.Group().add(model.scene)
  },
  disposeModel(){}
 }
}

async function doorGLB({extra=false,morph=false,staticDoor=false}={}){
 const geometry=new T.BoxGeometry(1,2,.1)
 if(morph)geometry.morphAttributes.position=[geometry.attributes.position.clone().setX(0,.15)]
 const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial())
 mesh.name='Panel'
 const pivot=new T.Group().add(mesh)
 pivot.name='Hinge'
 pivot.userData.secret='PRIVATE'
 const tracks=[new T.VectorKeyframeTrack('Hinge.position',[0,1],[0,0,0,2,0,0])]
 if(extra)tracks.push(
  new T.QuaternionKeyframeTrack('Hinge.quaternion',[0,1],[0,0,0,1,0,1,0,0]),
  new T.VectorKeyframeTrack('Panel.scale',[0,1],[1,1,1,1,2,1])
 )
 const animations=staticDoor?[]:[new T.AnimationClip('Slide open',1,tracks)]
 if(morph)animations.push(new T.AnimationClip('Fold panel',1,[
  tracks[0],new T.NumberKeyframeTrack('Panel.morphTargetInfluences',[0,1],[0,1])
 ]))
 return new GLTFExporter().parseAsync(pivot,{binary:true,animations})
}

test('an imported door slides two metres in both the game GLB and Unreal package, with a static opt-out',async()=>{
 const bytes=await doorGLB(),models=glbModels(bytes),project=object(prop('Door.glb'))
 const options={profile:'unreal',includeClips:true}
 const glb=await exportObjectGLB(project,options,models)
 const layout=sceneProject('Doors')
 Object.assign(layout,addInstance(layout,project))
 const pack=await buildScenePackage(layout,{revision:crypto.randomUUID(),models})
 const file=pack.manifest.assets[0].file
 const packaged=unzipSync(new Uint8Array(await pack.blob.arrayBuffer()))[file]
 for(const buffer of [glb,packaged]){
  const {scene,animations,json}=await open(buffer)
  assert.deepEqual(animations.map(c=>c.name),['Slide open'])
  assert.doesNotMatch(JSON.stringify(json),/PRIVATE/)
  const {animation}=describeAsset(json,{kind:'prop'},project,{gameProfile:'unreal',gameProfiles:{unreal:{}}})
  assert.equal(animation.fps,null)
  assert.equal(animation.loop,null)
  assert.equal(animation.duration,1)
  scene.animations=animations
  const player=inspectionClips(scene),panel=scene.getObjectByName('Panel')
  player.select(0)
  for(const t of [0,.5,1]){
   player.seek(t)
   near(panel.getWorldPosition(new T.Vector3()),new T.Vector3(2*t,0,0))
  }
  player.dispose()
 }
 assert.equal((await open(await exportObjectGLB(project,{includeClips:false},models))).animations.length,0)
 const staticModels=glbModels(await doorGLB({staticDoor:true}))
 assert.equal((await open(await exportObjectGLB(project,options,staticModels))).animations.length,0)
})

test('transforms bind to edited duplicate parts with independent pivots, profile facing, scale and a separate spin',async()=>{
 const bytes=await doorGLB({extra:true})
 const left={...prop('Door.glb',{size:[2,.5,.5],pivot:[.2,0,0],spin:'y'}),position:[1,2,3],rotation:[0,90,0],scale:2}
 const right={...prop('Door.glb'),position:[-1,0,0]}
 const {scene,animations}=await open(await exportObjectGLB(object(left,right),{front:'+X',scale:2},glbModels(bytes)))
 assert.deepEqual(animations.map(c=>c.name),['Slide open','Slide open 2','Rotation loop'])
 scene.animations=animations
 const player=inspectionClips(scene)
 const a=scene.children[0].getObjectByProperty('isMesh',true),b=scene.children[1].getObjectByProperty('isMesh',true)
 player.select(0)
 const [a0,b0]=[a,b].map(m=>m.getWorldPosition(new T.Vector3()))
 player.seek(.5)
 near(a.getWorldPosition(new T.Vector3()),a0.clone().add(new T.Vector3(-8,0,0)))
 near(b.getWorldPosition(new T.Vector3()),b0)
 near(a.scale,new T.Vector3(1,1.5,1))
 assert.ok(Math.abs(a.parent.quaternion.y-Math.SQRT1_2)<1e-5)
 player.select(1)
 player.seek(1)
 near(a.getWorldPosition(new T.Vector3()),a0)
 near(b.getWorldPosition(new T.Vector3()),b0.clone().add(new T.Vector3(0,0,-4)))
 player.dispose()
})

test('a baked scene holds both animated prop parts and their individual scale channels through the last shot',async()=>{
 const models=glbModels(await doorGLB({extra:true}))
 const layout=sceneProject('Doors')
 Object.assign(layout,addInstance(layout,object(prop('Left.glb'),prop('Right.glb'))))
 layout.instances[0].performance={path:[{time:2,position:[2,0,0],yaw:0}]}
 const {manifest,blob}=await buildScenePackage(layout,{revision:crypto.randomUUID(),models})
 const bytes=unzipSync(new Uint8Array(await blob.arrayBuffer()))[manifest.assets[0].file]
 const {scene,animations}=await open(bytes)
 assert.equal(animations.length,1)
 const mixer=new T.AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 for(const time of [.5,1,1.75]){
  mixer.setTime(time)
  for(const root of scene.children){
   const panel=root.getObjectByProperty('isMesh',true)
   near(panel.scale,new T.Vector3(1,1+Math.min(1,time),1))
   near(panel.parent.position,new T.Vector3(2*Math.min(1,time),0,0))
  }
 }
})

test('prop clip preflight reads only GLB metadata, names unsupported mixed clips and excludes them as a whole',async t=>{
 const bytes=await doorGLB({morph:true}),file=prop('Door.glb')
 const ranges=[]
 t.mock.method(globalThis,'fetch',async(url,{headers})=>{
  const [,from,to]=/^bytes=(\d+)-(\d+)$/.exec(headers.Range)
  ranges.push([+from,+to])
  return new Response(bytes.slice(+from,+to+1),{status:206})
 })
 const clips=await readPropClips(file)
 assert.deepEqual(ranges,[[0,19],[20,19+new DataView(bytes).getUint32(12,true)]])
 assert.deepEqual(clips.map(c=>[c.name,c.supported]),[['Slide open',true],['Fold panel',false]])
 const {json,animations}=await open(await exportObjectGLB(object(file),{},glbModels(bytes)))
 assert.deepEqual(animations.map(c=>c.name),['Slide open'])
 assert.equal(propClips(json)[0].supported,true)
})

test('Scout exports distinct named parts and its eight shared materials',async()=>{
 const bytes=Uint8Array.from(await readFile('examples/Scout.glb')).buffer
 const project=object(prop('Scout.glb',{size:[1.5,1,1],spin:'y',color:'#dddcba'}))
 const {json}=await open(await exportObjectGLB(project,{profile:'aio'},glbModels(bytes)))
 const names=json.meshes.map(mesh=>mesh.name)
 assert.equal(names.length,59)
 assert.equal(new Set(names.map(name=>name.toLowerCase())).size,59)
 for(const name of ['Backpack','Visor_rim','Charge','Charge_2','Arm','Arm_2']){
  assert.equal(json.nodes.find(n=>n.name===name)?.mesh,names.indexOf(name))
 }
 assert.deepEqual(json.materials.map(m=>m.name).sort(),
  ['Alloy','Display','Enamel','Gasket','Graphite','Light','Porcelain','Tangerine'])
 assert.equal(json.nodes.filter(node=>node.name==='Scout').length,1)
 assert.equal(json.animations.length,1)
})

test('unsafe source names, extras and asset IDs never become exported mesh or material labels',async()=>{
 const file=prop('Car.glb')
 const scene=new T.Scene()
 const labels=['Car','car','private/SECRET','D:\\SECRET\\file','Wheel?key=SECRET',file.key.slice(0,8),'']
 for(const label of labels){
  const mesh=fixture().getObjectByProperty('isMesh',true)
  mesh.name=mesh.material.name=label
  mesh.userData.name='SECRET'
  scene.add(mesh)
 }
 // Give the unnamed final node a path as its mesh name. The loader silently
 // removes path separators, so the original glTF labels must be checked.
 const bytes=await new GLTFExporter().register(()=>({
  writeMesh(mesh,def){if(!mesh.name)def.name='folder/SECRET'}
 })).parseAsync(scene,{binary:true})
 const {json}=await open(await exportObjectGLB(object(file),{},glbModels(bytes)))
 assert.doesNotMatch(JSON.stringify(json),/SECRET/)
 assert.ok(!JSON.stringify(json).includes(file.key.slice(0,8)))
 for(const list of [json.meshes,json.materials]){
  const names=list.map(item=>item.name.toLowerCase())
  assert.equal(new Set(names).size,labels.length)
  assert.ok(names.every(Boolean))
 }
 assert.deepEqual(json.meshes.slice(0,2).map(m=>m.name),['Car_2','car_3'])
 assert.deepEqual(json.materials.slice(0,2).map(m=>m.name),['Car','car_2'])
})

test('mirrored geometry keeps front faces and the Blender profile defaults to 24 fps',async()=>{
 const obj=prop('Lid.obj',{spin:'x',pivot:[-.5,0,1]})
 const models={loadModel(){
  const g=new OBJLoader().parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3')
  g.scale.x=-1
  return new T.Group().add(g)
 },disposeModel(){}}
 const {scene}=await open(await exportObjectGLB(object(obj),{profile:'blender'},models))
 const geometry=scene.getObjectByName('Lid').geometry
 const pt=i=>new T.Vector3().fromBufferAttribute(geometry.attributes.position,geometry.index.getX(i))
 const face=new T.Triangle(pt(0),pt(1),pt(2))
 near(face.getNormal(new T.Vector3()),new T.Vector3(0,0,1))
 assert.equal(scene.userData.forma3d.fps,24)
})

test('the handoff describes each visible part, hides generation identifiers and rejects a stale profile',async()=>{
 const part=prop('Wheel.glb',{spin:'x'})
 part.name='Wheel '+part.key.slice(0,8)+'.glb?secret=sensitive'
 const project=object(part),profile={front:'-X',scale:1.2,fps:60,includeSpin:true}
 const {json}=await open(await exportObjectGLB(project,{profile:'aio',...profile},{loadModel:fixture,disposeModel(){}}))
 const describe=p=>describeAsset(json,{kind:'prop'},project,{gameProfile:'aio',gameProfiles:{aio:p}})
 const info=describe(profile)
 assert.deepEqual(info.parts,[{name:'Wheel',pivot:[0,0,0],spin:'x'}])
 assert.equal(info.front,'-X')
 assert.equal(info.scale,1.2)
 assert.equal(info.animation.duration,6)
 assert.equal(info.animation.fps,60)
 assert.equal(info.animation.loop,true)
 assert.throws(()=>describe({...profile,includeSpin:false}),{status:409})
})

test('repeated geometry preserves per-instance transforms, color and nonuniform stretch',async()=>{
 const item=prop('Pegs.glb',{size:[1,2,3],pivot:[-.75,.5,.4]})
 const models={loadModel(){
  const pegs=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshStandardMaterial(),2)
  pegs.setMatrixAt(0,new T.Matrix4().identity())
  pegs.setMatrixAt(1,new T.Matrix4().makeTranslation(1,2,3))
  pegs.setColorAt(1,new T.Color('#0040ff'))
  pegs.rotation.y=.6
  pegs.userData={unused:'SECRET'}
  return new T.Group().add(pegs)
 },disposeModel(){}}
 const {scene,json}=await open(await exportObjectGLB(object(item),{scale:.5},models))
 assert.doesNotMatch(JSON.stringify(json),/SECRET/)
 const pegs=scene.getObjectByProperty('isInstancedMesh',true)
 assert.equal(pegs.count,2)
 const m=new T.Matrix4(),color=new T.Color()
 pegs.getColorAt(1,color)
 assert.equal(color.getHex(),0x0040ff)
 pegs.getMatrixAt(1,m)
 const expected=new T.Vector3(1,2,3).applyAxisAngle(new T.Vector3(0,1,0),.6).multiply(new T.Vector3(.5,1,1.5))
 near(pegs.localToWorld(new T.Vector3().setFromMatrixPosition(m)),expected)
})

test('unavailable, hidden, invalid or cancelled exports fail without leaking loaded parts',async()=>{
 const part=prop('Wheel.glb'),project=object(part)
 for(const bad of [{...project,mode:'scene'},object({...part,enabled:false}),object({...part,key:'studio'})]){
  await assert.rejects(exportObjectGLB(bad),/prop|object|visible|model/i)
 }
 for(const bad of [{scale:Infinity},{scale:0},{profile:'secret'},{front:'+Y'},{fps:-1}]){
  assert.throws(()=>objectExportInfo(project,bad))
 }
 let disposed=0
 const controller=new AbortController()
 const models={loadModel(){controller.abort();return fixture()},disposeModel(){disposed++}}
 await assert.rejects(exportObjectGLB(project,{signal:controller.signal},models),{name:'AbortError'})
 assert.equal(disposed,1)
})
