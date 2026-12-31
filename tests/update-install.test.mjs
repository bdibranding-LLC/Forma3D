import test from 'node:test'
import assert from 'node:assert/strict'
import {EventEmitter} from 'node:events'
import {createHash,generateKeyPairSync,sign} from 'node:crypto'
import {existsSync,mkdtempSync,readdirSync,readFileSync,rmSync,writeFileSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createUpdater,readManifest,releaseKey,selfUpdating} from '../server/updater.mjs'

const pair=generateKeyPairSync('ed25519')
const key=pair.publicKey.export({format:'der',type:'spki'}).toString('base64')
const installer=Buffer.alloc(1024*1024+17,7)
const base='https://github.com/bdibranding-LLC/Forma3D/releases/download/v1.6.0/'
const store='https://release-assets.githubusercontent.com/file'
function manifest(change={},signer=pair.privateKey){
 const text=Buffer.from(JSON.stringify({product:'Forma3D',platform:'win32-x64',version:'1.6.0',build:'abc1234',
  file:'Forma3D-Setup-1.6.0-abc1234-x64.exe',size:installer.length,sha256:createHash('sha256').update(installer).digest('hex'),...change}))
 return {text,signature:sign(null,text,signer).toString('base64')}
}
const online={updateCheck:true}
const found={latest:'1.6.0',newer:true,install:true}
function setup({served=manifest(),bytes=installer,check=async()=>found,redirect=store}={}){
 const folder=join(mkdtempSync(join(tmpdir(),'forma-update-')),'Forma3D Update'),calls=[],started=[]
 const fetcher=async(url,options)=>{
  calls.push(url)
  assert.equal(options.redirect,'manual')
  assert.deepEqual(options.headers,{'User-Agent':'Forma3D'})
  if(url===base+'update.json')return new Response(served.text)
  if(url===base+'update.json.sig')return new Response(served.signature)
  if(url===base+'Forma3D-Setup-1.6.0-abc1234-x64.exe')return new Response(null,{status:302,headers:{location:redirect}})
  if(url===store)return new Response(bytes)
  return new Response('',{status:404})
 }
 const spawn=(file,args,options)=>{
  const child=new EventEmitter()
  child.unref=()=>{}
  started.push({file,args,options})
  queueMicrotask(()=>child.emit('spawn'))
  return child
 }
 const updater=createUpdater({check,root:'C:\\none',fetcher,current:'1.5.0',key,spawn,capable:true,folder})
 return {updater,folder,calls,started,fetcher,spawn}
}
const names=folder=>existsSync(folder)?readdirSync(folder).sort():[]

test('a manifest needs the release signature, this product and a newer version',()=>{
 const good=manifest()
 assert.deepEqual(readManifest(good.text,good.signature,{key,current:'1.5.0'}),{version:'1.6.0',build:'abc1234',
  file:'Forma3D-Setup-1.6.0-abc1234-x64.exe',size:installer.length,sha256:createHash('sha256').update(installer).digest('hex')})
 const stranger=generateKeyPairSync('ed25519').privateKey
 for(const [text,signature] of [
  [good.text,manifest({},stranger).signature],[Buffer.concat([good.text,Buffer.from(' ')]),good.signature],
  [good.text,''],[good.text,'AAAA'],[good.text,good.signature.replace(/^./,c=>c==='A'?'B':'A')]
 ])assert.throws(()=>readManifest(text,signature,{key,current:'1.5.0'}),/not signed by bdibranding/)
 // The key in the source is not this test's key.
 assert.throws(()=>readManifest(good.text,good.signature,{current:'1.5.0'}),/not signed/)
 assert.notEqual(releaseKey,key)
 for(const change of [{product:'Other'},{platform:'darwin-arm64'},{version:'1.6'},{build:'ABC1234'},{file:'setup.exe'},
  {file:'..\\Forma3D-Setup-1.6.0-abc1234-x64.exe'},{file:'Forma3D-Setup-1.7.0-abc1234-x64.exe'},{size:12},{size:2**40},{size:'1048593'},{sha256:'00'}]){
  const bad=manifest(change)
  assert.throws(()=>readManifest(bad.text,bad.signature,{key,current:'1.5.0'}),/not valid/,JSON.stringify(change))
 }
 for(const current of ['1.6.0','1.6.1','2.0.0'])assert.throws(()=>readManifest(good.text,good.signature,{key,current}),/not newer/)
})

test('only the copy setup installed in its usual folder updates itself',()=>{
 const env={LOCALAPPDATA:'C:\\Users\\x\\AppData\\Local'}
 assert.equal(selfUpdating(process.cwd(),env),false)
 assert.equal(selfUpdating('C:\\Users\\x\\AppData\\Local\\Forma3D',env,'linux'),false)
 assert.equal(selfUpdating('C:\\Users\\x\\AppData\\Local\\Forma3D',{}),false)
 // The usual folder still has to hold a managed installation.
 assert.equal(selfUpdating('C:\\Users\\x\\AppData\\Local\\Forma3D',env,'win32','x64'),false)
})

