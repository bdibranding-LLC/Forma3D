import test from 'node:test'
import assert from 'node:assert/strict'
import {copyFileSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {execFile,spawnSync} from 'node:child_process'
import {promisify} from 'node:util'
import {listenForReopen,reopenFolder,requestReopen} from '../server/reopen.mjs'
import {createServer} from 'node:net'
import {once} from 'node:events'
import {dirname,join,resolve} from 'node:path'
import {formaPort,storagePaths,migrateData} from '../server/runtime.mjs'

function fixture(t){
 const temp=resolve('.temp')
 mkdirSync(temp,{recursive:true})
 const folder=mkdtempSync(join(temp,'runtime-'))
 t.after(()=>rmSync(folder,{recursive:true,force:true}))
 const root=join(folder,'Forma3D')
 mkdirSync(root)
 return root
}
function managed(root){
 mkdirSync(join(root,'runtime'))
 writeFileSync(join(root,'runtime','node.exe'),'simulated runtime')
 writeFileSync(join(root,'.forma3d-managed'),'bdibranding LLC Forma3D Windows x64 test')
}

test('fresh installations use a sibling data folder, independent of a source checkout',t=>{
 const root=fixture(t)
 const source={data:join(root,'data'),exports:join(root,'exports'),legacy:false}
 assert.deepEqual(storagePaths(root),source)
 managed(root)
 const external={data:join(root+' User Data','data'),exports:join(root+' User Data','exports'),legacy:false}
 assert.deepEqual(storagePaths(root),external)
 assert.ok(!existsSync(root+' User Data'),'checking a path must not create a workspace')
 mkdirSync(external.data,{recursive:true})
 writeFileSync(join(external.data,'workspace.json'),'existing project')
 assert.deepEqual(storagePaths(root),external)
})

test('updating a managed installation leaves its previous files and absolute settings together',t=>{
 const root=fixture(t)
 managed(root)
 const data=join(root,'data'),exports=join(root,'exports')
 mkdirSync(data)
 const prefs=JSON.stringify({preferences:{projectPath:join(data,'custom')}})
 writeFileSync(join(data,'settings.json'),prefs)
 writeFileSync(join(data,'workspace.json'),'previous project')
 writeFileSync(join(data,'session.dpapi'),'placeholder')
 assert.deepEqual(storagePaths(root),{data,exports,legacy:true})
 mkdirSync(exports)
 assert.deepEqual(storagePaths(root),{data,exports,legacy:true})
 assert.equal(readFileSync(join(data,'settings.json'),'utf8'),prefs)
 assert.equal(readFileSync(join(data,'workspace.json'),'utf8'),'previous project')
 assert.equal(readFileSync(join(data,'session.dpapi'),'utf8'),'placeholder')
 assert.ok(!existsSync(root+' User Data'))
})

test('managed storage refuses a file or junction in place of a data folder',t=>{
 const root=fixture(t)
 managed(root)
 const outside=root+' User Data'
 mkdirSync(outside)
 writeFileSync(join(outside,'exports'),'file')
 assert.throws(()=>storagePaths(root),/folder/)
 rmSync(join(outside,'exports'))
 try{symlinkSync(root,join(outside,'data'),'junction')}catch(e){
  if(e.code!=='EPERM')throw e
  return t.diagnostic('Directory links are unavailable on this account.')
 }
 assert.throws(()=>storagePaths(root),/folder/)
})

function previousInstallation(t){
 const root=fixture(t)
 managed(root)
 const data=join(root,'data'),exports=join(root,'exports')
 mkdirSync(join(data,'assets'),{recursive:true})
 mkdirSync(exports)
 writeFileSync(join(data,'assets','sample.glb'),'asset')
 writeFileSync(join(data,'settings.json'),JSON.stringify({preferences:{exportPath:resolve(root,'..','Custom')}}))
 writeFileSync(join(data,'workspace.json'),'{"current":"Example"}')
 writeFileSync(join(data,'example.dpapi'),'sealed bytes')
 writeFileSync(join(exports,'sample.blend'),'example')
 return {root,data,exports}
}
test('the opt-in installer command moves both defaults together and is idempotent',t=>{
 const {root,data,exports}=previousInstallation(t)
 mkdirSync(join(root,'server'))
 const script=join(root,'server/runtime.mjs')
 copyFileSync(resolve('server/runtime.mjs'),script)
 const invoke=(...args)=>spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:15000})
 assert.notEqual(invoke('--migrate-data','another-path').status,0)
 assert.equal(storagePaths(root).legacy,true)
 const result=invoke('--migrate-data')
 assert.equal(result.status,0,result.stderr)
 assert.equal(existsSync(data)||existsSync(exports),false)
 const current=storagePaths(root)
 assert.equal(current.legacy,false)
 assert.equal(readFileSync(join(current.data,'assets','sample.glb'),'utf8'),'asset')
 assert.equal(readFileSync(join(current.data,'workspace.json'),'utf8'),'{"current":"Example"}')
 assert.equal(readFileSync(join(current.data,'example.dpapi'),'utf8'),'sealed bytes')
 assert.equal(readFileSync(join(current.exports,'sample.blend'),'utf8'),'example')
 assert.equal(JSON.parse(readFileSync(join(current.data,'settings.json'))).preferences.exportPath,resolve(root,'..','Custom'))
 assert.equal(invoke('--migrate-data').status,0)
})
test('migration refuses an unmanaged checkout, a conflicting destination, or paths inside the move',t=>{
 assert.throws(()=>migrateData(fixture(t)),/managed/i)
 const {root,data,exports}=previousInstallation(t)
 const destination=root+' User Data'
 mkdirSync(destination)
 assert.throws(()=>migrateData(root),/already exists/)
 rmSync(destination,{recursive:true})
 const path=join(data,'settings.json')
 for(const field of ['projectPath','exportPath','handoffPath','libraryPath']){
  writeFileSync(path,JSON.stringify({preferences:{[field]:join(exports,'items')}}))
  assert.throws(()=>migrateData(root),/absolute path/i)
 }
 writeFileSync(path,'not JSON')
 assert.throws(()=>migrateData(root),/settings.json/)
 writeFileSync(path,'{}')
 writeFileSync(join(data,'workspace.json'),JSON.stringify({source:join(data,'custom')}))
 assert.throws(()=>migrateData(root),/absolute path/i)
 assert.equal(storagePaths(root).legacy,true)
 assert.equal(existsSync(destination),false)
})
test('a nested link in legacy data never reaches a migration target',t=>{
 const {root,data}=previousInstallation(t)
 const other=join(dirname(root),'unrelated')
 mkdirSync(other)
 try{symlinkSync(other,join(data,'assets','link'),'junction')}catch(e){
  if(e.code!=='EPERM')throw e
  return t.diagnostic('Directory links are unavailable on this account.')
 }
 assert.throws(()=>migrateData(root),/link/)
 assert.equal(storagePaths(root).legacy,true)
})
test('a locked folder rolls the first rename back before another launch',t=>{
 const {root,data,exports}=previousInstallation(t)
 assert.throws(()=>migrateData(root,(from,to)=>{
  if(from===exports)throw Error('locked')
  renameSync(from,to)
 }),/locked/)
 assert.deepEqual(storagePaths(root),{data,exports,legacy:true})
 assert.equal(readFileSync(join(data,'assets','sample.glb'),'utf8'),'asset')
 assert.equal(readFileSync(join(exports,'sample.blend'),'utf8'),'example')
 assert.equal(existsSync(root+' User Data'),false)
})
test('a conflict during rollback keeps both copies and prevents silent workspace replacement',t=>{
 const {root,data}=previousInstallation(t)
 const stage=root+' User Data.migrating'
 assert.throws(()=>migrateData(root,(from,to)=>{
  if(from===stage){
   mkdirSync(data)
   writeFileSync(join(data,'workspace.json'),'another workspace')
   throw Error('locked')
  }
  renameSync(from,to)
 }),/interrupted/)
 assert.equal(readFileSync(join(data,'workspace.json'),'utf8'),'another workspace')
 assert.equal(readFileSync(join(stage,'data','workspace.json'),'utf8'),'{"current":"Example"}')
 assert.throws(()=>storagePaths(root),/unfinished/)
})

