// Repeatable viewport benchmark. Run after npm run build:
//   node tools/benchmark.mjs [--out file.json] [--studio] [--shots folder] [--software] [--runs 5]
// --studio adds the studio character with groomed hair. It needs the local studio library.
// It opens three seeded projects in a disposable data folder, orbits each
// one and prints the time every frame took, including the graphics card.
// Compare results only between runs on the same computer and window size.
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {createApp} from '../server/app.mjs'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'

const args=process.argv.slice(2)
const option=name=>args.includes(name)?args[args.indexOf(name)+1]:null
const software=args.includes('--software'),studio=args.includes('--studio'),shots=option('--shots'),runs=Number(option('--runs'))||5,out=option('--out')
const STEPS=90,WIDTH=1600,HEIGHT=900
const uuid=()=>crypto.randomUUID()
const round=value=>Math.round(value*100)/100
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]

async function seed(base){
 await mkdir(join(base,'assets'))
 // A fixed resolution and no frame cap, so results do not depend on the adaptive settings.
 await writeFile(join(base,'settings.json'),JSON.stringify({revision:uuid(),preferences:{
  localOnly:true,...(studio?{}:{libraryPath:base}),startup:'last',quality:'high',fps:0,shadows:true,antialias:true}}))
 const sample=await readFile(new URL('../examples/Scout.glb',import.meta.url)),key=uuid()+'.glb'
 await writeFile(join(base,'assets',key),sample)
 const person=character('Benchmark character'),prop=objectProject('Benchmark object')
 // An imported body, since the studio library is not part of a clean checkout.
 person.stage=3
 person.source='import'
 person.files=[{key,name:'Scout.glb',type:'glb',stage:3,kind:'Body',enabled:true,size:sample.length,position:[0,0,0],rotation:[0,0,0],scale:1}]
 person.active=key
 prop.files=[{key,name:'Scout.glb',type:'glb',stage:4,kind:'Prop',enabled:true,size:sample.length,position:[0,0,0],rotation:[0,0,0],scale:1}]
 prop.active=key
 let scene=sceneProject('Benchmark scene')
 for(let i=0;i<12;i++)scene={...scene,...addInstance(scene,prop,[(i%4-1.5)*1.2,0,(Math.floor(i/4)-1)*1.2],key)}
 const projects=[person,prop,scene],cases=[['character',person.id],['object',prop.id],['scene of 12 objects',scene.id]]
 if(studio){
  const actor=character('Benchmark studio character')
  actor.source='brandon'
  actor.stage=3
  let cast=sceneProject('Benchmark studio scene')
  for(let i=0;i<4;i++)cast={...cast,...addInstance(cast,actor,[(i-1.5)*.9,0,0])}
  projects.push(actor,cast)
  cases.push(['studio character',actor.id],['scene of 4 studio characters',cast.id])
 }
 return {projects,cases}
}

async function measure(browser,base,projects,current,name){
 await writeFile(join(base,'workspace.json'),JSON.stringify({version:1,revision:uuid(),current,projects}))
 const app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('The benchmark runs offline.')}})
 app.listen(0,'127.0.0.1')
 await once(app,'listening')
 const page=await browser.newPage({viewport:{width:WIDTH,height:HEIGHT},deviceScaleFactor:1})
 const errors=[]
 page.on('pageerror',error=>errors.push(error.message))
 try{
  const opened=Date.now()
  await page.goto(app.access.launchUrl())
  await page.waitForFunction(()=>window.forma3dPerformance?.summary().total>0,null,{timeout:120000})
  const firstFrame=Date.now()-opened
  // Loading is finished once the view has stopped redrawing by itself.
  let total=-1,quiet=0
  for(let i=0;i<360&&quiet<4;i++){
   await page.waitForTimeout(500)
   const next=await page.evaluate(()=>window.forma3dPerformance.summary().total)
   quiet=next===total?quiet+1:0
   total=next
  }
  const settled=Date.now()-opened-2000
  const box=await page.evaluate(()=>{
   const canvas=[...document.querySelectorAll('canvas')].sort((a,b)=>b.clientWidth*b.clientHeight-a.clientWidth*a.clientHeight)[0]
   const {x,y,width,height}=canvas.getBoundingClientRect()
   return {x:x+width/2,y:y+height/2}
  })
  const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  async function orbit(){
   await page.mouse.move(box.x,box.y)
   await page.mouse.down()
   for(let i=1;i<=STEPS;i++){
    await page.mouse.move(box.x+Math.sin(i/STEPS*Math.PI*2)*220,box.y+Math.sin(i/STEPS*Math.PI*4)*40)
    await frame()
   }
   await page.mouse.up()
   await page.waitForTimeout(400)
  }
  await page.evaluate(()=>window.forma3dPerformance.waitForGraphics(true))
  await orbit()
  const results=[]
  for(let run=0;run<runs;run++){
   await page.evaluate(()=>window.forma3dPerformance.reset())
   await orbit()
   results.push(await page.evaluate(()=>window.forma3dPerformance.summary()))
  }
  const last=results.at(-1)
  if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,name.replaceAll(' ','-')+'.png')})}
  return {firstFrameMs:firstFrame,loadedMs:settled,frames:median(results.map(r=>r.frames)),
   frameMs:round(median(results.map(r=>r.work.median))),slowFrameMs:round(median(results.map(r=>r.work.p95))),
   worstFrameMs:round(Math.max(...results.map(r=>r.work.max))),drawCalls:last.calls,triangles:last.triangles,
   resolution:last.width+'x'+last.height,geometries:last.geometries,textures:last.textures,...(errors.length?{errors}:{})}
 }finally{
  await page.close()
  app.close()
  app.closeAllConnections?.()
 }
}

const base=await mkdtemp(join(tmpdir(),'forma-benchmark-'))
const browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:software,
 args:software?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:['--disable-gpu-vsync','--disable-frame-rate-limit']})
try{
 const {projects,cases}=await seed(base)
 const probe=await browser.newPage()
 const graphics=await probe.evaluate(()=>{
  const gl=document.createElement('canvas').getContext('webgl2'),info=gl?.getExtension('WEBGL_debug_renderer_info')
  return gl?gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER):'WebGL 2 is unavailable'
 })
 await probe.close()
 const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
 const report={version,date:new Date().toISOString(),graphics,browser:browser.version(),window:WIDTH+'x'+HEIGHT,runs,stepsPerRun:STEPS,cases:{}}
 for(const [name,id] of cases){
  report.cases[name]=await measure(browser,base,projects,id,name)
  const r=report.cases[name]
  console.log(name.padEnd(30)+String(r.frameMs).padStart(8)+' ms per frame, '+String(r.slowFrameMs).padStart(7)+' ms slow frames, '+
   r.drawCalls+' draw calls, '+r.triangles.toLocaleString('en-US')+' triangles, loaded in '+(r.loadedMs/1000).toFixed(1)+' s')
 }
 console.log('Graphics: '+graphics)
 if(out){await writeFile(out,JSON.stringify(report,null,1)+'\n');console.log('Saved '+out)}
 else console.log(JSON.stringify(report))
}finally{
 await browser.close()
 await rm(base,{recursive:true,force:true}).catch(()=>{})
}
process.exit(0)
