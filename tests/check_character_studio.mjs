// Opt-in headless UI check. Serve source on loopback with synthetic meshes,
// session, selection and persistence. No user library or settings are opened.
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {BoxGeometry,Group,Mesh} from 'three'
import {OBJExporter} from 'three/addons/exporters/OBJExporter.js'
import {character} from '../src/model.js'
import {inspectMotionRig} from '../src/retargetMotion.js'
import {checkAsset} from '../server/app.mjs'

const src=resolve(import.meta.dirname,'../src'),cacheDir=resolve(tmpdir(),'forma-character-studio-ui-cache')
const server=await createServer({configFile:false,root:src,cacheDir,publicDir:false,define:{__FORMA_BUILD__:'"test"'},
 optimizeDeps:{entries:['main.jsx'],include:['react','react-dom/client','lucide-react','three','fflate','@mediapipe/tasks-vision']},
 server:{port:0,host:'127.0.0.1',hmr:false,ws:false,fs:{allow:[src,resolve(import.meta.dirname,'../node_modules'),cacheDir]}}})
let browser
try{
 await server.listen()
 const origin='http://127.0.0.1:'+server.httpServer.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']})
 const page=await browser.newPage({viewport:{width:1430,height:960}})
 const errors=[],files=new Map()
 page.on('pageerror',e=>errors.push(e.message))
 page.setDefaultTimeout(19000)
 function box(x,y,width,height,depth){
  const mesh=new Mesh(new BoxGeometry(width,height,depth,4,6,3))
  mesh.position.set(x,y,0)
  return mesh
 }
 function file(kind,...meshes){
  const key=crypto.randomUUID()+'.obj',root=new Group()
  root.add(...meshes)
  root.updateMatrixWorld(true)
  const bytes=Buffer.from(new OBJExporter().parse(root))
  files.set(key,bytes)
  return {key,name:kind+'.obj',type:'obj',size:bytes.length,kind,enabled:true,stage:3,scale:1,position:[0,0,0],rotation:[0,0,0]}
 }
 const body=file('Body',box(0,1.2,.4,.65,.24),box(0,1.65,.18,.25,.17),
  ...[-1,1].flatMap(side=>[box(side*.53,1.43,.66,.12,.12),box(side*.12,.46,.13,.92,.16)]))
 const top=file('Top',box(0,1.2,.35,.4,.21))
 const project={...character('Rig fixture'),files:[body,top],stage:3,active:body.key}
 let db={version:1,revision:crypto.randomUUID(),projects:[project],current:project.id,versions:{}}
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url()),path=u.pathname
  if(u.protocol==='blob:')return r.continue()
  if(u.origin!==origin){errors.push('External request');return r.abort()}
  if(path==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>'})
  if(!path.startsWith('/api/'))return r.continue()
  if(path==='/api/session')return r.fulfill({json:{token:'x'.repeat(43)}})
  if(path==='/api/updates/state')return r.fulfill({json:{capable:false,phase:'idle'}})
  if(path==='/api/opened-file')return r.fulfill({status:204})
  if(path==='/api/health')return r.fulfill({json:{assets:{template:false,moves:false,hair:false},scope:'fixture',preferences:{language:'en',startup:'last',saveDelay:30000}}})
  if(path==='/api/workspace'){
   if(r.request().method()==='GET')return r.fulfill({json:db})
   const {writeId,...content}=r.request().postDataJSON()
   db={...content,revision:writeId}
   return r.fulfill({json:{ok:true,revision:writeId}})
  }
  if(path==='/api/assets/glb'){
   const key=crypto.randomUUID()+'.glb',bytes=r.request().postDataBuffer()
   checkAsset('glb',bytes)
   files.set(key,bytes)
   return r.fulfill({json:{key}})
  }
  const key=path.split('/').at(-1)
  if(files.has(key))return r.fulfill({body:files.get(key),contentType:key.endsWith('.glb')?'model/gltf-binary':'text/plain'})
  if(path==='/api/recovery')return r.fulfill({json:{items:[]}})
  errors.push('Unexpected endpoint '+path)
  return r.fulfill({status:404,json:{error:'unknown'}})
 })
 const button=name=>page.getByRole('button',{name,exact:true})
 const range=name=>page.getByRole('slider',{name,exact:true})
 async function glb(action){
  const [dl]=await Promise.all([page.waitForEvent('download'),button(action).click()])
  const bytes=[]
  for await(const chunk of await dl.createReadStream())bytes.push(chunk)
  const blob=Buffer.concat(bytes)
  checkAsset('glb',blob)
  return blob.buffer.slice(blob.byteOffset,blob.byteOffset+blob.byteLength)
 }
 try{
  await page.goto(origin+'/#open=fixture')
  await button('Auto-rig body').click()
  await button('T pose').click()
  await range('Knee level').fill('28')
  await button('Test bend').click()
  const bytes=await glb('Download rigged GLB')
  assert.equal(inspectMotionRig(bytes,{}).body,true)
  const replacement=page.getByRole('checkbox',{name:'Build new hands'})
  await replacement.check()
  const rigView=page.getByRole('combobox',{name:'Rig view'})
  await rigView.selectOption('Right')
  await range('Hand size').fill('93')
  await page.getByText('52 bones · Drag to rotate').waitFor()
  await rigView.selectOption('Left')
  const articulated=await glb('Download rigged GLB')
  assert.deepEqual(inspectMotionRig(articulated,{}).handSides,['Left','Right'])
  await replacement.uncheck()
  await rigView.selectOption('')
  await page.getByText('22 bones · Drag to rotate').waitFor()
  await button('Add rigged copy').click()
  await page.getByText('Rigged body · 22 bones').waitFor()
  await page.keyboard.press('Control+s')
  await page.locator('.saveAnnouncement').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
  assert.equal(db.projects[0].files.find(f=>f.key===body.key).enabled,false)
  assert.ok(db.projects[0].files.find(f=>f.autoRig&&f.enabled))
  console.log('Rig download and add passed')
  await button('Create body locally').click()
  const dialog=page.locator('dialog.bodyDialog')
  await dialog.getByRole('button',{name:'Portrait',exact:true}).click()
  await dialog.getByText('Photo likeness',{exact:true}).click()
  await range('Jaw width').fill('37')
  await dialog.locator('input[type=file]').first().setInputFiles({name:'blank.png',mimeType:'image/png',
   buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')})
  await button('Fit from photos').click()
  await dialog.getByText('Use one clear, front-facing face.').waitFor({timeout:35000})
  assert.equal(await range('Jaw width').inputValue(),'37')
  const canvas=dialog.locator('canvas')
  const portrait=await canvas.screenshot()
  await dialog.locator('input[type=file]').first().setInputFiles({name:'generated.png',mimeType:'image/png',buffer:portrait})
  const depth={'Nose projection':'-28','Chin projection':'23','Forehead slope':'-36'}
  for(const [name,value] of Object.entries(depth))await range(name).fill(value)
  await button('Fit from photos').click()
  await dialog.getByText('Front fitted. Adjust depth below.').waitFor()
  for(const [name,value] of Object.entries(depth))assert.equal(await range(name).inputValue(),value,name)
  await canvas.scrollIntoViewIfNeeded()
  const area=await canvas.boundingBox()
  const x=area.x+area.width/2,y=Math.min(800,area.y+area.height/2)
  await page.mouse.move(x,y)
  await page.mouse.down()
  await page.mouse.move(x-36,y,{steps:4})
  await page.mouse.up()
  const side=await canvas.screenshot()
  await dialog.locator('input[type=file]').nth(1).setInputFiles({name:'profile.png',mimeType:'image/png',buffer:side})
  await button('Fit from photos').click()
  await dialog.locator('.designControls [role=status]').waitFor()
  assert.equal(await dialog.locator('.designControls [role=status]').innerText(),'Front and side fitted.')
  const profile=await Promise.all(Object.keys(depth).map(name=>range(name).inputValue()))
  assert.notDeepEqual(profile,Object.values(depth))
  await button('Remove side photo').click()
  await button('Fit from photos').click()
  await dialog.getByText('Front fitted. Adjust depth below.').waitFor()
  assert.deepEqual(await Promise.all(Object.keys(depth).map(name=>range(name).inputValue())),profile)
  await dialog.getByRole('button',{name:'Outfit',exact:true}).click()
  await dialog.getByText('Garment designer').click()
  await range('Garment length').fill('116')
  await dialog.getByLabel('Layer',{exact:true}).selectOption('outer')
  await page.keyboard.press('Escape')
  await button('Discard').click()
  console.log('Portrait controls, local face detector and layered outfit passed')
  await button('Open wardrobe').click()
  await page.getByText('Garment designer').click()
  await page.waitForFunction(key=>!!document.querySelector('.wardrobe canvas[aria-label^="3D model."]')?.garmentForExport?.(key),top.key)
  await button('Check pose clipping').click()
  await page.getByText(/Possible clipping in/).waitFor()
  await range('Fit width').fill('120')
  await page.getByLabel('Fabric',{exact:true}).selectOption('denim')
  await glb('Download garment GLB')
  console.log('Imported garment clipping, width, fabric and download passed')
  assert.deepEqual(errors,[])
 }catch(e){
  console.error(errors,await page.locator('body').innerText().then(t=>t.slice(-1500)))
  throw e
 }
}finally{await browser?.close();await server.close()}
