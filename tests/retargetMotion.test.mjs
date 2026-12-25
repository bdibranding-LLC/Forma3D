import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,Bone,BufferAttribute,BufferGeometry,Group,Skeleton,SkinnedMesh,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {walkingBody} from '../src/riggedBody.js'
import {checkMotionRig,inspectMotionRig,motionClip,retargetMotion} from '../src/retargetMotion.js'
import {generateMotion,prepareMotion,supportedTracking} from '../src/sceneMotion.js'
import {finishDetails} from '../src/detailCapture.js'
import {animateRiggedGLB,readMotionGLB,readSkeleton} from '../src/motionGLB.js'
import {checkAsset} from '../server/app.mjs'

if(!globalThis.FileReader){
 globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 test.after(()=>{delete globalThis.FileReader})
}

// A left-hand raise and a deep knee bend. Positions are metres relative
// to the hip centre with the actor facing the camera.
function frame(raised){
 const f=Array.from({length:33},()=>[0,0,0,1])
 for(const [i,s] of [1,-1].entries()){
  const lift=raised&&!i?1:-1
  f[7+i]=[.07*s,.69,0,1]
  f[11+i]=[.19*s,.52,0,1]
  f[13+i]=[.21*s,.52+.30*lift,0,1]
  f[15+i]=[.22*s,.52+.56*lift,0,1]
  f[23+i]=[.09*s,0,0,1]
  f[25+i]=[.1*s,raised?-.29:-.43,raised?.30:.025,1]
  f[27+i]=[.12*s,raised?-.62:-.83,0,1]
  f[29+i]=[.12*s,raised?-.70:-.91,-.08,1]
  f[31+i]=[.12*s,raised?-.70:-.91,.15,1]
 }
 return f
}
const capture={fps:12,duration:.25,frames:[frame(false),frame(true),frame(false)]}
const file={generatedBy:'local',bodySettings:{height:1.82,build:1,shoulders:1.06}}
const encode=root=>new GLTFExporter().parseAsync(root,{binary:true})
const world=bone=>bone.getWorldPosition(new Vector3())

async function verifyMotion(buffer,prefix=''){
 const glb=checkAsset('glb',Buffer.from(buffer))
 assert.equal(glb.animations.length,1)
 const {scene,animations:[clip]}=await new GLTFLoader().parseAsync(buffer,'')
 assert.equal(clip.name,'Video motion')
 assert.equal(clip.duration,capture.duration)
 assert.ok(clip.validate())
 const joint=name=>scene.getObjectByName(prefix+name)
 const hand=joint('LeftHand'),hip=joint('Hips')
 const mesh=scene.getObjectByProperty('isSkinnedMesh',true)
 const {skinIndex,skinWeight}=mesh.geometry.attributes
 const handID=mesh.skeleton.bones.indexOf(hand)
 let vertex=-1
 for(let i=0;i<skinIndex.count&&vertex<0;i++){
  for(let k=0;k<4;k++)if(skinIndex.getComponent(i,k)===handID&&skinWeight.getComponent(i,k)>.95)vertex=i
 }
 assert.ok(vertex>=0)
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(clip).play()
 function at(time){
  mixer.setTime(time)
  scene.updateMatrixWorld(true)
  return {
   left:world(hand),right:world(joint('RightHand')),hip:world(hip),
   floor:world(joint('LeftFoot')).y,
   skin:mesh.getVertexPosition(vertex,new Vector3()).applyMatrix4(mesh.matrixWorld)
  }
 }
 const a=at(0),b=at(1/12),c=at(.225)
 assert.ok(b.left.y>a.left.y+.75,'arm follows the captured hand')
 assert.ok(b.skin.y>a.skin.y+.65,'the bound mesh follows the skeleton')
 assert.ok(b.right.y<a.right.y,'opposite hand stays down')
 assert.ok(b.hip.y<a.hip.y-.1,'hip height follows leg bend')
 assert.ok(Math.abs(b.floor-a.floor)<.001,'the planted foot stays on the ground')
 assert.ok(Math.abs(b.hip.x-a.hip.x)<.001&&Math.abs(b.hip.z-a.hip.z)<.001)
 assert.ok(c.left.distanceTo(a.left)<1e-5,'hold the last sample through the selected duration')
}

test('a local body gets a skinned, time-sampled video clip without modifying its source',async()=>{
 const source=await encode(bodyModel(file.bodySettings))
 const original=source.slice(0)
 checkMotionRig(source,file)
 assert.deepEqual(inspectMotionRig(source,file).handSides,['Left','Right'])
 assert.equal(inspectMotionRig(source,file).face,true)
 assert.throws(()=>checkMotionRig(source,{}),/rigged humanoid/)
 const animated=await retargetMotion(source,file,capture)
 assert.deepEqual(source,original)
 await verifyMotion(animated)
 await assert.rejects(retargetMotion(source,{},capture),/rigged humanoid GLB/)
})

