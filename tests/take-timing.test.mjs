import test from 'node:test'
import assert from 'node:assert/strict'
import {strFromU8,unzipSync} from 'fflate'
import {AnimationClip,Bone,BoxGeometry,BufferAttribute,Skeleton,SkinnedMesh,VectorKeyframeTrack} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {character} from '../src/model.js'
import {addInstance,sceneProject,updateInstance} from '../src/sceneModel.js'
import {animatedCopy} from '../src/sceneMotion.js'
import {scenePlayback} from '../src/sceneBuild.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {portableContent} from '../src/portableProject.js'
import {takeTime} from '../src/takeTiming.js'
import {walkPlayback} from '../src/walkPlayback.js'
import {checkAudioSource,sceneAudio} from '../src/takeAudio.js'
import {finishCapture,trackingReport} from '../src/videoCapture.js'
import {translator} from '../src/locale.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}

test('body dropouts distinguish fillable frames, long gaps and insufficient overall coverage in source time',()=>{
 const pose=[[0,0,0,1]]
 for(const fps of [12,24]){
  const count=fps*.75,raw=Array(4*fps).fill(pose).fill(null,fps,fps+count)
  const report=trackingReport(raw,4,fps,.25)
  assert.deepEqual(report.gaps,[{first:fps,count,from:1.25,to:2,long:false}])
  const filled=finishCapture(raw,4,fps,.25)
  assert.equal(filled.frames.length,fps*4)
  assert.deepEqual(filled.filledGaps,[{first:fps,count}])
  raw[fps+count]=null
  assert.throws(()=>finishCapture(raw,4,fps,.25),e=>{
   assert.match(e.message,/0\.75/)
   assert.equal(e.tracking.gaps[0].long,true)
   assert.equal(e.tracking.gaps[0].from,1.25)
   assert.ok(Math.abs(e.tracking.gaps[0].to-(2+1/fps))<1e-9)
   assert.equal(e.tracking.low,false)
   return true
  })
 }
 const sparse=Array.from({length:48},(_,i)=>i%2?pose:null)
 assert.throws(()=>finishCapture(sparse,4,12,3),e=>{
  assert.ok(e.tracking.low)
  assert.match(e.message,/65%/)
  assert.ok(e.tracking.gaps.every(g=>!g.long))
  assert.equal(e.tracking.gaps[0].from,3)
  return true
 })
 const edge=Array(20).fill(pose).fill(null,13)
 assert.equal(finishCapture(edge,1.65).tracked,13)
 assert.equal(trackingReport(edge,1.65,12,2).gaps[0].to,3.65)
})

const body=()=>({key:crypto.randomUUID()+'.glb',type:'glb',kind:'Body',name:'Actor.glb',
 enabled:true,position:[0,0,0],rotation:[0,0,0],scale:1,stage:3})
function addTake(scene,duration,startSeconds=0){
 const project=character('Actor')
 project.files=[body()]
 Object.assign(scene,addInstance(scene,project))
 const item=scene.instances.at(-1)
 const capture={duration,tracked:duration*12,frames:Array(duration*12).fill(null),fps:12,
  trim:{start:.25,end:duration+.25,video:'private.mov'},file:'private.mov',sync:{audio:true},coverage:{lips:12}}
 Object.assign(item,animatedCopy(item,body(),capture,new Set(['lips'])))
 if(startSeconds)item.motion.startSeconds=startSeconds
 return item
}

async function riggedClip(duration){
 const g=new BoxGeometry(),count=g.attributes.position.count
 g.setAttribute('skinIndex',new BufferAttribute(new Uint16Array(count*4),4))
 g.setAttribute('skinWeight',new BufferAttribute(Float32Array.from({length:count*4},(_,i)=>i%4===0?1:0),4))
 const mesh=new SkinnedMesh(g),bone=new Bone()
 bone.name='Hips'
 mesh.add(bone)
 mesh.bind(new Skeleton([bone]))
 const track=new VectorKeyframeTrack('Hips.position',[0,duration],[0,1,0,0,1+duration,0])
 const clip=new AnimationClip('Video motion',duration,[track])
 return new GLTFExporter().parseAsync(mesh,{binary:true,animations:[clip]})
}

