import test from 'node:test'
import assert from 'node:assert/strict'
import childProcess from 'node:child_process'
import {chooseLocalPath} from '../server/picker.mjs'

test('unsupported picker fields are rejected before starting any process',async t=>{
 t.mock.method(childProcess,'execFile',()=>assert.fail('unexpected dialog'))
 for(const field of [undefined,null,42,{},['projectPath'],'projectPath;exit','constructor','__proto__']){
  await assert.rejects(chooseLocalPath(field),{status:400})
 }
})

// Intercept the OS boundary. Running npm test must never open a user dialog.
const windows=process.platform==='win32'
const reply=path=>Buffer.from(path,'utf16le').toString('base64')+'\r\n'
test('the native picker round-trips Unicode paths and distinguishes cancellation',{skip:!windows},async t=>{
 const selected="C:\\Projets\\Zoë's 3D & レンダー"
 const responses=[reply(selected),reply(''),reply('C:\\Programs\\Blender 5.2\\blender.exe')]
 t.mock.method(childProcess,'execFile',(file,args,options,done)=>done(null,responses.shift()))
 assert.equal(await chooseLocalPath('projectPath'),selected)
 assert.equal(await chooseLocalPath('libraryPath'),'')
 assert.equal(await chooseLocalPath('blenderPath'),'C:\\Programs\\Blender 5.2\\blender.exe')
})

test('remote paths, invalid selections, and a second dialog are blocked',{skip:!windows},async t=>{
 let finish
 t.mock.method(childProcess,'execFile',(file,args,options,done)=>{finish=done})
 const pending=chooseLocalPath('exportPath')
 await assert.rejects(chooseLocalPath('libraryPath'),{status:409})
 finish(null,reply('\\\\host\\share\\folder'))
 await assert.rejects(pending,{status:400})
 const invalid=chooseLocalPath('blenderPath')
 finish(null,reply('C:\\Windows\\other.exe'))
 await assert.rejects(invalid,{status:400})
 const timeout=chooseLocalPath('projectPath')
 finish({killed:true})
 await assert.rejects(timeout,{status:408})
 const retry=chooseLocalPath('projectPath')
 finish(null,reply('D:\\Local'))
 assert.equal(await retry,'D:\\Local')
})
