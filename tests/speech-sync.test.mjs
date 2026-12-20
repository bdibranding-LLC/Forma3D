import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Mesh} from 'three'
import {mouthPatch,syncPerformance} from '../src/speechSync.js'
import {finishDetails} from '../src/detailCapture.js'
import {expressionTracks} from '../src/expressionTracks.js'
import {animatedCopy} from '../src/sceneMotion.js'
import {finishCapture} from '../src/videoCapture.js'
import {takeAudio} from '../src/takeAudio.js'

const sync={face:true,lipSync:true,tongue:true}
const aa={energy:1,voiced:1,sibilant:0,bright:0,attack:0}
const ss={energy:.87,voiced:0,sibilant:1,bright:.95,attack:.7}
const sample=(gap,extra={})=>({
 face:{jawOpen:.52,mouthSmileLeft:.65,mouthSmileRight:.32,eyeBlinkLeft:1,mouthLowerDownLeft:.2},
 mouth:{width:.55,quality:1,gap,...extra}
})

test('voiced lip closures stay closed between vowels, with simultaneous smile and blink',()=>{
 const clip=finishDetails([sample(.25),sample(.003),sample(.31)],{...sync,audio:[aa,aa,aa]})
 assert.deepEqual(clip.coverage,{face:3,lips:3})
 const [before,closed,after]=clip.face
 assert.ok(before.jawOpen>.5&&after.jawOpen>.5)
 assert.equal(closed.jawOpen,0)
 assert.equal(closed.mouthLowerDownLeft,0)
 assert.equal(closed.tongueOut+closed.tongueUp+closed.tongueDown,0)
 assert.ok(closed.mouthPressLeft>.3)
 assert.equal(closed.eyeBlinkLeft,1)
 assert.equal(closed.mouthSmileLeft,.65)
 assert.equal(closed.mouthSmileRight,.32)
})

test('audio shapes consonants while visible speech continues without it',()=>{
 const [vowel,hiss]=syncPerformance([sample(.27),sample(.27)],[aa,ss],sync)
 assert.ok(hiss.tongueUp>vowel.tongueUp+.4)
 assert.ok(hiss.tongueDown<vowel.tongueDown)
 assert.ok(hiss.jawOpen<vowel.jawOpen&&hiss.mouthStretchLeft>vowel.mouthStretchLeft)
 const silent=syncPerformance([sample(.29),{},sample(0)],null,sync)
 assert.ok(silent[0].jawOpen>.3&&silent[0].tongueDown>0)
 assert.equal(silent[1],null)
 assert.equal(silent[2].jawOpen,0)
 assert.equal(syncPerformance([{}],[aa],sync)[0],null)
})

test('visible tongue can move side to side independently of the jaw and teeth',()=>{
 const patch=side=>{
  const data=new Uint8ClampedArray(24*12*4)
  for(let i=0;i<288;i++){
   const inside=side===1?i%24>=8:i%24<16
   data.set(inside?[179,78,94,255]:[218,211,202,255],4*i)
  }
  return mouthPatch(data)
 }
 const [left,right]=syncPerformance([sample(.4,patch(1)),sample(.4,patch(-1))],null,sync)
 assert.ok(left.tongueLeft>.5&&right.tongueRight>.5)
 assert.equal(left.tongueRight+right.tongueLeft,0)
 assert.equal(left.jawOpen,right.jawOpen)
 assert.ok(left.tongueOut>.5)
 const dark=new Uint8ClampedArray(24*12*4).fill(11)
 assert.equal(mouthPatch(dark).visible,0)
 assert.equal(mouthPatch(dark.fill(210)).visible,0)
})

