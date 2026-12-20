const clamp=x=>Math.min(1,Math.max(0,x))
const rate=16000,maxDuration=300

// Two-pole low/high-pass filters for measuring broad bands. The waveform
// stays in the browser and only the per-frame measurements leave this file.
function filter(sampleRate,hz,high=false){
 const f=Math.tan(Math.PI*hz/sampleRate),d=1+Math.SQRT2*f+f*f
 const a=(high?1:f*f)/d,b=2*(f*f-1)/d,c=(1-Math.SQRT2*f+f*f)/d
 let x1=0,x2=0,y1=0,y2=0
 return x=>{
  const y=a*(x+(high?-2:2)*x1+x2)-b*y1-c*y2
  x2=x1;x1=x;y2=y1;y1=y
  return y
 }
}

// Compare cycles of the low band over plausible voice periods. A steady
// hiss can be loud without having the repeating waveform of an open vowel.
function periodicity(low,hz){
 let best=0
 for(let lag=Math.ceil(hz/425);lag<=Math.min(hz/75,low.length*.6);lag++){
  let cross=0,energy=0
  for(let i=lag;i<low.length;i++){
   const a=low[i-lag],b=low[i]
   cross+=a*b
   energy+=a*a+b*b
  }
  best=Math.max(best,2*cross/(energy+1e-10))
 }
 return clamp((best-.38)/.5)
}

// A sample at t matches the video frame at t. Clip the analysis windows to
// the selected interval so a nearby word outside a trim never drives a lip.
export function analyzeSpeech(samples,sampleRate,{start,end,fps}){
 if(!samples?.length||!(sampleRate>=8000&&sampleRate<=192000&&fps>0&&fps<=120&&
  start>=0&&end>start&&end-start<=30.001))return null
 const startAt=Math.round(start*sampleRate),stopAt=Math.min(samples.length,Math.round(end*sampleRate))
 if(startAt>=stopAt)return null
 const count=Math.ceil((end-start)*fps-1e-6),step=sampleRate/fps
 const half=Math.round(Math.max(.022*sampleRate,step/2))
 const down=Math.max(1,Math.floor(sampleRate/4000))
 const clean=filter(sampleRate,105,true),low=filter(sampleRate,1050)
 const high=filter(sampleRate,Math.min(3400,sampleRate*.39),true)
 const size=stopAt-startAt
 const body=new Float32Array(size),bass=new Float32Array(size),hiss=new Float32Array(size)
 for(let i=0;i<size;i++){
  const x=clean(samples[startAt+i])
  body[i]=x;bass[i]=low(x);hiss[i]=high(x)
 }
 const levels=[]
 for(let k=0;k<count;k++){
  const center=Math.round(k*step),from=Math.max(0,center-half),to=Math.min(size,center+half)
  let rawPower=0,power=0,lowPower=0,highPower=0
  const pitch=[]
  for(let i=from;i<to;i++){
   rawPower+=samples[startAt+i]**2
   power+=body[i]**2;lowPower+=bass[i]**2;highPower+=hiss[i]**2
   if((i-from)%down===0)pitch.push(bass[i])
  }
  // Strong low-frequency hum is periodic too. Exclude rumble before
  // deriving the local loudness scale, and never extend a short track.
  const rms=center>=size||power<.14*rawPower?0:Math.sqrt(power/Math.max(1,to-from))
  const ratio=lowPower/(power+1e-10)
  const voiced=periodicity(pitch,sampleRate/down)*clamp(ratio*4)
  const bright=clamp((.92-ratio)/.77)
  const sibilant=clamp((highPower/(power+1e-10)-.13)/.47)*(1-.75*voiced)
  levels.push({rms,voiced,bright,sibilant})
 }
 const sorted=levels.map(f=>f.rms).sort((a,b)=>a-b)
 const quiet=sorted[Math.floor(count*.12)]
 const loud=Math.max(sorted[Math.floor(count*.94)],sorted.at(-1)*.35)
 if(!(loud>.001))return null
 // A high, flat noise floor should not make the jaw chatter continuously.
 if(quiet>loud*.68&&!levels.some(f=>f.voiced>.5&&f.rms>quiet*.5))return null
 const floor=Math.max(.0008,Math.min(quiet*1.5,loud*.45))
 let last=0
 return levels.map(({rms,voiced,bright,sibilant},i)=>{
  const energy=Math.sqrt(clamp((rms-floor)/(loud-floor)))
  const attack=i?clamp((energy-last)*1.6):0
  last=energy
  const gate=clamp(energy*4)
  return {energy,voiced:voiced*gate,sibilant:sibilant*gate,bright:bright*gate,attack}
 })
}

// decodeAudioData needs the complete container. Bound that optional pass
// independently of the 30-second trim. Visual sync still works on larger,
// silent, and browser-playable files whose audio cannot be decoded here.
export async function speechAudio(file,{start,end,fps,signal,duration}){
 signal?.throwIfAborted()
 if(!file?.size||file.size>128*1024**2||duration>maxDuration||end>maxDuration||
    typeof OfflineAudioContext==='undefined')return null
 let cancel,timer
 try{
  const fallback=new Promise(resolve=>{
   cancel=()=>resolve(null)
   signal?.addEventListener('abort',cancel,{once:true})
   timer=setTimeout(cancel,15000)
  })
  const raw=await Promise.race([file.arrayBuffer(),fallback])
  signal?.throwIfAborted()
  if(!raw)return null
  const context=new OfflineAudioContext(1,1,rate)
  const audio=await Promise.race([context.decodeAudioData(raw),fallback])
  signal?.throwIfAborted()
  if(!audio?.numberOfChannels||audio.duration>maxDuration)return null
  const first=Math.round(start*audio.sampleRate),stop=Math.min(audio.length,Math.round(end*audio.sampleRate))
  if(first>=stop)return null
  const samples=new Float32Array(stop-first)
  for(let c=0;c<audio.numberOfChannels;c++){
   const track=audio.getChannelData(c)
   for(let i=0;i<samples.length;i++)samples[i]+=track[first+i]/audio.numberOfChannels
  }
  return analyzeSpeech(samples,audio.sampleRate,{start:0,end:end-start,fps})
 }catch{
  signal?.throwIfAborted()
  return null
 }finally{
  clearTimeout(timer)
  signal?.removeEventListener('abort',cancel)
 }
}
