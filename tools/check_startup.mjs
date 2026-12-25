// Compare local production builds using the same server, picker and browser.
// Only the compiled app assets come from the supplied build folders.
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {chromium} from 'playwright-core'
import {createApp} from '../server/app.mjs'
import {character} from '../src/model.js'

const folders=process.argv.slice(2).map(path=>resolve(path))
if(!folders.length)folders.push(resolve('dist'))
const base=await mkdtemp(join(tmpdir(),'forma-startup-'))
let browser,app
try{
 await mkdir(join(base,'assets'))
 await writeFile(join(base,'settings.json'),JSON.stringify({revision:crypto.randomUUID(),
  preferences:{localOnly:true,libraryPath:base,startup:'choose'}}))
 const projects=['Alex','Jamie','Sam'].map(name=>character(name))
 await writeFile(join(base,'workspace.json'),JSON.stringify({version:1,revision:crypto.randomUUID(),
  current:projects[0].id,projects}))
 app=createApp(base,{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('Offline test')}})
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 const origin='http://127.0.0.1:'+app.address().port
 browser=await chromium.launch({channel:process.env.FORMA_TEST_BROWSER||'msedge',headless:true})
 const results=folders.map(()=>[])
 for(let pass=0;pass<8;pass++){
  const order=folders.map((_,i)=>i)
  if(pass%2)order.reverse()
  for(const index of order){
   const page=await browser.newPage()
   try{
    const errors=[]
    page.on('pageerror',err=>errors.push(err.message))
    await page.route('**/*',route=>{
     const url=new URL(route.request().url())
     if(url.origin!==origin)return route.abort()
     if(url.pathname==='/'||/^\/assets\/[\w.\-]+$/.test(url.pathname))
      return route.fulfill({path:join(folders[index],url.pathname==='/'?'index.html':url.pathname.slice(1))})
     return route.continue()
    })
    // Capture the first rendered picker within the page clock. This excludes
    // browser creation and automation round trips from the measurement.
    await page.addInitScript(()=>{
     const observer=new MutationObserver(()=>{
      if(!document.querySelector('.pickerList button'))return
      observer.disconnect()
      requestAnimationFrame(()=>performance.mark('picker-ready'))
     })
     observer.observe(document,{childList:true,subtree:true})
    })
    await page.goto(app.access.launchUrl())
    await page.waitForFunction(()=>performance.getEntriesByName('picker-ready').length>0)
    const sample=await page.evaluate(()=>({
     ms:performance.getEntriesByName('picker-ready')[0].startTime,
     bytes:performance.getEntriesByType('resource').filter(e=>e.name.endsWith('.js'))
      .reduce((total,entry)=>total+entry.decodedBodySize,0)
    }))
    assert.deepEqual(errors,[])
    assert.ok(sample.bytes>0)
    if(pass)results[index].push(sample)
   }finally{await page.close()}
  }
 }
 for(const [i,folder] of folders.entries()){
  const samples=results[i].map(s=>Math.round(s.ms))
  assert.equal(new Set(results[i].map(s=>s.bytes)).size,1)
  console.log(folder,{bytes:results[i][0].bytes,medianMs:[...samples].sort((a,b)=>a-b)[3],samples})
 }
}finally{
 await browser?.close()
 if(app?.listening)await new Promise(resolve=>app.close(resolve))
 await rm(base,{recursive:true,force:true,maxRetries:3})
}
