import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'

async function start(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-access-'))
 const app=createApp(dir)
 app.listen(0,'127.0.0.1')
 await once(app,'listening')
 t.after(async()=>{
  await new Promise(resolve=>app.close(resolve))
  await rm(dir,{recursive:true,force:true})
 })
 const origin='http://127.0.0.1:'+app.address().port
 const get=(path,headers={},method='GET',body)=>fetch(origin+path,{headers:{origin,...headers},method,body})
 const pair=authorization=>get('/api/session',{authorization},'POST')
 function launch(){
  const link=new URL(app.access.launchUrl())
  assert.equal(link.origin,origin)
  assert.equal(link.pathname+link.search,'/')
  assert.match(link.hash,/^#open=[\w-]{43}$/)
  return 'Bearer '+link.hash.slice(6)
 }
 return {get,launch,pair,access:app.access}
}

test('the editor requires a session before reading private state or starting any work',async t=>{
 const {get,access}=await start(t)
 for(const path of ['/api/health','/api/settings','/api/workspace','/api/recovery','/api/build/sample',
  '/api/assets/sample','/api/render/sample.png','/hair/forma-tags.json','/studio/motions.bin','/studio-reel.mp4']){
  const res=await get(path)
  assert.equal(res.status,401,path)
  assert.equal(res.headers.get('cache-control'),'no-store')
  assert.deepEqual(Object.keys(await res.json()),['error'])
 }
 for(const path of ['workspace','settings','generation/start','assets/glb','build','handoff']){
  assert.equal((await get('/api/'+path,{'X-Forma-Client':'mcp'},'POST')).status,401)
 }
 assert.equal((await get('/api/health',{},'HEAD')).status,401)
 const editor=access.editorHeaders(),bridge=access.bridgeHeaders()
 assert.notEqual(editor.authorization,bridge.authorization)
 for(const path of ['/api/settings','/api/assets/foo','/api/recovery','/studio/poses.json']){
  assert.equal((await get(path,bridge)).status,403)
 }
 assert.equal((await get('/api/assets/glb',bridge,'POST')).status,403)
 assert.equal((await get('/api/settings',{...editor,'X-Forma-Client':'mcp'})).status,403)
 assert.equal((await get('/api/settings',{...editor,origin:'https://example.invalid'})).status,403)
 assert.equal((await get('/api/settings',editor)).status,200)
 assert.equal((await get('/api/health?token='+editor.authorization.slice(7))).status,401)
 const health=await (await get('/api/health',bridge)).json()
 assert.equal(health.app,'Forma')
 assert.ok(!('preferences' in health)&&!('jobSession' in health))
 assert.equal((await get('/api/handoff',{...bridge,'X-Forma-Scope':health.scope},'POST')).status,403)
 assert.equal((await get('/api/session',bridge,'POST')).status,401)
})

test('launch grants are single use, expire after two minutes and belong to one running editor',async t=>{
 const {get,launch,pair,access}=await start(t)
 const other=await start(t)
 const grant=launch()
 assert.equal((await get('/api/health',{authorization:grant})).status,401)
 assert.equal((await other.pair(grant)).status,401)
 assert.equal((await get('/api/session',{authorization:grant,origin:'https://example.invalid'},'POST')).status,403)
 const results=await Promise.all([pair(grant),pair(grant)])
 assert.deepEqual(results.map(r=>r.status).sort(),[200,401])
 const opened=results.find(r=>r.ok)
 assert.equal(opened.headers.get('cache-control'),'no-store')
 assert.equal(opened.headers.get('referrer-policy'),'no-referrer')
 const {token}=await opened.json()
 assert.equal('Bearer '+token,access.editorHeaders().authorization)
 assert.notEqual(grant,'Bearer '+token)
 assert.equal((await other.pair('Bearer '+token)).status,401)
 assert.equal((await pair('Bearer '+token)).status,200)
 const time=Date.now(),expired=launch()
 t.mock.method(Date,'now',()=>time+121000)
 assert.equal((await pair(expired)).status,401)
 assert.equal((await pair(launch())).status,200)
})

test('the browser media cookie alone cannot authorize editor operations',async t=>{
 const {get,pair,launch,access}=await start(t)
 const response=await pair(launch())
 const cookies=response.headers.getSetCookie()
 const cookie=cookies.find(c=>c.endsWith('Path=/api/assets/'))
 assert.ok(cookies.every(c=>!c.endsWith('Path=/')))
 assert.match(cookie,/HttpOnly; SameSite=Strict; Path=\/api\/assets\//)
 assert.ok(!cookie.includes(access.editorHeaders().authorization.slice(7)))
 const media={cookie:cookie.split(';')[0],'sec-fetch-site':'same-origin'}
 const upload=await get('/api/assets/obj',access.editorHeaders(),'POST','v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
 assert.equal(upload.status,201)
 const path='/api/assets/'+(await upload.json()).key
 assert.equal((await get(path,media)).status,200)
 assert.equal((await get('/studio/poses.json',media)).status,401)
 assert.equal((await get(path,{cookie:media.cookie})).status,401)
 assert.equal((await get(path,{...media,authorization:'Bearer invalid'})).status,401)
 for(const endpoint of ['workspace','recovery','settings','health']){
  assert.equal((await get('/api/'+endpoint,media)).status,401)
 }
 assert.equal((await get('/api/workspace',media,'POST')).status,401)
 assert.equal((await get('/api/session',media,'POST')).status,401)
})