test('takes hold both ends, survive portable reopening, and export separate timing on a shared scene clock',async()=>{
 const scene=sceneProject('Dialogue')
 const first=addTake(scene,3),reply=addTake(scene,2,2.5)
 assert.equal(scenePlayback(scene).duration,4.5)
 reply.enabled=false
 assert.equal(scenePlayback(scene).duration,3)
 reply.enabled=true
 const reopened=portableContent(JSON.parse(JSON.stringify(scene))).project
 assert.equal(scenePlayback(reopened).duration,4.5)
 const clips=new Map([[first.project.files[0].key,await riggedClip(3)],[reply.project.files[0].key,await riggedClip(2)]])
 const {blob}=await buildScenePackage(reopened,{revision:crypto.randomUUID(),read:async key=>clips.get(key)})
 const files=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 const manifest=JSON.parse(strFromU8(files['Scene.forma.json']))
 assert.equal(manifest.durationSeconds,4.5)
 assert.deepEqual(manifest.instances.map(i=>i.components[0].startSeconds),[0,2.5])
 assert.deepEqual(manifest.instances.map(i=>i.components[0].durationSeconds),[3,2])
 assert.doesNotMatch(JSON.stringify(manifest),/private\.mov|trim/)
 const {scene:mesh,animations}=await new GLTFLoader().parseAsync(files[manifest.assets[1].file].buffer,'')
 mesh.animations=animations
 const player=walkPlayback(mesh)
 for(const [time,y] of [[0,1],[2.5,1],[3.5,2],[6,3],[1,1]]){
  player.seek(Math.min(takeTime(reopened.instances[1].motion,time),player.duration-1e-6))
  assert.ok(Math.abs(mesh.getObjectByName('Hips').position.y-y)<1e-4)
 }
 player.dispose()
 assert.equal(takeTime(first.motion,4.5),3)
 const replacement=animatedCopy(reply,body(),{duration:1,fps:12,tracked:12,frames:Array(12)})
 assert.equal(replacement.motion.startSeconds,2.5)
})

test('reopened audio retains numeric source trim without media and rejects invalid timing',()=>{
 const scene=sceneProject('Speaker'),speaker=addTake(scene,4.5,2.5)
 assert.doesNotMatch(JSON.stringify(speaker.motion),/private\.mov/)
 speaker.motion.trim.path='private.mov'
 speaker.motion.filledGaps=[{first:12,count:3,path:'private.mov'}]
 const result=portableContent(scene).project
 assert.deepEqual(result.instances[0].motion.filledGaps,[{first:12,count:3}])
 assert.deepEqual(result.instances[0].motion.trim,{start:.25,end:4.75})
 assert.doesNotMatch(JSON.stringify(result),/private\.mov/)
 for(const patch of [{startSeconds:-.01},{startSeconds:'2.5'},{startSeconds:Infinity},{trim:{start:0,end:.2}},{trim:null}]){
  const motion={...speaker.motion,...patch}
  assert.throws(()=>updateInstance(scene,speaker.id,{motion}),/timing/)
  assert.throws(()=>portableContent({...scene,instances:[{...speaker,motion}]}),/video take/)
 }
 delete speaker.motion.startSeconds
 delete speaker.motion.trim
 assert.equal(scenePlayback(portableContent(scene).project).duration,4.5)
})

test('local audio reconnects at its trim, respects duplicated offsets, scrubbing, hidden actors and disposal',async t=>{
 const players=[],Audio=globalThis.Audio
 globalThis.Audio=class{
  constructor(src){this.src=src;this.paused=true;this.readyState=4;players.push(this)}
  play(){this.paused=false;return Promise.resolve()}
  pause(){this.paused=true}
  removeAttribute(){delete this.src}
  load(){}
 }
 t.after(()=>{if(Audio)globalThis.Audio=Audio;else delete globalThis.Audio})
 const revoke=t.mock.method(URL,'revokeObjectURL')
 const file=new Blob(['local audio'])
 const scene=sceneProject('Speaker')
 addTake(scene,4.5,2.5)
 const speaker=portableContent(scene).project.instances[0]
 const {trim}=speaker.motion,key=speaker.project.files[0].key
 const controller=new AbortController()
 const check=duration=>{
  const result=checkAudioSource(file,trim.end,controller.signal)
  const media=players.pop()
  media.duration=duration
  media.onloadedmetadata()
  return result
 }
 await assert.rejects(check(3),/ends before/)
 await check(5)
 const bank=sceneAudio()
 t.after(()=>bank.dispose())
 assert.ok(!bank.has(key))
 bank.connect(key,file,trim,assert.fail)
 assert.ok(bank.has(key))
 const duplicate={...speaker,motion:{...speaker.motion,startSeconds:6}}
 bank.update([speaker,speaker,duplicate],true)
 assert.equal(players.length,2)
 bank.sync(2,true)
 assert.ok(players.every(p=>p.paused))
 bank.sync(2.5,true)
 assert.equal(players[0].currentTime,.25)
 players[0].currentTime=.51
 assert.equal(bank.sync(2.75,true),2.76)
 bank.sync(6.99,true)
 assert.ok(Math.abs(players[0].currentTime-4.74)<1e-6)
 assert.ok(Math.abs(players[1].currentTime-1.24)<1e-6)
 bank.sync(7,true)
 assert.ok(players[0].paused&&!players[1].paused)
 bank.sync(3,true)
 assert.equal(players[0].currentTime,.75)
 assert.ok(players[1].paused)
 bank.update([{...speaker,enabled:false}],true)
 assert.ok(players.every(p=>p.paused&&!p.src))
 bank.update([],false)
 assert.ok(!bank.has(key))
 assert.equal(revoke.mock.callCount(),4)
})

test('timing and tracking actions translate in both languages',()=>{
 for(const label of ['Jump to gap','Start after','End before','Reconnect audio','Take start (s)','Play with audio']){
  assert.equal(translator('en')(label),label)
  assert.notEqual(translator('es')(label),label)
 }
})
