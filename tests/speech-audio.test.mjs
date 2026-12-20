import test from 'node:test'
import assert from 'node:assert/strict'
import {analyzeSpeech,speechAudio} from '../src/speechAudio.js'

const opts={start:0,end:2,fps:24}
const silent={energy:0,voiced:0,bright:0,sibilant:0,attack:0}
function signal(rate){
 const sine=(hz,t)=>Math.sin(2*Math.PI*hz*t)
 return Float32Array.from({length:rate*2},(_,i)=>{
  const t=i/rate
  if(t>=.25&&t<.75)return .2*sine(180,t)+.1*sine(360,t)
  if(t>=1.125&&t<1.625)return .22*sine(3700,t)+.08*sine(4600,t)
  return 0
 })
}

test('speech features follow onsets, pauses, low harmonics and bright bursts at each capture time',()=>{
 for(const rate of [16000,44100,48000]){
  const cues=analyzeSpeech(signal(rate),rate,opts)
  assert.equal(cues.length,48)
  assert.deepEqual(cues[0],silent)
  assert.ok(cues[6].attack>.75&&cues[6].energy>.55)
  assert.ok(cues[11].voiced>.95&&cues[11].sibilant<.05&&cues[11].bright<.05)
  assert.deepEqual(cues[22],silent)
  assert.ok(cues[32].sibilant>.8&&cues[32].bright>.8&&cues[32].voiced<.1)
  assert.deepEqual(cues[46],silent)
  assert.ok(cues.every(cue=>Object.values(cue).every(x=>x>=0&&x<=1)))
 }
})

test('selected intervals exclude nearby words and preserve the video time grid after the audio ends',()=>{
 const pcm=signal(16000)
 assert.equal(analyzeSpeech(pcm,16000,{...opts,start:.75,end:1.125}),null)
 const cues=analyzeSpeech(pcm,16000,{start:1,end:2.05,fps:12})
 assert.equal(cues.length,13)
 assert.ok(cues[5].sibilant>.8)
 assert.deepEqual(cues[12],silent)
 assert.equal(analyzeSpeech(pcm,16000,{...opts,start:2,end:3}),null)
})

test('silence, mains hum and steady broadband noise allow visual-only tracking',()=>{
 const pcm=new Float32Array(32000)
 assert.equal(analyzeSpeech(pcm,16000,opts),null)
 for(const hz of [50,60]){
  for(let i=0;i<pcm.length;i++)pcm[i]=.18*Math.sin(2*Math.PI*hz*i/16000)
  assert.equal(analyzeSpeech(pcm,16000,opts),null)
 }
 let seed=17
 for(let i=0;i<pcm.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0
  pcm[i]=(seed/2**32-.5)*.1
 }
 assert.equal(analyzeSpeech(pcm,16000,opts),null)
})

test('browser decoder uses a local trim and both channels, with a safe fallback for unsupported or large files',async t=>{
 const saved=globalThis.OfflineAudioContext
 t.after(()=>{if(saved)globalThis.OfflineAudioContext=saved;else delete globalThis.OfflineAudioContext})
 const channel=signal(16000)
 globalThis.OfflineAudioContext=class{
  async decodeAudioData(data){
   if(!data.byteLength)throw Error('No audio track')
   return {sampleRate:16000,length:channel.length,duration:2,numberOfChannels:2,
    getChannelData:i=>i===1?channel:new Float32Array(channel.length)}
  }
 }
 let reads=0
 const file={size:2048,arrayBuffer:async()=>{reads++;return new ArrayBuffer(2048)}}
 const cues=await speechAudio(file,{...opts,start:1})
 assert.equal(cues.length,24)
 assert.ok(cues[6].sibilant>.8)
 assert.equal(await speechAudio({...file,size:140*1024**2},opts),null)
 assert.equal(await speechAudio(file,{...opts,duration:600}),null)
 assert.equal(reads,1)
 assert.equal(await speechAudio({...file,arrayBuffer:async()=>new ArrayBuffer(0)},opts),null)
})

test('cancelling audio analysis rejects promptly even if decoding has not returned',async t=>{
 const saved=globalThis.OfflineAudioContext
 t.after(()=>{if(saved)globalThis.OfflineAudioContext=saved;else delete globalThis.OfflineAudioContext})
 const controller=new AbortController()
 globalThis.OfflineAudioContext=class{
  decodeAudioData(){
   controller.abort()
   return new Promise(()=>{})
  }
 }
 const file={size:1,arrayBuffer:async()=>new ArrayBuffer(1)}
 await assert.rejects(speechAudio(file,{...opts,signal:controller.signal}),{name:'AbortError'})
})
