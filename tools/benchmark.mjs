// Repeatable viewport benchmark. Run after npm run build:
//   node tools/benchmark.mjs [--out file.json] [--studio] [--shots folder] [--software] [--runs 5] [--webgpu] [--script-only]
// --studio adds the studio character with groomed hair. It needs the local studio library.
// It opens seeded projects in a disposable data folder and prints, for each
// one, the first and the repeat load with their download size and the time
// every frame took while orbiting, including the graphics card. It then
// drags sliders in the local body dialog and times each preview rebuild.
// --webgpu turns the WebGPU setting on. WebGPU cannot be made to wait for the
// graphics card, so its time per frame is script time only: compare it with a
// WebGL run made with --script-only, and compare the time per finished frame.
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
const webgpu=args.includes('--webgpu'),scriptOnly=args.includes('--script-only')
const STEPS=90,WIDTH=1600,HEIGHT=900
const SLIDERS=['Height','Build','Shoulder width']
const uuid=()=>crypto.randomUUID()
const round=value=>Math.round(value*100)/100
const median=values=>[...values].sort((a,b)=>a-b)[Math.floor(values.length/2)]

async function seed(base){
 await mkdir(join(base,'assets'))
 // A fixed resolution and no frame cap, so results do not depend on the adaptive settings.
 await writeFile(join(base,'settings.json'),JSON.stringify({revision:uuid(),preferences:{
  localOnly:true,...(studio?{}:{libraryPath:base}),startup:'last',quality:'high',fps:0,shadows:true,antialias:true,webgpu}}))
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
 const blank=character('Benchmark body')
 blank.stage=3
 const projects=[person,prop,scene,blank],cases=[['character',person.id],['object',prop.id],['scene of 12 objects',scene.id]]
 if(studio){
  const actor=character('Benchmark studio character')
  actor.source='brandon'
  actor.stage=3
  let cast=sceneProject('Benchmark studio scene')
  for(let i=0;i<4;i++)cast={...cast,...addInstance(cast,actor,[(i-1.5)*.9,0,0])}
  projects.push(actor,cast)
  cases.push(['studio character',actor.id],['scene of 4 studio characters',cast.id])
 }
 return {projects,cases,blank:blank.id}
}

async function open(browser){
 const page=await browser.newPage({viewport:{width:WIDTH,height:HEIGHT},deviceScaleFactor:1})
 // The first-run guide would cover the buttons this script presses.
 await page.addInitScript(()=>localStorage.setItem('forma3d-guide',JSON.stringify({project:null,done:[],closed:true})))
 const errors=[],network={bytes:0}
 page.on('pageerror',error=>errors.push(error.message))
 const session=await page.context().newCDPSession(page)
 await session.send('Network.enable')
 session.on('Network.loadingFinished',event=>{network.bytes+=event.encodedDataLength})
 return {page,errors,network}
}
// Loading is finished once the view has stopped redrawing by itself.
async function load(page,network,start){
 network.bytes=0
 const opened=Date.now()
 await start()
 await page.waitForFunction(()=>window.forma3dPerformance?.summary().total>0,null,{timeout:120000})
 let total=-1,last=Date.now()
 while(Date.now()-last<2000&&Date.now()-opened<180000){
  await page.waitForTimeout(100)
  const next=await page.evaluate(()=>window.forma3dPerformance.summary().total)
  if(next!==total){total=next;last=Date.now()}
 }
 return {ms:last-opened,megabytes:round(network.bytes/1024**2)}
}
async function serve(base,projects,current){
 await writeFile(join(base,'workspace.json'),JSON.stringify({version:1,revision:uuid(),current,projects}))
 const app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('The benchmark runs offline.')}})
 app.listen(0,'127.0.0.1')
 await once(app,'listening')
 return app
}
// Each arrow key moves a slider one step, as a slow drag does.
async function rebuilds(browser,base,projects,current){
 const app=await serve(base,projects,current)
 const {page,errors}=await open(browser)
 try{
  await page.goto(app.access.launchUrl())
  const opened=Date.now()
  await page.getByRole('button',{name:'Create body locally'}).click()
  const count=()=>page.evaluate(()=>window.forma3dPerformance.timed('body rebuild').length)
  await page.waitForFunction(()=>window.forma3dPerformance?.timed('body rebuild').length>0,null,{timeout:120000})
  const result={openMs:Date.now()-opened,firstBuildMs:round(await page.evaluate(()=>window.forma3dPerformance.timed('body rebuild')[0])),sliders:{}}
  const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))))
  const dialog=page.getByRole('dialog',{name:'Local body'})
  for(const name of SLIDERS){
   const slider=dialog.getByRole('slider',{name,exact:true})
   if(!await slider.count()){result.sliders[name]={missing:true};continue}
   await slider.focus()
   await page.evaluate(()=>window.forma3dPerformance.reset())
   const from=Date.now()
   for(const key of ['ArrowRight','ArrowLeft'])for(let i=0;i<8;i++){await page.keyboard.press(key);await frame()}
   // A slider that waits for the drag to settle rebuilds once at the end.
   let seen=-1,quiet=Date.now()
   while(Date.now()-quiet<600){
    await page.waitForTimeout(50)
    const next=await count()
    if(next!==seen){seen=next;quiet=Date.now()}
   }
   const times=await page.evaluate(()=>window.forma3dPerformance.timed('body rebuild'))
   result.sliders[name]={steps:16,rebuilds:times.length,rebuildMs:times.length?round(median(times)):0,
    busyMs:round(times.reduce((sum,ms)=>sum+ms,0)),dragMs:quiet-from}
  }
  if(errors.length)result.errors=errors
  return result
 }finally{
  await page.close()
  app.close()
  app.closeAllConnections?.()
 }
}