test('a saved walking body keeps every original binary view and replaces the walk action',async()=>{
 const source=await walkingBody(await encode(bodyModel(file.bodySettings)),file.bodySettings)
 const animated=await retargetMotion(source,{...file,walkCycle:true},capture)
 const original=readMotionGLB(source),out=readMotionGLB(animated)
 assert.deepEqual(out.bin.subarray(0,original.bin.length),original.bin)
 assert.deepEqual(out.json.skins,original.json.skins)
 assert.deepEqual(out.json.materials,original.json.materials)
 await verifyMotion(animated)
})

// A centimetre-scale Mixamo-style T pose. The upper arms are rolled and
// the root is rotated, so assuming identity local bone axes would fail.
function imported(leftFingers=false){
 const root=new Group(),bones=[]
 function add(parent,name,x,y,z){
  const bone=new Bone()
  bone.name='mixamorig:'+name
  bone.position.copy(parent.worldToLocal(new Vector3(x,y,z)))
  bones.push(bone)
  parent.add(bone)
  return bone
 }
 const hips=add(root,'Hips',0,90,0)
 const chest=add(hips,'Spine2',0,120,0)
 for(const [side,sign] of [['Left',1],['Right',-1]]){
  const arm=add(chest,side+'Arm',18*sign,142,0)
  arm.rotateX(.62*sign)
  const forearm=add(arm,side+'ForeArm',49*sign,142,0)
  const hand=add(forearm,side+'Hand',75*sign,142,0)
  if(leftFingers&&side==='Left')for(const [digit,z] of [['Index',2],['Pinky',-2]]){
   const first=add(hand,side+'Hand'+digit+'1',82,142,z)
   add(first,side+'Hand'+digit+'2',84,142,z)
  }
  const thigh=add(hips,side+'UpLeg',9*sign,90,0)
  const shin=add(thigh,side+'Leg',10*sign,48,2)
  add(shin,side+'Foot',12*sign,8,0)
 }
 const g=new BufferGeometry()
 g.setAttribute('position',new BufferAttribute(new Float32Array([75,142,0,76,142,1,76,141,0]),3))
 g.setAttribute('skinIndex',new BufferAttribute(new Uint16Array([4,0,0,0,4,0,0,0,4,0,0,0]),4))
 g.setAttribute('skinWeight',new BufferAttribute(new Float32Array([1,0,0,0,1,0,0,0,1,0,0,0]),4))
 const mesh=new SkinnedMesh(g)
 root.add(mesh)
 root.updateMatrixWorld(true)
 mesh.bind(new Skeleton(bones))
 root.scale.setScalar(.01)
 root.rotateY(.6)
 return root
}

test('replacement takes inspect the original body before capture and skip unsupported details',async t=>{
 const source=await encode(imported()),signal=new AbortController().signal
 const body={type:'glb',kind:'Body',enabled:true,key:'a'.repeat(36)+'.glb'}
 const item={project:{source:'import',files:[{...body,key:'b'.repeat(36)+'.glb'}]},
  motion:{original:{source:'import',files:[body]}}}
 const fetch=t.mock.method(globalThis,'fetch',async url=>{
  assert.ok(url.includes(body.key))
  return new Response(source)
 })
 const prepared=await prepareMotion(item,signal)
 assert.deepEqual(supportedTracking({},prepared.support),{
  body:true,face:false,lipSync:false,tongue:false,useAudio:false,fingers:false,handSides:[]
 })
 await assert.rejects(generateMotion(item,{signal,prepared,body:false,face:true,fingers:true}),/Choose at least one/)
 assert.equal(fetch.mock.callCount(),1)
 await assert.rejects(generateMotion(item,{signal,body:false,lipSync:true}),/Choose at least one/)
 assert.equal(fetch.mock.callCount(),2)
})

test('a one-handed rig captures and reports only the hand that can bind',async()=>{
 const support=inspectMotionRig(await encode(imported(true)),{})
 assert.equal(support.body,true)
 assert.equal(support.fingers,true)
 assert.deepEqual(support.handSides,['Left'])
 const hand={world:Array(21).fill([0,0,0])}
 const take=finishDetails([{hands:{Left:hand,Right:hand}}],supportedTracking({body:false},support))
 assert.deepEqual(take.coverage,{Left:1})
 assert.deepEqual(Object.keys(take.hands),['Left'])
})

test('Mixamo-style GLB retains rolled bind axes and a scaled, rotated armature',async()=>{
 const root=imported()
 const before=world(root.getObjectByName('mixamorig:LeftHand'))
 const source=await encode(root)
 checkMotionRig(source,{})
 const clip=motionClip(root,capture)
 assert.ok(clip.tracks.length>8)
 assert.ok(world(root.getObjectByName('mixamorig:LeftHand')).distanceTo(before)<1e-8)
 const out=await retargetMotion(source,{},capture)
 await verifyMotion(out,'mixamorig')
})

