// Opt-in browser acceptance test: node tools/check_save_recovery.mjs
// Serve only the editor source and dependencies on loopback. All session,
// asset and workspace requests are synthetic, and all writes stay in memory.
import {createServer} from 'vite'
import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {makeVersion} from '../src/versions.js'
import {checkAsset} from '../server/app.mjs'

const cacheDir=resolve(tmpdir(),'forma-review-workflows-cache')
const src=resolve(import.meta.dirname,'../src')
const app=await createServer({configFile:false,root:src,publicDir:false,cacheDir,define:{__FORMA_BUILD__:'"test"'},
 optimizeDeps:{entries:['main.jsx'],include:['react','react-dom/client','lucide-react','three','fflate']},
 server:{port:0,host:'127.0.0.1',hmr:false,ws:false,fs:{allow:[src,resolve(import.meta.dirname,'../node_modules'),cacheDir]}}})
let browser
const failures=[]
try{
 await app.listen()
 const origin='http://127.0.0.1:'+app.httpServer.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true})
 const page=await browser.newPage({viewport:{width:1024,height:800}})
 page.setDefaultTimeout(13000)
 page.on('pageerror',e=>failures.push(e.message))
 const a=character('A long project name testing the responsiveness of the header')
 const b=character('B')
 const missing={...character('Missing'),hair:'0011223344556677'}
 const file={key:crypto.randomUUID()+'.glb',type:'glb',kind:'Body',stage:0,enabled:false,scale:1,name:'Test.glb',position:[0,0,0],rotation:[0,0,0]}
 const model={...character('Test transform'),active:file.key,files:[file]}
 const batch=objectProject('Import fixture')
 const photos=['First','Second'].map(name=>({key:crypto.randomUUID()+'.png',name:name+'.png',enabled:true,kind:'Reference',type:'png',stage:0}))
 const ref={...character('Compare fixture'),files:photos}
 const obj=Buffer.from('v 0 0 0\nv 0 1 0\nv 1 0 0\nf 1 2 3\n')
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
 const objFile=(name,buffer=obj)=>({name,mimeType:'text/plain',buffer})
 const checkpoints=['First','Middle','Last'].map(name=>makeVersion(model,name))
 let attempts=0,paused=null
 let db={version:1,current:missing.id,revision:crypto.randomUUID(),projects:[a,b,missing,model,batch,ref],versions:{
  [model.id]:checkpoints,
  [missing.id]:[makeVersion(missing,'Bad'),makeVersion({...missing,hair:0},'Good')],[a.id]:[makeVersion(a,'A snapshot')],[b.id]:[makeVersion(b,'B snapshot')]}}
 let status=200,language='en',writes=[]
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url())
  if(u.origin!==origin){failures.push('Unexpected external request');return r.abort()}
  if(u.pathname==='/')return r.fulfill({contentType:'text/html',body:'<!doctype html><html><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0"><div id="root"></div><script type="module" src="/main.jsx"></script></body></html>'})
  if(!u.pathname.startsWith('/api/'))return r.continue()
  if(u.pathname==='/api/session')return r.fulfill({json:{token:'x'.repeat(43)}})
  if(u.pathname==='/api/health')return r.fulfill({json:{assets:{template:false,moves:false,hair:false},scope:'fixture',preferences:{language,startup:'last',saveDelay:30000}}})
  if(u.pathname==='/api/assets/obj'){
   attempts++
   if(paused){await paused.promise;paused=null}
   try{checkAsset('obj',r.request().postDataBuffer())}
   catch(error){return r.fulfill({status:400,json:{error:error.message}})}
   return r.fulfill({json:{key:crypto.randomUUID()+'.obj'}})
  }
  if(u.pathname.startsWith('/api/assets/')){
   if(u.pathname.endsWith('.obj'))return r.fulfill({body:obj,contentType:'text/plain'})
   if(u.pathname.endsWith('.png'))return r.fulfill({body:png,contentType:'image/png'})
  }
  if(u.pathname==='/api/workspace'){
   if(r.request().method()==='GET')return r.fulfill({json:db})
   const request=r.request().postDataJSON();writes.push(request)
   if(status!==200)return r.fulfill({status,json:{error:'fixture failure'}})
   const {writeId,...content}=request
   db={...content,revision:writeId}
   return r.fulfill({json:{ok:true,revision:writeId}})
  }
  if(u.pathname==='/api/recovery')return r.fulfill({json:{items:[]}})
  failures.push('Unexpected API request '+u.pathname)
  return r.fulfill({status:404,json:{error:'unknown'}})
 })
 const button=(name)=>page.getByRole('button',{name,exact:true})
 const active=()=>db.projects.find(p=>p.id===db.current)
 const go=async()=>{await page.goto(origin+'/#open=fixture');await page.locator('.saveState').waitFor()}
 const saved=()=>page.locator('.saveAnnouncement').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
 const flush=async()=>{await page.keyboard.press('Control+s');await saved()}
 const pick=async(name)=>{await page.locator('.selectName').click();await page.locator('.projectChoice').filter({hasText:name}).first().click()}
 await go()
 await button('Version history').click()
 assert.equal(await button('Open as a copy').count(),1)
 assert.equal(await button('Restore').count(),0)
 assert.equal(await page.locator('.versionActions .warning').count(),1)
 await button('Open as a copy').click()
 await flush()
 assert.notEqual(active().id,missing.id)
 assert.equal(active().hair,0)
 assert.deepEqual(db.projects.find(p=>p.id===missing.id),missing)
 console.log('Missing asset history recovery passed')
 await pick(model.name)
 await flush()
 const x=page.getByRole('spinbutton',{name:'Position (m) X'})
 await x.click()
 await x.press('Control+a')
 await x.pressSequentially('-0.125')
 assert.equal(await x.inputValue(),'-0.125')
 assert.equal(await button('Undo').isDisabled(),true)
 await x.press('Enter')
 assert.equal(await x.inputValue(),'-0.125')
 await button('Undo').click()
 assert.equal(await x.inputValue(),'0')
 assert.equal(await button('Undo').isDisabled(),true)
 await x.fill('1')
 await x.press('Escape');await x.press('Tab')
 assert.equal(await x.inputValue(),'0')
 assert.equal(await button('Undo').isDisabled(),true)
 const angle=page.getByRole('spinbutton',{name:'Rotation (°) Y'})
 await angle.fill('123.45')
 await angle.press('Tab')
 await flush()
 assert.equal(active().files[0].rotation[1],123.45)
 console.log('Transform Enter / blur / Escape / Undo passed')
 const current=structuredClone(active())
 await button('Version history').click()
 await button('Delete Middle').click()
 await button('Delete version').click()
 await flush()
 assert.deepEqual(db.versions[model.id],[checkpoints[0],checkpoints[2]])
 await page.locator('.versionNote button').click()
 await flush()
 assert.deepEqual(db.versions[model.id],checkpoints)
 assert.deepEqual(active(),current)
 await button('Close history').click()
 console.log('Version deletion Undo preserved order, IDs, dates and the edited model')
 await button('Body & outfit').click()
 await button('Create body locally').click()
 const height=page.getByRole('slider',{name:'Height',exact:true})
 const shirt=button('Shirt color #a94536')
 await height.press('End')
 assert.equal(await height.inputValue(),'210')
 await button('Outfit').click()
 await shirt.click()
 await page.keyboard.press('Escape')
 await button('Keep editing').click()
 assert.equal(await shirt.getAttribute('aria-pressed'),'true')
 await button('Close').click()
 await button('Keep editing').waitFor()
 await page.keyboard.press('Escape')
 await button('Reset all').click()
 assert.equal(await shirt.getAttribute('aria-pressed'),'false')
 await button('Undo reset').click()
 assert.equal(await shirt.getAttribute('aria-pressed'),'true')
 await button('Body').click()
 assert.equal(await height.inputValue(),'210')
 await button('Close').click()
 await button('Discard').click()
 await button('Create body locally').click()
 assert.equal(await height.inputValue(),'178')
 await button('Close').click()
 await page.locator('.bodyDialog').waitFor({state:'detached'})
 console.log('Body draft, discard, Escape, Close and reset Undo passed')
 await pick(batch.name)
 await flush()
 const chooseModels=page.locator('.objectRail input[type=file]').first()
 const summary=page.locator('.importResults')
 await chooseModels.setInputFiles([objFile('A.obj'),objFile('B.obj',Buffer.from('No faces')),objFile('C.obj')])
 await summary.getByText(/Use an OBJ with faces/).waitFor()
 await flush()
 assert.equal(attempts,3)
 assert.deepEqual(active().files.map(f=>f.name),['A.obj','C.obj'])
 await button('Retry failed files').click()
 await summary.getByText(/Use an OBJ with faces/).waitFor()
 assert.equal(attempts,4)
 const picker=page.waitForEvent('filechooser')
 await button('Choose replacement for B.obj').click()
 await (await picker).setFiles(objFile('B.obj'))
 await summary.getByText(/3 added/).waitFor()
 await button('Done').click()
 await flush()
 assert.equal(attempts,5)
 assert.deepEqual(active().files.map(f=>f.name),['A.obj','C.obj','B.obj'])
 // Switch while the first upload is in flight, then fix a rejected file.
 paused=Promise.withResolvers()
 await chooseModels.setInputFiles([objFile('D.obj'),objFile('E.obj',Buffer.from('No faces'))])
 await pick(ref.name)
 paused.resolve()
 await summary.getByText(/Use an OBJ with faces/).waitFor()
 await summary.locator('input[type=file]').setInputFiles(objFile('E.obj'))
 await summary.getByText(/2 added/).waitFor()
 await button('Done').click()
 await flush()
 assert.equal(active().id,ref.id)
 assert.deepEqual(active().files,photos)
 assert.equal(await button('Portrait').getAttribute('aria-pressed'),'true')
 assert.deepEqual(db.projects.find(p=>p.id===batch.id).files.map(f=>f.name),['A.obj','C.obj','B.obj','D.obj','E.obj'])
 console.log('Batch import, selective retry, file replacement and project switching passed')
 await button('Compare').click()
 await button('Overlay').click()
 await button('Model').click()
 await button('Three-quarter').click()
 await button('Zoom in').click()
 const stage=await page.locator('.compareStage').boundingBox()
 await page.keyboard.down('Shift')
 await page.mouse.move(stage.x+80,stage.y+90)
 await page.mouse.down()
 await page.mouse.move(stage.x+110,stage.y+130)
 await page.mouse.up()
 await page.keyboard.up('Shift')
 async function saveFit(){
  await button('Save alignment').click()
  await page.keyboard.press('Control+s')
  await page.locator('.compareSaved').filter({hasText:'Saved locally'}).waitFor({state:'attached'})
  return active().photoAlignment[photos[0].key].orbit
 }
 const orbit=await saveFit()
 assert.ok(orbit.x&&orbit.y&&orbit.zoom>1&&orbit.yaw===37)
 await button('Back to editor').click()
 await button('Compare').click()
 await button('Overlay').click()
 assert.equal(await button('Three-quarter').getAttribute('aria-pressed'),'true')
 assert.deepEqual(await saveFit(),orbit)
 await page.locator('select[aria-label="Reference"]').selectOption(photos[1].key)
 assert.equal(await button('Front').getAttribute('aria-pressed'),'true')
 await button('100%').waitFor()
 await button('Back to editor').click()
 console.log('Reopening Compare restored pan, angle and zoom. New references opened at neutral.')
 await pick(a.name)
 await flush()
 const brief=page.getByRole('textbox',{name:'Character brief'})
 await brief.fill('Edited A')
 await pick('B')
 await brief.fill('Edited B')
 status=409
 await page.keyboard.press('Control+s')
 await button('Keep 2 local copies').waitFor()
 assert.equal(await page.locator('.conflictProjects li').count(),2)
 status=200
 await button('Keep 2 local copies').click()
 await page.locator('.saveConflict').waitFor({state:'detached'})
 await flush()
 assert.equal(db.projects.find(p=>p.id===a.id).brief,'')
 assert.equal(db.projects.find(p=>p.id===b.id).brief,'')
 for(const id of ['A','B']){
  const entry=db.projects.find(p=>p.brief==='Edited '+id)
  assert.equal(db.versions[entry.id][0].name,id+' snapshot')
 }
 console.log('Two-project conflict and versions passed')
 await pick(a.name)
 await flush()
 const checkLayout=async()=>{
  const layout=await page.locator('header').evaluate(h=>{
   const details=h.querySelector('.saveLabel')
   return {label:details.innerText,project:h.querySelector(".selectName span").getBoundingClientRect().width,box:details.getBoundingClientRect().width,
    last:h.lastElementChild.getBoundingClientRect().right,width:window.innerWidth,
    overflow:h.scrollWidth-h.clientWidth,announcements:h.querySelectorAll('[role=status]').length}
  })
  assert.equal(layout.announcements,1)
  assert.ok(layout.project>0&&layout.label.trim()&&layout.box>0&&layout.last<=layout.width&&layout.overflow<=1,JSON.stringify(layout))
 }
 for(const width of [390,1024]){
  await page.setViewportSize({width,height:840})
  await page.locator('.saveAnnouncement').evaluate(node=>{
   window.watcher?.disconnect()
   window.events=[]
   window.watcher=new MutationObserver(()=>window.events.push(node.textContent))
   window.watcher.observe(node,{childList:true,characterData:true,subtree:true})
  })
  await brief.fill('Oversized '+width)
  await checkLayout()
  status=413
  await page.keyboard.press('Control+s')
  await page.locator('.saveGuidance').filter({hasText:'12 MB'}).waitFor()
  await checkLayout()
  await brief.fill('Less')
  status=200
  await button('Retry save').click()
  await saved()
  assert.equal(active().brief,'Less')
  await checkLayout()
  const logs=await page.evaluate(()=>window.events)
  assert.match(logs[1],/12 MB/)
  assert.deepEqual(logs,['Saving…',logs[1],'Saving…','Saved locally'])
  status=503
  await brief.fill('Service '+width)
  await page.keyboard.press('Control+s')
  await page.locator('.saveGuidance').filter({hasText:'server'}).waitFor()
  const prev=writes.at(-1)
  status=200
  await button('Retry save').click()
  await saved()
  assert.deepEqual(writes.at(-1),prev)
  console.log('Save status, live region and 413/503 retry passed at',width,'px')
 }
 language='es'
 await page.setViewportSize({width:390,height:840})
 await page.reload()
 await page.locator('.saveState').waitFor()
 assert.equal(await page.locator('html').getAttribute('lang'),'es')
 await checkLayout()
 status=413
 await page.locator('.field textarea').first().fill('Grande')
 await page.keyboard.press('Control+s')
 await page.locator('.saveGuidance').filter({hasText:'12 MB'}).waitFor()
 await checkLayout()
 for(const width of [320,360,540,541,561,760,761,768,880,881,965,1024,1061,1250,1440]){
  await page.setViewportSize({width,height:830})
  await checkLayout()
 }
 assert.deepEqual(failures,[])
 console.log('All browser checks passed')
} finally{
 await browser?.close()
 await app.close()
}