async function measure(browser,base,projects,current,name){
 const app=await serve(base,projects,current)
 const {page,errors,network}=await open(browser)
 try{
  const first=await load(page,network,()=>page.goto(app.access.launchUrl()))
  // The same tab again, as after closing and reopening the editor.
  const repeat=await load(page,network,()=>page.reload())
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
  // The same orbit moved from inside the page, one step per animation frame
  // with no frame cap. The run is timed until the graphics card has finished
  // all of it, which works the same way under either renderer.
  async function free(){
   await page.mouse.move(box.x,box.y)
   await page.mouse.down()
   const ms=await page.evaluate(({x,y,steps})=>new Promise(done=>{
    let i=0
    const from=performance.now()
    const step=()=>{
     if(++i>steps)return window.forma3dPerformance.drained().then(()=>done(performance.now()-from))
     document.dispatchEvent(new PointerEvent('pointermove',{pointerId:1,pointerType:'mouse',bubbles:true,buttons:1,
      clientX:x+Math.sin(i/steps*Math.PI*2)*220,clientY:y+Math.sin(i/steps*Math.PI*4)*40}))
     requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
   }),{...box,steps:STEPS*4})
   await page.mouse.up()
   await page.waitForTimeout(400)
   return ms
  }
  await page.evaluate(wait=>window.forma3dPerformance.waitForGraphics(wait),!scriptOnly)
  await orbit()
  const results=[]
  for(let run=0;run<runs;run++){
   await page.evaluate(()=>window.forma3dPerformance.reset())
   await orbit()
   results.push(await page.evaluate(()=>window.forma3dPerformance.summary()))
  }
  const last=results.at(-1)
  const paced=[]
  for(let run=0;run<runs;run++){
   await page.evaluate(()=>window.forma3dPerformance.reset())
   const ms=await free(),{frames}=await page.evaluate(()=>window.forma3dPerformance.summary())
   paced.push({frames,each:ms/Math.max(1,frames)})
  }
  if(shots){await mkdir(shots,{recursive:true});await page.screenshot({path:join(shots,name.replaceAll(' ','-')+'.png')})}
  return {firstLoadMs:first.ms,firstLoadMB:first.megabytes,repeatLoadMs:repeat.ms,repeatLoadMB:repeat.megabytes,frames:median(results.map(r=>r.frames)),
   frameMs:round(median(results.map(r=>r.work.median))),finishedFrameMs:round(median(paced.map(r=>r.each))),freeFrames:median(paced.map(r=>r.frames)),
   renderer:await page.evaluate(()=>document.querySelector('[data-renderer]')?.dataset.renderer??'webgl'),slowFrameMs:round(median(results.map(r=>r.work.p95))),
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
 const {projects,cases,blank}=await seed(base)
 const probe=await browser.newPage()
 const graphics=await probe.evaluate(()=>{
  const gl=document.createElement('canvas').getContext('webgl2'),info=gl?.getExtension('WEBGL_debug_renderer_info')
  return gl?gl.getParameter(info?info.UNMASKED_RENDERER_WEBGL:gl.RENDERER):'WebGL 2 is unavailable'
 })
 await probe.close()
 const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'))
 const report={version,date:new Date().toISOString(),graphics,browser:browser.version(),window:WIDTH+'x'+HEIGHT,webgpu,graphicsWait:!scriptOnly&&!webgpu,runs,stepsPerRun:STEPS,cases:{}}
 for(const [name,id] of cases){
  report.cases[name]=await measure(browser,base,projects,id,name)
  const r=report.cases[name]
  console.log(name.padEnd(30)+String(r.frameMs).padStart(8)+' ms per frame, '+String(r.finishedFrameMs).padStart(7)+' ms per finished frame, '+String(r.slowFrameMs).padStart(7)+' ms slow frames, '+
   r.drawCalls+' draw calls, '+r.triangles.toLocaleString('en-US')+' triangles')
  console.log(''.padEnd(30)+'first load '+(r.firstLoadMs/1000).toFixed(1)+' s and '+r.firstLoadMB+' MB, repeat load '+(r.repeatLoadMs/1000).toFixed(1)+' s and '+r.repeatLoadMB+' MB')
 }
 report.bodyDialog=await rebuilds(browser,base,projects,blank)
 console.log('local body dialog'.padEnd(30)+'opened in '+(report.bodyDialog.openMs/1000).toFixed(1)+' s, first build '+report.bodyDialog.firstBuildMs+' ms')
 for(const [name,s] of Object.entries(report.bodyDialog.sliders))console.log(('  '+name).padEnd(30)+(s.missing?'not found':
  s.rebuilds+' rebuilds in '+s.steps+' steps, '+s.rebuildMs+' ms each, '+s.busyMs+' ms busy'))
 console.log('Graphics: '+graphics)
 if(out){await writeFile(out,JSON.stringify(report,null,1)+'\n');console.log('Saved '+out)}
 else console.log(JSON.stringify(report))
}finally{
 await browser.close()
 await rm(base,{recursive:true,force:true}).catch(()=>{})
}
process.exit(0)
