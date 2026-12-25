// A local seekable WebM. The browser supplies complete VP8 and Opus packets.
// Store cluster payloads as Blob slices so final assembly never concatenates
// the render into another movie-sized typed array.
function bytes(n,width=1){
 while(n>=256**width)width++
 const out=new Uint8Array(width)
 for(let i=width-1;i>=0;i--){out[i]=n%256;n=Math.floor(n/256)}
 return out
}
function size(n){
 let width=1
 while(n>=128**width-1)width++
 const a=bytes(n,width)
 a[0]|=128>>(width-1)
 return a
}
function float(n){
 const a=new Uint8Array(8)
 new DataView(a.buffer).setFloat64(0,n)
 return a
}
function element(id,...parts){
 const data=new Blob(parts.map(p=>typeof p==='number'?bytes(p):p))
 return new Blob([bytes(id),size(data.size),data])
}
export function movieWebm({width,height,fps,frames,packets}){
 const e=element
 const header=e(0x1a45dfa3,e(0x4286,1),e(0x42f7,1),e(0x42f2,4),e(0x42f3,8),
  e(0x4282,'webm'),e(0x4287,4),e(0x4285,2))
 const info=e(0x1549a966,e(0x2ad7b1,1000000),e(0x4d80,'Forma3D'),e(0x5741,'Forma3D'),
  e(0x4489,float(frames*1000/fps)))
 const video=e(0xae,e(0xd7,1),e(0x73c5,1),e(0x83,1),e(0x86,'V_VP8'),e(0x23e383,Math.round(1e9/fps)),
  e(0xe0,e(0xb0,width),e(0xba,height)))
 const streams=[video]
 if(packets.some(p=>p.track===2)){
  const opus=new Uint8Array([79,112,117,115,72,101,97,100,1,2,56,1,128,187,0,0,0,0,0])
  streams.push(e(0xae,e(0xd7,2),e(0x73c5,2),e(0x83,2),e(0x86,'A_OPUS'),e(0x63a2,opus),
   e(0x56aa,6500000),e(0x56bb,80000000),e(0xe1,e(0xb5,float(48000)),e(0x9f,2))))
 }
 const tracks=e(0x1654ae6b,...streams)
 const clusters=[],cues=[]
 let start=0,blocks=[],offset=info.size+tracks.size
 function flush(){
  if(!blocks.length)return
  const cluster=e(0x1f43b675,e(0xe7,start),...blocks)
  cues.push(e(0xbb,e(0xb3,start),e(0xb7,e(0xf7,1),e(0xf1,offset))))
  clusters.push(cluster)
  offset+=cluster.size
  blocks=[]
 }
 packets.sort((a,b)=>a.ms-b.ms||a.track-b.track)
 for(const {track,ms,key,data} of packets){
  if(track===1&&key){flush();start=ms}
  if(ms-start>32767)throw Error('Missing movie keyframe.')
  blocks.push(e(0xa3,new Uint8Array([0x80|track,(ms-start)>>8,(ms-start)&255,key?128:0]),data))
 }
 flush()
 const segment=e(0x18538067,info,tracks,...clusters,e(0x1c53bb6b,...cues))
 return new Blob([header,segment],{type:'video/webm'})
}

// Mix only explicitly linked original clips. Preserve gaps, trims, solo and
// timeline offsets, including a range that starts in the middle of a line.
export function cueRange(cue,start,duration){
 const from=Math.max(start,cue.offset),to=Math.min(start+duration,cue.offset+cue.end-cue.start)
 return to>from?{when:from-start,offset:cue.start+from-cue.offset,length:to-from}:null
}
async function soundPackets(cues,start,duration,write,signal){
 const mix=new OfflineAudioContext(2,Math.ceil(duration*48000),48000)
 for(const cue of cues){
  const range=cueRange(cue,start,duration)
  if(!range)continue
  signal.throwIfAborted()
  const source=mix.createBufferSource()
  source.buffer=await mix.decodeAudioData(await cue.file.arrayBuffer())
  source.connect(mix.destination)
  source.start(range.when,range.offset,range.length)
  source.stop(range.when+range.length)
 }
 const audio=await mix.startRendering()
 let error,first
 const encoder=new AudioEncoder({output:chunk=>{
  first??=chunk.timestamp
  write(chunk,2,chunk.timestamp-first)
 },error:e=>{error=e}})
 try{
  encoder.configure({codec:'opus',numberOfChannels:2,sampleRate:48000,bitrate:128000})
  for(let i=0;i<audio.length;i+=960){
   signal.throwIfAborted()
   if(error)throw error
   const n=Math.min(960,audio.length-i),data=new Float32Array(n*2)
   for(let c=0;c<2;c++)data.set(audio.getChannelData(c).subarray(i,i+n),c*n)
   const frame=new AudioData({format:'f32-planar',sampleRate:48000,numberOfFrames:n,numberOfChannels:2,
    timestamp:Math.round(i*1e6/48000),data})
   try{encoder.encode(frame)}finally{frame.close()}
   if(encoder.encodeQueueSize>32)await new Promise(done=>setTimeout(done,1))
  }
  await encoder.flush()
  if(error)throw error
 }finally{if(encoder.state!=='closed')encoder.close()}
}

export async function movieEncoder({width,height,fps,frames,start,cues,signal}){
 const packets=[]
 function write(chunk,track,time){
  const data=new Uint8Array(chunk.byteLength)
  chunk.copyTo(data)
  packets.push({track,ms:Math.max(0,Math.round(time/1000)),key:chunk.type==='key'||track===2,data:new Blob([data])})
 }
 if(typeof VideoEncoder==='undefined')throw Error('WebM encoding is unavailable. Choose PNG sequence.')
 const config={codec:'vp8',width,height,framerate:fps,bitrate:Math.max(700000,Math.round(width*height*fps*.18)),
  latencyMode:'quality'}
 if(!(await VideoEncoder.isConfigSupported(config)).supported)throw Error('Choose a smaller WebM size or PNG sequence.')
 if(cues.length){
  if(typeof AudioEncoder==='undefined')throw Error('Opus encoding is unavailable. Uncheck dialogue or use a browser with WebCodecs.')
  await soundPackets(cues,start,frames/fps,write,signal)
 }
 let error
 const encoder=new VideoEncoder({output:chunk=>write(chunk,1,chunk.timestamp),error:e=>{error=e}})
 encoder.configure(config)
 const time=i=>Math.round(i*1e6/fps)
 return {
  async push(source,i){
   while(!error&&encoder.encodeQueueSize>4){
    signal.throwIfAborted()
    await new Promise(done=>setTimeout(done,5))
   }
   if(error)throw error
   const frame=new VideoFrame(source,{timestamp:time(i),duration:time(i+1)-time(i)})
   try{encoder.encode(frame,{keyFrame:i%(fps*2)===0})}finally{frame.close()}
  },
  async finish(){
   if(error)throw error
   await encoder.flush()
   if(error)throw error
   if(packets.filter(p=>p.track===1).length!==frames)throw Error('The video encoder missed a frame.')
   return movieWebm({width,height,fps,frames,packets})
  },
  close(){if(encoder.state!=='closed')encoder.close()}
 }
}
