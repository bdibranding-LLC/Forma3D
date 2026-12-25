import test from 'node:test'
import assert from 'node:assert/strict'
import {getEventListeners} from 'node:events'
import {viewportRatio,viewportResolution} from '../src/graphicsSettings.js'
import {trackingProgress,sampleVideoFrames} from '../src/videoCapture.js'

test('only Automatic changes resolution while moving, without clearing stable frames',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 assert.equal(viewportRatio('auto',3,true),1.25)
 assert.equal(viewportRatio('auto',1,true),1)
 for(const manual of ['high','low']){
  assert.equal(viewportRatio(manual,1,true),viewportRatio(manual,1,false))
 }
 let ratio=1,redraws=0
 const changes=[]
 const renderer={getPixelRatio:()=>ratio,setPixelRatio:value=>changes.push(ratio=value)}
 const res=viewportResolution(renderer,'auto',()=>{redraws++;res.apply()})
 res.apply()
 res.interact()
 assert.equal(ratio,1.65,'do not clear a buffer outside a draw')
 res.apply()
 t.mock.timers.tick(100)
 res.interact()
 res.apply()
 t.mock.timers.tick(150)
 assert.deepEqual(changes,[1.65,1])
 t.mock.timers.tick(10)
 assert.equal(redraws,1)
 assert.equal(ratio,1.65)
 for(let i=0;i<60;i++)res.apply(true)
 res.apply(false)
 assert.deepEqual(changes,[1.65,1,1.65,1,1.65])
 res.interact()
 res.dispose()
 t.mock.timers.tick(500)
 assert.equal(redraws,1)
})

test('tracking snapshots keep exact trim endpoints and previously published gaps intact',()=>{
 const p=trackingProgress(1.61,12,.25)
 p.add(true)
 const clear=p.report()
 for(let i=0;i<9;i++)p.add(false)
 const edge=p.report()
 p.add(false)
 const longer=p.report()
 for(let i=0;i<8;i++)p.add(true)
 p.add(false)
 const final=p.report()
 assert.deepEqual(clear.gaps,[])
 assert.deepEqual(edge.gaps,[{first:1,count:9,from:.25+1/12,to:.25+10/12,long:false}])
 assert.equal(longer.gaps[0].long,true)
 assert.equal(longer.gaps.length,1)
 assert.equal(final.gaps[0],longer.gaps[0])
 assert.deepEqual(final.gaps[1],{first:19,count:1,from:.25+19/12,to:1.86,long:false})
 assert.equal(final.total,20)
 assert.equal(final.tracked,9)
 assert.equal(final.low,true)
})

test('a 30-second take accumulates 720 samples once, keeping completed gaps by reference',()=>{
 const p=trackingProgress(30,24)
 const unique=new Set()
 for(let i=0;i<720;i++){
  p.add(i%2)
  const {gaps}=p.report()
  unique.add(gaps.at(-1))
 }
 assert.equal(unique.size,360)
 assert.equal(p.report().gaps.length,360)
})

class Decoder extends EventTarget{
 readyState=2
 time=0
 seeks=[]
 get currentTime(){return this.time}
 set currentTime(t){
  this.seeks.push(t)
  this.seeking=true
  queueMicrotask(()=>{
   this.time=t
   this.seeking=false
   this.dispatchEvent(new Event(this.fail?'error':'seeked'))
  })
 }
}

test('one decode overlaps inference without dropping or reordering trimmed samples',async()=>{
 const video=new Decoder(),rows=[],signal=new AbortController().signal
 const start=.125,fps=24,count=7
 let inFlight=0
 await sampleVideoFrames({video,signal,start,count,fps,
  async read(i){
   const time=video.currentTime
   assert.equal(inFlight++,0)
   await new Promise(resolve=>queueMicrotask(()=>queueMicrotask(resolve)))
   assert.equal(video.currentTime,start+Math.min(i+1,count-1)/fps)
   inFlight--
   return time
  },
  receive(decoded,i,time){
   assert.equal(decoded,time)
   assert.equal(i,rows.length)
   rows.push(decoded)
  }
 })
 assert.deepEqual(video.seeks,Array.from({length:count},(_,i)=>start+i/fps))
 assert.deepEqual(rows,video.seeks)
 assert.equal(getEventListeners(video,'seeked').length,0)
})

test('a decode failure, inference failure or cancellation stops both tasks before publishing',async()=>{
 for(const mode of ['decode','abort','worker']){
  const video=new Decoder(),controller=new AbortController()
  video.fail=mode==='decode'
  let stopped=false,seen=0
  await assert.rejects(sampleVideoFrames({video,start:0,count:3,fps:12,signal:controller.signal,
   read(i,active){
    assert.equal(i,0)
    const pending=new Promise((resolve,reject)=>active.addEventListener('abort',()=>{
     stopped=true
     if(mode!=='worker')reject(active.reason)
    },{once:true}))
    if(mode==='abort')queueMicrotask(()=>controller.abort())
    if(mode==='worker')return Promise.reject(Error('Tracking failed'))
    return pending
   },
   receive(){seen++}
  }),mode==='abort'?{name:'AbortError'}:mode==='decode'?/read this frame/:/Tracking failed/)
  assert.ok(stopped)
  assert.equal(seen,0)
  for(const type of ['seeked','error'])assert.equal(getEventListeners(video,type).length,0)
 }
})