test('a briefly occluded arm holds its last reliable local rotation',()=>{
 const hidden=frame(false)
 hidden[13][3]=0
 const clip=motionClip(imported(),{...capture,frames:[frame(false),frame(true),hidden]})
 const keys=clip.tracks.find(track=>track.name==='mixamorig:LeftArm.quaternion').values
 assert.deepEqual(keys.slice(4,8),keys.slice(8,12))
 assert.notDeepEqual(keys.slice(0,4),keys.slice(4,8))
})

function editJSON(bytes,edit){
 const json=readMotionGLB(bytes).json
 edit(json)
 const raw=new TextEncoder().encode(JSON.stringify(json)),length=new DataView(bytes).getUint32(12,true)
 assert.ok(raw.length<=length)
 const view=new Uint8Array(bytes,20,length)
 view.fill(32);view.set(raw)
}

test('replacement takes have bounded size and never trim potentially shared data',async()=>{
 const source=await encode(imported())
 const first=await retargetMotion(source,{},capture)
 const next={...capture,duration:1/6,frames:[frame(true),frame(false)]}
 const standalone=await retargetMotion(source,{},next)
 const replaced=await retargetMotion(first,{videoMotion:true},next)
 assert.deepEqual(replaced,standalone)
 const untrusted=await retargetMotion(first,{},next)
 assert.ok(untrusted.byteLength>standalone.byteLength)
 editJSON(first,json=>{
  json.skins[0].inverseBindMatrices=json.animations[0].samplers[0].output
  delete json.asset.generator
 })
 const guarded=readMotionGLB(await retargetMotion(first,{videoMotion:true},next))
 const original=readMotionGLB(first)
 assert.deepEqual(guarded.bin.slice(0,original.bin.length),original.bin)
 assert.ok(guarded.bin.length>original.bin.length)
})

test('dense, shared and per-joint timelines round-trip and replace each other without losing motion',async()=>{
 const source=await encode(imported())
 const held={duration:30,fps:24,frames:Array.from({length:720},(_,i)=>frame(i>=360))}
 const mixed={...held,frames:Array.from({length:720},(_,i)=>frame(i%2))}
 const outputs=[]
 for(const [i,take] of [held,mixed].entries()){
  const original=readMotionGLB(source)
  const skeleton=readSkeleton(original.json)
  const dense=motionClip(skeleton.root,take)
  for(const track of dense.tracks)track.times=dense.tracks[0].times
  const baseline=animateRiggedGLB({...original,skeleton},dense,false)
  const packed=await retargetMotion(source,{},take)
  const {json,bin}=readMotionGLB(packed)
  const animation=json.animations[0]
  assert.equal(animation.extras.formaMotionTail,i+1)
  assert.deepEqual(bin.subarray(0,original.bin.length),original.bin)
  assert.ok(packed.byteLength<baseline.byteLength)
  if(!i){
   const keys=animation.samplers.reduce((n,s)=>n+json.accessors[s.input].count,0)
   assert.equal(keys,52)
   assert.equal(bin.length-original.bin.length,832)
  }
  const decode=async bytes=>(await new GLTFLoader().parseAsync(bytes,'')).animations[0]
  const before=await decode(baseline),after=await decode(packed)
  assert.equal(after.duration,30)
  for(const [index,track] of before.tracks.entries()){
   const a=track.createInterpolant(),b=after.tracks[index].createInterpolant()
   for(let tick=0;tick<=1440;tick++)assert.deepEqual(b.evaluate(tick/48),a.evaluate(tick/48))
  }
  assert.deepEqual(await retargetMotion(baseline,{videoMotion:true},take),packed)
  outputs.push(packed)
 }
 const [v1,v2]=outputs
 assert.deepEqual(await retargetMotion(v2,{videoMotion:true},mixed),v2)
 assert.deepEqual(await retargetMotion(v2,{videoMotion:true},held),v1)
 assert.deepEqual(await retargetMotion(v1,{videoMotion:true},mixed),v2)
 editJSON(v2,json=>{json.animations[0].samplers[0].input=0})
 const guarded=readMotionGLB(await retargetMotion(v2,{videoMotion:true},held))
 const original=readMotionGLB(v2)
 assert.deepEqual(guarded.bin.subarray(0,original.bin.length),original.bin)
})

test('invalid landmarks, broken links and untrusted GLB resources are rejected',async()=>{
 const f=frame(false)
 f[24][1]=NaN
 assert.throws(()=>motionClip(imported(),{...capture,frames:[f,f]}),/clearer full-body/)
 const root=imported()
 root.add(root.getObjectByName('mixamorig:RightFoot'))
 assert.throws(()=>motionClip(root,capture),/rigged humanoid/)
 const broken=await encode(root)
 assert.throws(()=>checkMotionRig(broken,{}),/rigged humanoid/)
 const bytes=await encode(imported())
 editJSON(bytes,json=>{
  json.images=[{uri:'https://example.invalid/image.png'}]
  delete json.materials
 })
 await assert.rejects(retargetMotion(bytes,{},capture),/self-contained/)
})
