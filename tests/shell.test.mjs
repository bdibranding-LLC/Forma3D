import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {findBrowser,openWindow,windowArgs,windowProfile} from '../server/shell.mjs'

test('the app window uses Edge, then Chrome, and only on Windows',()=>{
 const env={'ProgramFiles(x86)':'C:\\x86',ProgramFiles:'C:\\pf',LOCALAPPDATA:'C:\\local'}
 const edge=join('C:\\x86','Microsoft','Edge','Application','msedge.exe')
 const chrome=join('C:\\local','Google','Chrome','Application','chrome.exe')
 assert.equal(findBrowser(env,()=>true,'win32'),edge)
 assert.equal(findBrowser(env,path=>path===chrome,'win32'),chrome)
 assert.equal(findBrowser(env,()=>false,'win32'),null)
 assert.equal(findBrowser({},()=>true,'win32'),null)
 assert.equal(findBrowser(env,()=>true,'linux'),null)
})

test('each install keeps its own window profile and the link stays one argument',()=>{
 const env={LOCALAPPDATA:'C:\\local'}
 const a=windowProfile('C:\\Apps\\Forma3D',env),b=windowProfile('E:\\Forma',env)
 assert.notEqual(a,b)
 assert.equal(a,windowProfile('c:\\apps\\forma3d',env))
 assert.ok(a.startsWith(join('C:\\local','Forma3D Window')))
 assert.equal(windowProfile('E:\\Forma',{}),null)
 const args=windowArgs('http://127.0.0.1:47831/#open=abc',a)
 assert.equal(args[0],'--app=http://127.0.0.1:47831/#open=abc')
 assert.equal(args[1],'--user-data-dir='+a)
 assert.ok(args.includes('--start-maximized'))
})

test('the server is told once when the last window closes',async t=>{
 const root=mkdtempSync(join(tmpdir(),'forma-shell-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const fake=()=>{const child=new EventEmitter();return {child,spawn:(file,args,options)=>Object.assign(child,{file,args,options})}}
 // A window that stayed open for a while: its exit ends the session.
 let closed=0,{child,spawn}=fake()
 openWindow('http://x/',{browser:'edge.exe',profile:join(root,'a'),closed:()=>closed++,spawn,quick:0})
 assert.equal(child.file,'edge.exe')
 assert.equal(child.options.stdio,'ignore')
 child.emit('exit',0);child.emit('error',Error('late'))
 assert.equal(closed,1)
 // An exit straight away while the browser still holds its profile means an
 // earlier window took the request: wait for that browser to finish.
 let running=true;closed=0;({child,spawn}=fake())
 openWindow('http://x/',{browser:'edge.exe',profile:join(root,'b'),closed:()=>closed++,spawn,exists:()=>running,every:5,quick:60000})
 child.emit('exit',0)
 await new Promise(done=>setTimeout(done,30))
 assert.equal(closed,0)
 running=false
 await new Promise(done=>setTimeout(done,30))
 assert.equal(closed,1)
 // A further window never ends the session.
 ;({child,spawn}=fake())
 openWindow('http://x/',{browser:'edge.exe',profile:join(root,'c'),spawn})
 child.emit('exit',0)
 assert.equal(closed,1)
})

test('a project file opened from Windows is handed to the editor once',async t=>{
 const {createApp,offeredFile}=await import('../server/app.mjs')
 const {mkdirSync,writeFileSync}=await import('node:fs')
 const {once}=await import('node:events')
 const root=mkdtempSync(join(tmpdir(),'forma-offer-'))
 mkdirSync(join(root,'data','assets'),{recursive:true})
 const file=join(root,'My scene.forma3d'),other=join(root,'notes.txt')
 writeFileSync(file,'FORMA3D\n');writeFileSync(other,'x');writeFileSync(join(root,'empty.forma3d'),'')
 assert.equal(offeredFile(file),true)
 for(const bad of [other,join(root,'empty.forma3d'),join(root,'missing.forma3d'),'My scene.forma3d',root,undefined])
  assert.equal(offeredFile(bad),false)
 const app=createApp(join(root,'data'),{keys:{status:async()=>({meshy:null,tripo:null})},fetcher:async()=>{throw Error('offline')}})
 app.listen(0,'127.0.0.1');await once(app,'listening')
 t.after(()=>{app.close();app.closeAllConnections();rmSync(root,{recursive:true,force:true})})
 const url='http://127.0.0.1:'+app.address().port+'/api/opened-file'
 const get=()=>fetch(url,{headers:app.access.editorHeaders()})
 assert.equal((await get()).status,204)
 assert.equal(app.offer(other),false)
 assert.equal((await get()).status,204)
 assert.equal(app.offer(file),true)
 assert.equal((await fetch(url)).status,401)
 const reply=await get()
 assert.equal(reply.status,200)
 assert.equal(decodeURIComponent(reply.headers.get('x-forma-name')),'My scene.forma3d')
 assert.equal(await reply.text(),'FORMA3D\n')
 assert.equal((await get()).status,204)
})

test('a second launch can name the project file to open',async t=>{
 const {listenForReopen,requestReopen}=await import('../server/reopen.mjs')
 const root=mkdtempSync(join(tmpdir(),'forma-reopen-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 const folder=join(root,'requests'),app=new EventEmitter(),seen=[]
 listenForReopen(app,(_,file)=>seen.push(file),folder,{every:20})
 t.after(()=>app.emit('close'))
 assert.equal(await requestReopen(0,folder,2000,'E:\\Work\\My scene.forma3d'),true)
 assert.equal(await requestReopen(0,folder),true)
 assert.deepEqual(seen,['E:\\Work\\My scene.forma3d',undefined])
 // Nobody listening: the request is withdrawn.
 app.emit('close')
 assert.equal(await requestReopen(0,folder,200,'E:\\Work\\Other.forma3d'),false)
})
