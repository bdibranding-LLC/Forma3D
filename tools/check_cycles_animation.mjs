// Real local Blender and browser render in a disposable workspace.
import assert from 'node:assert/strict'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {chromium} from 'playwright-core'
import {createApp} from '../server/app.mjs'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {shotFor} from '../src/director.js'

const root=await mkdtemp(join(tmpdir(),'forma-film-smoke-'))
const dir=join(root,'workspace'),dist=process.env.FORMA_TEST_DIST
const scene=sceneProject('Short film'),prop=objectProject('Scout')
let app,browser,page
try{
 await mkdir(join(dir,'assets'),{recursive:true})
 const key=crypto.randomUUID()+'.glb'
 const data=await readFile(new URL('../examples/Scout.glb',import.meta.url))
 await writeFile(join(dir,'assets',key),data)
 prop.files=[{key,name:'Scout.glb',type:'glb',enabled:true,kind:'Prop',size:data.length,stage:4,
  position:[0,0,0],rotation:[0,0,0],scale:1,objectEdits:{spin:'y'}}]
 Object.assign(scene,addInstance(scene,prop,[0,0,0]))
 scene.cameraViews=[cameraRecord({position:[0,.9,3],quaternion:[0,0,0,1],target:[0,.9,0],width:1280,height:720,fov:43},'Wide')]
 scene.director={fps:24,shots:[{...shotFor(scene.cameraViews[0].id),seconds:.125}]}
 const workspace=JSON.stringify({version:1,revision:crypto.randomUUID(),current:scene.id,projects:[prop,scene]})
 await writeFile(join(dir,'workspace.json'),workspace)
 await writeFile(join(dir,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),preferences:{
  startup:'last',localOnly:true,libraryPath:dir,quality:'low',language:'en',device:'cpu'
 }}))
 app=createApp(dir,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 const origin='http://127.0.0.1:'+app.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 page=await browser.newPage({viewport:{width:1400,height:900}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==origin&&url.protocol!=='blob:')return route.abort()
  if(dist&&(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname)))
   return route.fulfill({path:join(dist,url.pathname==='/'?'index.html':url.pathname.slice(1))})
  return route.continue()
 })
 await page.goto(app.access.launchUrl())
 const button=name=>page.getByRole('button',{name,exact:true})
 await page.locator('canvas[aria-label^="3D scene."]').waitFor()
 async function open(){
  await button('Export').click()
  await page.locator('dialog select:has(option[value=cycles])').selectOption('cycles')
 }
 await open()
 await page.locator('dialog summary').filter({hasText:'Environment lighting'}).click()
 await page.getByLabel('Cycles HDR').setInputFiles({name:'test.hdr',mimeType:'image/vnd.radiance',
  buffer:Buffer.concat([Buffer.from('#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 4\n'),Buffer.alloc(32,128)])})
 await button('Remove HDR').waitFor()
 await page.getByLabel('Long edge').selectOption('320')
 await button('First frame only').click()
 await page.getByLabel('Last frame').fill('1')
 await Promise.all([page.waitForResponse(r=>r.url().endsWith('/api/cycles-movie')),button('Render with Cycles').click()])
 await button('Close dialog').click()
 await open()
 const ready=button('Download WebM')
 await Promise.race([ready.waitFor({timeout:120000}),page.locator('dialog [role="alert"]').waitFor({timeout:120000}).then(async()=>{
  throw Error(await page.locator('dialog [role="alert"]').innerText())
 })])
 const frame=page.getByRole('img',{name:'Rendered frame 1'})
 await frame.waitFor()
 await frame.evaluate(img=>img.decode())
 const [download]=await Promise.all([page.waitForEvent('download'),ready.click()])
 const movie=await readFile(await download.path())
 assert.equal(movie.readUInt32BE(0),0x1a45dfa3)
 const size=await page.evaluate(async bytes=>{
  const v=document.createElement('video')
  const metadata=new Promise((resolve,reject)=>{v.onloadedmetadata=resolve;v.onerror=reject})
  v.src=URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:'video/webm'}))
  await metadata
  return [v.videoWidth,v.videoHeight,Math.round(v.duration*24)]
 },[...movie])
 assert.deepEqual(size,[320,180,2])
 if(process.argv.includes('--ai')){
  await page.getByText('AI finishing',{exact:true}).click()
  const [guide]=await Promise.all([page.waitForEvent('download'),button('Wan video-to-video kit').click()])
  const {unzipSync}=await import('fflate')
  const archive=unzipSync(await readFile(await guide.path()))
  assert.equal(Buffer.from(archive['Frame-000002.png']).readUInt32BE(16),320)
  const [upscaled]=await Promise.all([page.waitForEvent('download',{timeout:120000}),button('Local AI · 2× WebM').click()])
  const details=await page.evaluate(async bytes=>{
   const video=document.createElement('video')
   video.muted=true
   video.src=URL.createObjectURL(new Blob([Uint8Array.from(bytes)],{type:'video/webm'}))
   await new Promise((resolve,reject)=>{video.onloadeddata=resolve;video.onerror=()=>reject(Error('bad WebM'))})
   URL.revokeObjectURL(video.src)
   return [video.videoWidth,video.videoHeight,Math.round(video.duration*24)]
  },[...await readFile(await upscaled.path())])
  assert.deepEqual(details,[640,360,2])
  console.log('Verified AI-enhanced WebM and original Cycles guide export.')
 }
 assert.deepEqual(errors,[])
 assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),workspace)
 console.log('Verified Cycles frame range, background progress, preview and a 2-frame 320 × 180 WebM. Workspace unchanged.')
}catch(e){
 if(page)console.log((await page.locator('body').innerText()).slice(-1200))
 throw e
}finally{
 await browser?.close()
 if(app)await new Promise(done=>app.close(done))
 await rm(root,{recursive:true,force:true,maxRetries:4})
}
