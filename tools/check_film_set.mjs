// Build an editable demonstration and verify the local render using a
// disposable workspace. No reads or writes to the user's project library.
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {chromium} from 'playwright-core'
import {PerspectiveCamera} from 'three'
import {createApp} from '../server/app.mjs'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {shotFor} from '../src/director.js'
import {environmentProject} from '../src/environmentModel.js'
import {cinemaDefaults,outdoorDefaults} from '../src/atmosphereSettings.js'
import {portableContent,portableBlob,previewPortable} from '../src/portableProject.js'

const root=await mkdtemp(join(tmpdir(),'forma-forest-test-'))
const dir=join(root,'workspace'),dist=process.env.FORMA_TEST_DIST,proof=process.env.FORMA_TEST_OUTPUT
const scene=sceneProject('After the rain'),prop=objectProject('River stone'),set=environmentProject('Clearing','terrain')
let app,browser,page
try{
 await mkdir(join(dir,'assets'),{recursive:true})
 const key=crypto.randomUUID()+'.glb'
 const data=await readFile(new URL('../src/scans/Rock-07.glb',import.meta.url))
 await writeFile(join(dir,'assets',key),data)
 prop.files=[{key,name:'Rock-07.glb',type:'glb',enabled:true,kind:'Prop',size:data.length,stage:4,
  position:[0,0,0],rotation:[0,0,0],scale:1}]
 prop.active=key
 Object.assign(set.environment,{filmSet:true,trees:65,groundColor:'#8E9D56',treeColor:'#3B6037',seed:322,rocks:false,relief:4.1})
 Object.assign(scene,addInstance(scene,set,[0,0,0]))
 for(const [x,z,scale,yaw] of [[-.17,.23,2.1,69],[.235,.36,1.12,-7],[.17,.57,.63,108],[-1.3,-1.6,3.7,71],[1.8,-1.3,2.2,117]]){
  Object.assign(scene,addInstance(scene,prop,[x,-.016,z]))
  Object.assign(scene.instances.at(-1),{scale,rotation:[0,yaw,0]})
 }
 const target=[-.025,.158,.31]
 scene.cameraViews=[[.3,.314,2.35],[-.28,.27,1.98]].map((position,i)=>{
  const camera=new PerspectiveCamera()
  camera.position.fromArray(position);camera.lookAt(...target)
  return cameraRecord({position,quaternion:camera.quaternion.toArray(),target,width:1280,height:720,fov:24},i?'Stone':'Path')
 })
 scene.director={fps:24,shots:scene.cameraViews.map((v,i)=>({...shotFor(v.id),seconds:i?1:3,move:i?'cut':'smooth',aperture:19}))}
 scene.atmosphere={...outdoorDefaults,enabled:true,weather:'rain',amount:.45,seconds:2.6,response:true,breeze:3.4,
  hour:7.8,fog:.024,clouds:.22,cinema:{...cinemaDefaults,enabled:true,lens:50,grade:'amber',ev:.25,grain:.09,handheld:.095}}
 const portable=await portableBlob(portableContent(scene),async()=>data)
 const check=await previewPortable(portable)
 assert.equal(check.project.atmosphere.cinema.lens,50)
 assert.equal(check.project.instances.length,6)
 assert.equal(check.entries.length,1)
 const workspace=JSON.stringify({version:1,revision:crypto.randomUUID(),current:scene.id,projects:[prop,set,scene]})
 await writeFile(join(dir,'workspace.json'),workspace)
 await writeFile(join(dir,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),preferences:{
  startup:'last',localOnly:true,libraryPath:dir,quality:'low',language:'en',device:'auto'
 }}))
 app=createApp(dir,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 const origin='http://127.0.0.1:'+app.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 page=await browser.newPage({viewport:{width:1400,height:900}})
 const errors=[]
 page.on('pageerror',e=>errors.push(e.message))
 page.on('console',m=>{if(/Shader Error|VALIDATE_STATUS/.test(m.text()))errors.push(m.text())})
 await page.route('**/*',route=>{
  const url=new URL(route.request().url())
  if(url.origin!==origin&&url.protocol!=='blob:')return route.abort()
  if(dist&&(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname)))
   return route.fulfill({path:join(dist,url.pathname==='/'?'index.html':url.pathname.slice(1))})
  return route.continue()
 })
 const button=name=>page.getByRole('button',{name,exact:true})
 await page.goto(app.access.launchUrl())
 await page.locator('canvas[aria-label^="3D scene."]').waitFor()
 await page.waitForLoadState('networkidle')
 await button('Export').click()
 await page.locator('dialog select:has(option[value=cycles])').selectOption('cycles')
 const final=process.argv.includes('--final')
 await page.getByLabel('Long edge').selectOption(final?'1280':'640')
 await page.getByRole('combobox',{name:'Samples'}).selectOption(final?'final':'standard')
 await page.getByLabel('First frame').fill('55')
 await page.getByLabel('Last frame').fill('55')
 await button('Render with Cycles').click()
 await Promise.race([button('Download WebM').waitFor({timeout:180000}),page.locator('dialog [role="alert"]').waitFor({timeout:180000}).then(async()=>{
  throw Error(await page.locator('dialog [role="alert"]').innerText())
 })])
 const frame=page.getByRole('img',{name:'Rendered frame 55'})
 await frame.waitFor()
 const bytes=await frame.evaluate(async img=>Array.from(new Uint8Array(await (await fetch(img.src)).arrayBuffer())))
 assert.equal(Buffer.from(bytes).readUInt32BE(16),final?1280:640)
 assert.deepEqual(errors,[])
 if(proof){
  await writeFile(join(proof,'After-the-rain.forma3d'),new Uint8Array(await portable.arrayBuffer()))
  await writeFile(join(proof,'After-the-rain.png'),Buffer.from(bytes))
 }
 console.log('Verified film set with five scanned stones, wet surfaces, mist, wind and animated lens.',bytes.length)
}catch(e){
 if(page)console.log((await page.locator('body').innerText()).slice(-1250))
 throw e
}finally{
 await browser?.close()
 if(app)await new Promise(done=>app.close(done))
 await rm(root,{recursive:true,force:true,maxRetries:4})
}
