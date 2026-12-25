import {dialogueRecord} from './dialogueSettings.js'
import {syncPerformance} from './speechSync.js'

export const dialogueFps=24
const clamp=v=>Math.max(0,Math.min(1,v))
const quiet={energy:0,bright:0,sibilant:0,voiced:0,attack:0}

// Match the existing pose solver's hip-relative, Y-up coordinate system.
// Keep the feet planted. A measured stress can lift a forearm or tilt the
// head independently of what the mouth is doing.
function speechPose({nod,Left,Right}){
 const p=Array.from({length:33},()=>[0,0,0,0])
 const put=(i,x,y,z)=>{p[i]=[x,y,z,1]}
 put(0,.022*(Left-Right),.747-.041*nod,.118)
 for(const i of [0,1]){
  const sign=i?-1:1,hand=i?Right:Left
  put(7+i,sign*.077,.753,0)
  put(11+i,sign*.19,.503+.016*hand,0)
  put(13+i,sign*(.237+.09*hand),.201+.10*hand,.036+.09*hand)
  put(15+i,sign*(.253+.055*hand),-.032+.51*hand,.124+.245*hand)
  put(23+i,sign*.09,0,0)
  put(25+i,sign*.104,-.43,.025)
  put(27+i,sign*.12,-.825,0)
  put(29+i,sign*.12,-.89,-.06)
  put(31+i,sign*.128,-.89,.128)
 }
 return p
}
function pulse(time,at,duration){
 const d=Math.abs(time-at)*2/duration
 return d>=1?0:.5+.5*Math.cos(Math.PI*d)
}

// Input is speech evidence from speechAudio, never the original samples.
// Stress drives a few separated gestures, not an arm movement per syllable.
export function dialogueBeats(levels){
 const beats=[]
 let last=-Infinity
 for(let i=0;i<levels.length;i++){
  const sample=levels[i]
  if(sample.energy<.28||i-last<dialogueFps*.56)continue
  if(sample.attack<.24&&sample.energy<.78)continue
  if(i>0&&sample.attack<.24&&sample.energy<=levels[i-1].energy)continue
  beats.push({time:i/dialogueFps,amount:clamp(.5*sample.attack+.68*sample.energy)})
  last=i
 }
 return beats
}

export function dialogueCapture(levels,trim,options,support){
 const settings=dialogueRecord(options)
 const {start,end}=trim,duration=end-start,fps=dialogueFps
 const count=Math.ceil(duration*fps-1e-6)
 if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||duration<.49999||duration>30.00001||
    levels?.length!==count||!levels.some(s=>s.energy>0))throw Error('Choose 0.5 to 30 seconds of audible dialogue.')
 const beats=dialogueBeats(levels)
 const useBody=!!(support.body&&(settings.style!=='none'&&settings.gesture||
  settings.cues.some(c=>['Left','Right','nod'].includes(c.type)&&c.time<=duration)))
 const lips=!!support.lipSync,face=!!support.face
 const offset=Math.round(settings.offset*fps/1000)
 const timed=levels.map((_,i)=>levels[i-offset]??quiet)
 const frames=[],samples=[],accents=[],coverage={}
 for(let i=0;i<count;i++){
  const time=i/fps
  const {energy,bright,voiced,sibilant}=timed[i]
  const strength=settings.mouth/100
  const voicedEnergy=energy*voiced
  const round=clamp(strength*voicedEnergy*(1-bright)*.72)
  const jawOpen=clamp(strength*energy*(.23+.47*voiced+.1*bright)*(1-.73*sibilant))
  const scores={
   jawOpen,mouthFunnel:round,mouthPucker:.65*round,
   browInnerUp:0,mouthClose:0
  }
  let stress=0,nod=0,Left=0,Right=0
  for(const [n,beat] of beats.entries()){
   const accent=beat.amount*pulse(time,beat.time+.09,.48)
   stress=Math.max(stress,accent)
   if(settings.style==='none')continue
   const amount=settings.gesture/100
   nod=Math.max(nod,amount*accent)
   if(settings.style==='hands'){
    const lift=amount*beat.amount*pulse(time,beat.time+.12,.94)
    if(n%2)Left=Math.max(Left,lift)
    else Right=Math.max(Right,lift)
   }
  }
  const mood=settings.expression/100
  const inner=mood*(.3+.7*stress)
  scores.browInnerUp=settings.mood==='surprised'?inner:.26*stress*mood
  for(const side of ['Left','Right']){
   scores['mouthStretch'+side]=clamp(strength*energy*bright*.46)
   scores['mouthSmile'+side]=settings.mood==='warm'?mood*(.33+.36*energy):0
   scores['browDown'+side]=settings.mood==='serious'?inner:0
   scores['eyeWide'+side]=settings.mood==='surprised'?.7*inner:0
   scores['eyeBlink'+side]=mood*pulse(time,2.3+3.4*Math.round((time-2.3)/3.4),.22)
  }
  for(const cue of settings.cues){
   const w=cue.strength/100*pulse(time,cue.time,cue.duration)
   if(!w)continue
   const set=(name,n)=>{scores[name]=scores[name]*(1-w)+w*n}
   if(cue.type==='closed'||cue.type==='open'||cue.type==='round'){
    set('jawOpen',cue.type==='closed'?0:cue.type==='open'?.93:.39)
    set('mouthPucker',cue.type==='round'?.71:0)
    set('mouthFunnel',cue.type==='round'?.94:0)
    for(const side of ['Left','Right'])set('mouthStretch'+side,0)
   }else if(cue.type==='smile'){set('mouthSmileLeft',1);set('mouthSmileRight',1)}
   else if(cue.type==='brow')set('browInnerUp',1)
   else if(cue.type==='nod')nod=Math.max(nod,w)
   else if(cue.type==='Left')Left=Math.max(Left,w)
   else if(cue.type==='Right')Right=Math.max(Right,w)
  }
  // Keep the original cues for articulated scans. Their own solver can
  // layer these accents without replacing the actor's walk or hand keys.
  const accent={nod,Left,Right}
  accents.push(accent)
  frames.push(useBody?speechPose(accent):null)
  samples.push({face:scores,mouth:{gap:scores.jawOpen*.37,width:.52,quality:.45}})
 }
 const capture={dialogue:settings,trim:{start,end},duration,fps,frames,accents,body:useBody,tracked:useBody?count:0,coverage}
 if(lips||face){
  capture.face=syncPerformance(samples,timed,{face,lipSync:lips,tongue:lips&&support.tongue})
  if(face)coverage.face=count
  if(lips)coverage.lips=count
  capture.sync={audio:true,tongue:lips&&support.tongue}
 }
 return capture
}