test('facial, speech and tongue switches isolate tracks and never retain audio in the project',()=>{
 const list=[sample(.31),sample(.22)]
 const expressions=finishDetails(list,{...sync,lipSync:false})
 assert.equal(expressions.face[0].jawOpen,undefined)
 assert.equal(expressions.face[0].eyeBlinkLeft,1)
 assert.equal(expressions.sync,undefined)
 const lips=finishDetails(list,{...sync,face:false,tongue:false,audio:[aa,ss]})
 assert.equal(lips.face[0].eyeBlinkLeft,undefined)
 assert.equal(lips.face[0].tongueOut,undefined)
 assert.equal(lips.face[0].mouthSmileLeft,undefined)
 const take={...lips,body:false,frames:[null,null],duration:1,fps:2,tracked:0}
 const {motion}=animatedCopy({project:{source:'brandon',files:[]}}, {kind:'Body'},take,new Set(['lips']))
 assert.deepEqual(motion.channels,{lips:2})
 assert.deepEqual(motion.sync,{audio:true,tongue:null})
 assert.equal('face' in motion,false)
 assert.equal('audio' in motion,false)
 const actor={project:{source:'brandon',files:[]}}
 const unsupported=animatedCopy(actor,{},take,new Set(['Left']))
 assert.equal(unsupported.motion.channels.lips,null)
 assert.equal(unsupported.motion.sync.audio,false)
 const unseen=animatedCopy(actor,{},{...take,coverage:{lips:0}})
 assert.equal(unseen.motion.channels.lips,0)
 assert.equal(unseen.motion.sync,undefined)
})

test('imported vowel controls receive speech when available without doubling a jaw rig',()=>{
 const root=new Group()
 const add=names=>{
  const m=new Mesh()
  m.morphTargetDictionary=Object.fromEntries(names.map((n,i)=>[n,i]))
  m.morphTargetInfluences=names.map(()=>0)
  root.add(m)
 }
 add(['viseme_aa','vrc.v_ss','viseme_PP','CharacterStyle'])
 add(['jawOpen','viseme_aa','tongueUp','eyeBlinkLeft'])
 const bound=new Set()
 const first=sample(.3)
 first.face.mouthSmileLeft=first.face.mouthSmileRight=0
 const poses=syncPerformance([first,sample(.3),sample(.01)],[aa,ss,aa],sync)
 const [vowels,rig]=expressionTracks(root,poses,new Float32Array([0,.1,.2]),null,bound)
 assert.ok(vowels.values[0]>.5&&vowels.values[5]>.65&&vowels.values[10]>.1)
 assert.equal(vowels.values[3],0)
 assert.ok(rig.values[0]>.3&&rig.values[6]>.4)
 assert.equal(rig.values[1],0)
 assert.deepEqual(bound,new Set(['tongue','lips','face']))
})

test('the whole performance shares the same sample grid with body and hands',()=>{
 const points=Array.from({length:33},()=>[1,2,3,1])
 const take=finishCapture([...Array(16).fill(points),...Array(16).fill(null),...Array(16).fill(points)],2,24)
 assert.equal(take.fps,24)
 assert.equal(take.frames.length,48)
 assert.equal(take.tracked,32)
})

test('source sound follows the selected trim, drift, pause and loop without retaining a media URL',t=>{
 let track
 class FakeAudio{
  constructor(src){this.src=src;this.paused=true;track=this}
  play(){this.paused=false;return Promise.resolve()}
  pause(){this.paused=true}
  removeAttribute(){delete this.src}
  load(){}
 }
 t.mock.method(globalThis.URL,'createObjectURL',()=> 'blob:preview')
 const revoke=t.mock.method(globalThis.URL,'revokeObjectURL',()=>{})
 const audio=globalThis.Audio
 globalThis.Audio=FakeAudio
 t.after(()=>{if(audio)globalThis.Audio=audio;else delete globalThis.Audio})
 const source=takeAudio({},3,7,assert.fail)
 source.sync(.7,true)
 assert.equal(track.currentTime,3.7)
 track.readyState=4
 track.currentTime=3.75
 assert.equal(source.sync(.81,true),.75)
 track.seeking=true
 assert.equal(source.sync(.82,true),undefined)
 track.seeking=false
 source.sync(2.1,true)
 assert.equal(track.currentTime,5.1)
 source.sync(.04,true)
 assert.equal(track.currentTime,3.04)
 source.sync(4.1,true)
 assert.ok(track.paused)
 source.dispose()
 assert.equal(revoke.mock.calls[0].arguments[0],'blob:preview')
})
