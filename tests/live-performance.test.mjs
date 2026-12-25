import test from 'node:test'
import assert from 'node:assert/strict'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {previewDriver} from '../src/performancePreview.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {dialogueCapture} from '../src/dialogueCapture.js'
import {dialogueDefaults,dialogueRecord} from '../src/dialogueSettings.js'
import {cameraStream,liveDetails,trackedSample,webcamTake} from '../src/webcamCapture.js'
import {animatedCopy,clearMotion} from '../src/sceneMotion.js'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {sceneAudio} from '../src/takeAudio.js'
import {portableContent} from '../src/portableProject.js'
import {checkAsset} from '../server/app.mjs'

// Numerical observations only. No sound, microphone or camera required.
const silent={energy:0,voiced:0,bright:0,sibilant:0,attack:0}
const stress={energy:.8,voiced:.92,bright:.43,sibilant:.1,attack:.74}
const levels=Array.from({length:24},(_,i)=>i>=6&&i<14?stress:silent)
const trim={start:3,end:4}
const opts={body:true,face:true,fingers:true,lipSync:true,tongue:true,handSides:['Left','Right']}
const settings={...bodyDefaults,detail:'game'}
const cue=(type,time=.5)=>({type,time,strength:100,duration:.32})
const dialogue={...dialogueDefaults,cues:[cue('closed'),cue('Left'),cue('smile'),cue('nod')]}
const make=(options=dialogue,support=opts)=>dialogueCapture(levels,trim,options,support)
const file=(extra={})=>({key:crypto.randomUUID()+'.glb',type:'glb',name:'Body.glb',kind:'Body',stage:3,enabled:true,
 scale:1,position:[0,0,0],rotation:[0,0,0],...extra})

test('speech evidence drives speech shapes, emphasis, expressions and independent editable cues',()=>{
 const result=make(),original=make(dialogueDefaults)
 assert.equal(result.face.length,24)
 assert.equal(result.face[0].jawOpen,0)
 assert.ok(result.face[6].jawOpen>.3)
 assert.ok(result.face[6].viseme_aa>0)
 assert.ok(result.face[6].tongueUp>0)
 assert.ok(result.face[12].jawOpen===0&&original.face[12].jawOpen>.3)
 assert.equal(result.face[12].mouthSmileLeft,1)
 assert.ok(result.frames[12][15][1]>original.frames[12][15][1])
 assert.ok(result.frames[12][0][1]<original.frames[12][0][1])
 assert.equal(make({...dialogueDefaults,offset:125}).face[6].jawOpen,0)
 assert.equal(make({...dialogueDefaults,mouth:0}).face[6].jawOpen,0)
 assert.ok(make({...dialogueDefaults,cues:[cue('round')]}).face[12].mouthFunnel>.8)
 assert.equal(make({...dialogueDefaults,style:'none'}).body,false)
 assert.equal(make(dialogue,{body:true}).face,undefined)
 assert.equal(make(dialogue,{lipSync:true}).body,false)
 assert.throws(()=>dialogueCapture(levels.map(()=>silent),trim,dialogue,opts),/audible/)
})

test('dialogue edit settings persist but file names, raw evidence, and audio links are never serialized',()=>{
 const safe=dialogueRecord({...dialogue,privateFile:'hidden.wav',levels})
 assert.deepEqual(safe,dialogue)
 for(const invalid of [{gesture:Infinity},{mood:'invalid'},{offset:-400},{cues:[cue('unknown')]},
  {cues:[cue('smile',300)]},{cues:Array(49).fill(cue('nod'))}])
  assert.throws(()=>dialogueRecord({...dialogue,...invalid}),/dialogue/)
 const source={...character('Fixture'),files:[file({bodySettings:settings,generatedBy:'local'})]}
 const scene=sceneProject('Stage')
 Object.assign(scene,addInstance(scene,source))
 const item=scene.instances[0]
 const attached=animatedCopy(item,file(),make(),new Set(['face','lips','tongue']))
 Object.assign(item,attached)
 item.motion.startSeconds=5
 const replace=animatedCopy(item,file(),make(),new Set(['face','lips','tongue']))
 assert.equal(replace.motion.startSeconds,5)
 assert.equal(clearMotion(item).project.files[0].key,source.files[0].key)
 const links=sceneAudio(),key=item.project.files[0].key,ref={name:'private.wav'}
 links.connect(key,ref,trim)
 assert.equal(links.file(key),ref)
 const copy=portableContent(scene).project
 const saved=copy.instances[0].motion
 assert.deepEqual(saved.dialogue,dialogue)
 assert.equal(saved.sync.audio,true)
 assert.equal(saved.startSeconds,5)
 assert.deepEqual(saved.trim,trim)
 assert.ok(!JSON.stringify(copy).includes('private.wav'))
 links.dispose()
 assert.equal(links.file(key),undefined)
})