test('nothing is downloaded until the setting is on and the user asks',async()=>{
 const {updater,calls,folder}=setup()
 assert.deepEqual(await updater.state(),{capable:true,phase:'idle'})
 await assert.rejects(updater.download({updateCheck:false}),error=>error.status===403)
 await assert.rejects(updater.install(),/Download the update first/)
 assert.equal(calls.length,0)
 assert.deepEqual(names(folder),[])
 const source=createUpdater({check:async()=>found,root:process.cwd(),fetcher:async()=>assert.fail('no request')})
 assert.deepEqual(await source.state(),{capable:false,phase:'idle'})
 await assert.rejects(source.download(online),/releases page/)
})

test('a signed release is downloaded from GitHub, checked and kept ready',async()=>{
 const {updater,calls,folder,started,fetcher,spawn}=setup()
 assert.equal((await updater.download(online)).phase,'downloading')
 assert.equal((await updater.download(online)).phase,'downloading','a second request joins the first')
 await updater.idle()
 assert.deepEqual(await updater.state(),{capable:true,phase:'ready',version:'1.6.0',size:installer.length,received:installer.length})
 assert.deepEqual(calls,[base+'update.json',base+'update.json.sig',base+'Forma3D-Setup-1.6.0-abc1234-x64.exe',store])
 assert.deepEqual(names(folder),['Forma3D-Setup-1.6.0-abc1234-x64.exe','update.json','update.json.sig'])
 assert.deepEqual(readFileSync(join(folder,'Forma3D-Setup-1.6.0-abc1234-x64.exe')),installer)

 // Another session finds the verified download without asking GitHub.
 const later=createUpdater({check:async()=>assert.fail('no check'),root:'C:\\none',fetcher:async()=>assert.fail('no request'),current:'1.5.0',key,spawn,capable:true,folder})
 assert.equal((await later.state()).phase,'ready')
 await assert.rejects(later.install({busy:true}),/Wait for running exports/)
 assert.equal(started.length,0)
 assert.equal((await later.install({tab:true})).phase,'installing')
 assert.deepEqual(started.map(({file,args,options})=>[file,args,options.detached,options.stdio]),
  [[join(folder,'Forma3D-Setup-1.6.0-abc1234-x64.exe'),['/UPDATE','/TAB'],true,'ignore']])
 await assert.rejects(later.install(),/Download the update first/)

 // Once that version is running, its installer is cleared away.
 const updated=createUpdater({check:async()=>found,root:'C:\\none',fetcher,current:'1.6.0',key,capable:true,folder})
 assert.equal((await updated.state()).phase,'idle')
 assert.deepEqual(names(folder),[])
})

test('two windows asking to restart during verification launch setup only once',async()=>{
 const {updater,started}=setup()
 await updater.download(online);await updater.idle()
 const [first,second]=await Promise.allSettled([updater.install(),updater.install()])
 assert.equal(started.length,1)
 assert.equal(first.value?.phase,'installing')
 assert.equal(second.reason?.status,409)
})

test('a failed setup launch releases the reservation for an explicit retry',async()=>{
 const {updater,folder,spawn,started}=setup()
 await updater.download(online);await updater.idle()
 let first=true
 const retry=createUpdater({root:'C:\\none',current:'1.5.0',key,capable:true,folder,spawn(...args){
  if(!first)return spawn(...args)
  first=false
  const child=new EventEmitter()
  queueMicrotask(()=>child.emit('error',Error('Test refusal')))
  return child
 }})
 await assert.rejects(retry.install(),/Windows could not start/)
 assert.equal((await retry.state()).phase,'ready')
 assert.equal((await retry.install()).phase,'installing')
 assert.equal(started.length,1)
})

test('a changed file between download and install is never run',async()=>{
 const {updater,folder,started}=setup()
 await updater.download(online);await updater.idle()
 const other=Buffer.from(installer);other[5]=1
 writeFileSync(join(folder,'Forma3D-Setup-1.6.0-abc1234-x64.exe'),other)
 await assert.rejects(updater.install(),/damaged/)
 assert.equal(started.length,0)
 assert.deepEqual(names(folder),[])
 assert.equal((await updater.state()).phase,'idle')
})