test('port parsing accepts Studio and other TCP ports and rejects malformed values',()=>{
 for(const value of ['1','8405','8499','47831','65535'])assert.equal(formaPort(value),Number(value))
 for(const value of ['','0','-1','2e3','0x1f90','1234.5','08405','65536',' 8405','8405 ','8405/','1234&exit','127.0.0.1:8000']){
  assert.throws(()=>formaPort(value),/Invalid FORMA_PORT/)
 }
})

test('a second Windows launch requests a window or tab from the owner and leaves unrelated listeners alone',async t=>{
 const root=fixture(t)
 mkdirSync(join(root,'server'))
 mkdirSync(join(root,'tools'))
 for(const file of ['server/runtime.mjs','server/reopen.mjs','server/shell.mjs','tools/launch.mjs']){
  copyFileSync(resolve(file),join(root,file))
 }
 copyFileSync(resolve('tools/launch.mjs'),join(root,'launch.mjs'))
 writeFileSync(join(root,'server/app.mjs'),"export {createServer as createApp} from 'node:http'")
 const app=createServer().listen(0,'127.0.0.1')
 await once(app,'listening')
 const port=app.address().port
 const folder=reopenFolder(port,join(root,'server'))
 t.after(async()=>{
  await new Promise(resolve=>app.close(resolve))
  if(existsSync(folder))rmdirSync(folder)
 })
 const run=(file,...args)=>promisify(execFile)(process.execPath,[join(root,file),...args],{
  env:{...process.env,FORMA_PORT:String(port)},timeout:8000
 })
 await assert.rejects(run('tools/launch.mjs'),/is in use/)
 let opens=0
 listenForReopen(app,()=>opens++,folder)
 await assert.rejects(run('tools/launch.mjs','--verify'),/EADDRINUSE/)
 assert.equal(opens,0)
 for(const file of ['tools/launch.mjs','launch.mjs']){
  const {stdout}=await run(file)
  assert.match(stdout,/Opening the running copy/)
  assert.doesNotMatch(stdout,/http:|#open=/)
 }
 assert.equal(opens,2)
 // The console launcher behaves the same way without the window hand-off.
 const {stdout}=await run('launch.mjs','--tab')
 assert.match(stdout,/Opening the running copy/)
 assert.equal(opens,3)
 assert.equal(app.address().port,port)
})

test('the source and installed launchers verify the configured loopback address',async t=>{
 const root=fixture(t)
 const launcher=resolve('tools/launch.mjs')
 mkdirSync(join(root,'server'))
 mkdirSync(join(root,'tools'))
 copyFileSync(resolve('server/runtime.mjs'),join(root,'server/runtime.mjs'))
 writeFileSync(join(root,'server/app.mjs'),`
  import {createServer} from 'node:http'
  export function createApp(){
   const app=createServer((req,res)=>{
    if(req.socket.localAddress!=='127.0.0.1'||String(req.socket.localPort)!==process.env.FORMA_PORT){
     res.writeHead(400);res.end();return
    }
    if(req.url==='/api/health'&&req.headers.authorization!=='Bearer fixture'){
     res.writeHead(401);res.end();return
    }
    res.end(req.url==='/api/health'
     ?JSON.stringify({ok:true,app:'Forma',sceneMode:true,preferences:{localOnly:true},assets:{}})
     :'<div id="root"></div>')
   })
   app.access={editorHeaders:()=>({authorization:'Bearer fixture'})}
   return app
  }
 `)
 const socket=createServer().listen(0,'127.0.0.1')
 await once(socket,'listening')
 const port=String(socket.address().port)
 await new Promise(resolve=>socket.close(resolve))
 for(const path of ['tools/launch.mjs','launch.mjs']){
  const file=join(root,path)
  copyFileSync(launcher,file)
  const result=spawnSync(process.execPath,[file,'--verify'],{
   timeout:15000,encoding:'utf8',env:{...process.env,FORMA_PORT:port}
  })
  assert.equal(result.status,0,result.stderr||result.error?.message)
  assert.match(result.stdout,/Forma3D verified/)
 }
})

test('a reopen request is honoured when Windows drops or garbles the folder notification',async t=>{
 const root=fixture(t)
 const {EventEmitter}=await import('node:events')
 async function listen(name,watch,every){
  const folder=join(root,name),app=new EventEmitter()
  let opens=0
  listenForReopen(app,()=>opens++,folder,{watch,every})
  t.after(()=>{app.emit('close');rmSync(folder,{recursive:true,force:true})})
  return {folder,app,opens:()=>opens}
 }
 // No notification ever arrives. The timer finds the request.
 const silent=await listen('silent',()=>new EventEmitter().on('error',()=>{})&&Object.assign(new EventEmitter(),{close(){}}),40)
 assert.equal(await requestReopen(0,silent.folder,1500),true)
 assert.equal(silent.opens(),1)
 // The notification arrives as a change with no file name.
 let notify
 const vague=await listen('vague',(folder,options,changed)=>{notify=changed;return Object.assign(new EventEmitter(),{close(){}})},60000)
 const asked=requestReopen(0,vague.folder,1500)
 notify('change',null)
 notify('change',null)
 assert.equal(await asked,true)
 assert.equal(vague.opens(),1,'one request opens one tab, however many notifications arrive')
 // Anything else in the folder is left alone.
 mkdirSync(join(vague.folder,'open-not-a-request'))
 notify('rename','open-not-a-request')
 assert.equal(vague.opens(),1)
 assert.equal(existsSync(join(vague.folder,'open-not-a-request')),true)
 // After the server closes, nothing claims a request.
 silent.app.emit('close')
 assert.equal(await requestReopen(0,silent.folder,200),false)
 assert.equal(silent.opens(),1)
})