function hand(curled){
 const result=[[0,0,0],[-.02,.02,0],[-.04,.04,0],[-.05,.05,0],[-.06,.06,.01]]
 for(let j=0;j<4;j++){
  const x=-.03+.02*j
  result.push([x,.09,0])
  for(let k=0;k<3;k++){
   const [,y,z]=result.at(-1),a=curled&&j===0?[1,2.4,3.2][k]:0
   result.push([x,y+.024*Math.cos(a),z+.024*Math.sin(a)])
  }
 }
 return result
}
function cameraSamples(){
 const source=make()
 return [0,.08,.17,.26,.41,.51,.66,.75,.83,.91].map(time=>{
  const i=Math.round(time*24)
  return {time,body:source.frames[i],face:source.face[i],mouth:{quality:.9,gap:source.face[i].jawOpen*.3,width:.52},
   hands:{Left:{world:hand(i>=10)},Right:{world:hand(false)}}}
 })
}
test('webcam preview drives the original body, face and curled fingers reversibly',()=>{
 const {root,bones}=rigBody(bodyModel(settings),settings)
 const apply=previewDriver(root,opts,'local',settings)
 const samples=cameraSamples()
 const tip=root.getObjectByName('LeftHandIndex2')
 let mesh
 root.traverse(o=>{if(o.morphTargetDictionary?.jawOpen!=null)mesh=o})
 const mouth=()=>mesh.morphTargetInfluences[mesh.morphTargetDictionary.jawOpen]
 const show=i=>apply(liveDetails(samples[i],opts))
 show(0)
 const arm=bones.LeftUpperArm.quaternion.clone(),finger=tip.quaternion.clone()
 assert.equal(mouth(),0)
 show(3);assert.ok(mouth()>.1)
 show(5)
 assert.ok(tip.quaternion.angleTo(finger)>.3)
 assert.ok(bones.LeftUpperArm.quaternion.angleTo(arm)>.1)
 show(0)
 assert.ok(tip.quaternion.angleTo(finger)<.001)
 assert.ok(bones.LeftUpperArm.quaternion.angleTo(arm)<.001)
 assert.equal(mouth(),0)
})
test('camera resampling uses wall time and detects stalls and unavailable channels',()=>{
 const capture=webcamTake(cameraSamples(),1,opts)
 assert.equal(capture.frames.length,12)
 assert.equal(capture.duration,1)
 assert.equal(capture.coverage.Left,12)
 assert.equal(capture.coverage.face,12)
 assert.equal(capture.sync.audio,false)
 assert.equal(capture.webcam,true)
 assert.equal(derived(capture).motion.webcam,true)
 function derived(c){return animatedCopy({project:{...character('Actor'),files:[file()]}},file(),c,new Set(['face','lips','Left','Right']))}
 assert.throws(()=>webcamTake([],1,opts),/half a second/)
 assert.throws(()=>webcamTake(cameraSamples(),3,opts),/coverage|lost/)
 assert.throws(()=>webcamTake([{time:0},{time:.42}],.7,{body:false,face:true}),/detected/)
 const noRig=trackedSample({hands:{Right:{world:hand(false)},Left:{world:hand(true)}}},{fingers:true,handSides:['Left']})
 assert.deepEqual(Object.keys(noRig.hands),['Left'])
})

test('camera never requests audio and release covers late permission and cancellation',async()=>{
 let stopped=0
 const stream={getTracks:()=>[{stop(){stopped++}}]}
 const media={async getUserMedia(options){assert.equal(options.audio,false);return stream}}
 const active=new AbortController()
 assert.equal(await cameraStream(media,active.signal),stream)
 active.abort();assert.equal(stopped,1)
 const pending=new AbortController()
 const request=cameraStream(media,pending.signal)
 pending.abort()
 await assert.rejects(request,{name:'AbortError'})
 assert.equal(stopped,2)
})

test('dialogue and webcam recordings export self-contained GLB takes with playable skeletal and expression curves',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>delete globalThis.FileReader)
 }
 const body=file({generatedBy:'local',bodySettings:settings})
 const bytes=await new GLTFExporter().parseAsync(bodyModel(settings),{binary:true})
 for(const take of [make(),webcamTake(cameraSamples(),1,opts)]){
  let bound
  const result=await retargetMotion(bytes,body,take,set=>bound=set)
  checkAsset('glb',Buffer.from(result))
  const {animations:[clip]}=await new GLTFLoader().parseAsync(result,'')
  assert.ok(clip.validate())
  assert.equal(clip.duration,1)
  assert.ok(clip.tracks.some(t=>t.name.endsWith('morphTargetInfluences')))
  assert.ok(clip.tracks.some(t=>t.name.includes('LeftUpperArm')))
  assert.ok(bound.has('face')&&bound.has('lips'))
  if(take.webcam)assert.ok(bound.has('Left')&&clip.tracks.some(t=>t.name.includes('LeftHandIndex')))
 }
})