test('altered, unsigned, mismatched and misdirected downloads leave nothing behind',async()=>{
 const short=installer.subarray(0,installer.length-1),long=Buffer.concat([installer,Buffer.alloc(9)]),flipped=Buffer.from(installer)
 flipped[100]=1
 const stranger=generateKeyPairSync('ed25519').privateKey
 const cases=[
  [{bytes:short},/damaged/],[{bytes:long},/damaged/],[{bytes:flipped},/damaged/],
  [{served:manifest({},stranger)},/not signed/],
  [{served:manifest({version:'1.7.0',file:'Forma3D-Setup-1.7.0-abc1234-x64.exe'})},/not valid/],
  [{redirect:'https://example.com/file'},/Could not download/],[{redirect:'http://release-assets.githubusercontent.com/file'},/Could not download/],
  [{check:async()=>({latest:'1.6.0',newer:true})},/No update is available/],[{check:async()=>({latest:'1.6.0',newer:false,install:true})},/No update is available/],
  [{check:async()=>{throw Object.assign(Error('Could not reach GitHub to check for updates.'),{status:502})}},/Could not reach GitHub/]
 ]
 for(const [options,message] of cases){
  const {updater,folder,started}=setup(options)
  await updater.download(online);await updater.idle()
  const state=await updater.state()
  assert.equal(state.phase,'error',String(message))
  assert.match(state.error,message)
  assert.deepEqual(names(folder),[],String(message))
  await assert.rejects(updater.install(),/Download the update first/)
  assert.equal(started.length,0)
 }
 // A failed download can be tried again.
 let bytes=short
 const again=setup()
 const retry=createUpdater({check:async()=>found,root:'C:\\none',current:'1.5.0',key,capable:true,folder:again.folder,
  fetcher:async(url,options)=>url===store?new Response(bytes):again.fetcher(url,options)})
 await retry.download(online);await retry.idle()
 assert.equal((await retry.state()).phase,'error')
 bytes=installer
 await retry.download(online);await retry.idle()
 assert.equal((await retry.state()).phase,'ready')
})

test('leftovers that are not a verified update are removed, and other files are left alone',async()=>{
 const {folder}=setup()
 mkdirSync(folder,{recursive:true})
 const good=manifest()
 writeFileSync(join(folder,'update.json'),good.text)
 writeFileSync(join(folder,'update.json.sig'),good.signature)
 writeFileSync(join(folder,'Forma3D-Setup-1.6.0-abc1234-x64.exe'),'not the installer')
 writeFileSync(join(folder,'Forma3D-Setup-1.4.0-66db3fe-x64.exe.part'),'half')
 writeFileSync(join(folder,'notes.txt'),'mine')
 const updater=createUpdater({check:async()=>found,root:'C:\\none',current:'1.5.0',key,capable:true,folder,fetcher:async()=>assert.fail('no request')})
 assert.equal((await updater.state()).phase,'idle')
 assert.deepEqual(names(folder),['notes.txt'])
 rmSync(folder,{recursive:true})
})

test('the editor can only say when: the server holds the update and closes itself for setup',async t=>{
 const {createApp}=await import('../server/app.mjs')
 const {once}=await import('node:events')
 const root=mkdtempSync(join(tmpdir(),'forma-update-app-'))
 mkdirSync(join(root,'data','assets'),{recursive:true})
 const {updater:first,folder,started,spawn,fetcher}=setup()
 await first.download(online);await first.idle()
 const app=createApp(join(root,'data'),{keys:{status:async()=>({meshy:null,tripo:null})},fetcher},
  {updater:{current:'1.5.0',key,spawn,capable:true,folder}})
 app.listen(0,'127.0.0.1');await once(app,'listening')
 t.after(()=>{app.close();app.closeAllConnections();rmSync(root,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+app.address().port
 const post=(action,headers=app.access.editorHeaders(),body={file:'C:\\evil.exe',url:'https://example.com/x.exe'})=>
  fetch(origin+'/api/updates/'+action,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)})
 assert.equal((await post('state',{})).status,401)
 // Started from source or a test, there is no launcher to hand over to.
 assert.deepEqual(await (await post('state')).json(),{capable:false,phase:'ready',version:'1.6.0',size:installer.length,received:installer.length})
 for(const action of ['download','install'])assert.equal((await post(action)).status,409)
 let quit=0
 app.update={tab:false,quit(){quit++}}
 assert.equal((await (await post('state')).json()).capable,true)
 // Reopened by setup, the server says so to one window, once.
 app.updated=true
 assert.match((await (await post('state')).json()).updated,/^\d+\.\d+\.\d+$/)
 assert.equal((await (await post('state')).json()).updated,undefined)
 // Check for updates is off by default, so nothing new is fetched.
 assert.equal((await post('download')).status,403)
 assert.equal((await post('other')).status,404)
 assert.equal((await fetch(origin+'/api/updates/install',{headers:app.access.editorHeaders()})).status,403)
 const reply=await post('install')
 assert.equal(reply.status,200)
 assert.equal((await reply.json()).phase,'installing')
 // Whatever the editor sent, only the verified file is started.
 assert.deepEqual(started.map(({file,args})=>[file,args]),[[join(folder,'Forma3D-Setup-1.6.0-abc1234-x64.exe'),['/UPDATE']]])
 await new Promise(done=>setTimeout(done,900))
 assert.equal(quit,1)
})
