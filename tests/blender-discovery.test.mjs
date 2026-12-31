import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {join,dirname} from 'node:path'
export {lstatSync,readFileSync} from 'node:fs'

// Run the actual selector with a synthetic Windows registry and files. No
// part of the test should read an installed program or launch PowerShell.
const skip=process.platform!=='win32'
const standard=join(process.env.ProgramFiles||'C:\\Program Files','Blender Foundation','Blender 5.2','blender.exe')
const extra='Q:\\Artist tools\\Modélisation\\blender.exe'
const row={Publisher:'Blender Foundation',DisplayName:'Blender',DisplayVersion:'5.2.1',InstallLocation:dirname(extra)}
let fixture
export function execFileSync(file,args,options){
 if(options.env.FORMA_VOLUME){
  fixture.drives.push(options.env.FORMA_VOLUME)
  return options.env.FORMA_VOLUME.startsWith('Z:')?'Network':'Fixed'
 }
 fixture.queries.push({file,args,options})
 if(fixture.error)throw Error('No registry access')
 return JSON.stringify(fixture.rows)
}
export function execFile(file,args,options,done){
 fixture.warm.push({file,args,options})
 setImmediate(()=>fixture.error?done(Error('No registry access')):done(null,{stdout:JSON.stringify(fixture.rows)}))
}
export const realpathSync={native(path){
 fixture.reads.push(path)
 return fixture.redirects.get(path)??path
}}
export function statSync(path){
 return {isFile:()=>fixture.files.has(path.toLowerCase())}
}
async function setup(t,{rows=[row],files=[extra],override,error=false}={}){
 fixture={rows,files:new Set(files.flatMap(path=>[path,join(dirname(path),'python313.dll'),
  join(dirname(path),'5.2/scripts/addons_core/cycles/__init__.py')]).map(s=>s.toLowerCase())),
  error,queries:[],warm:[],drives:[],reads:[],redirects:new Map()}
 const original=process.env.FORMA_BLENDER
 const configure=value=>{if(value===undefined)delete process.env.FORMA_BLENDER;else process.env.FORMA_BLENDER=value}
 configure(override)
 t.after(()=>configure(original))
 const url=new URL('../server/studio.mjs?test='+encodeURIComponent(t.name),import.meta.url).href
 const hooks=registerHooks({resolve(name,ctx,next){
  if(ctx.parentURL===url&&['node:child_process','node:fs'].includes(name))return {url:import.meta.url,shortCircuit:true}
  return next(name,ctx)
 }})
 try{return await import(url)}finally{hooks.deregister()}
}

test('a trusted machine install on another drive becomes the Blender default once per server',{skip},async t=>{
 const {defaultBlender,blenderExecutable,blenderInstallations}=await setup(t,{rows:[row,row]})
 assert.equal(defaultBlender(),extra)
 assert.deepEqual(blenderInstallations(),[extra])
 for(let i=0;i<4;i++)assert.equal(blenderExecutable(),extra)
 assert.equal(blenderExecutable(extra.toUpperCase()).toLowerCase(),extra.toLowerCase())
 assert.equal(fixture.queries.length,1)
 assert.equal(fixture.drives.length,1)
 const [{file,args,options}]=fixture.queries
 assert.match(file,/\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i)
 assert.equal(options.windowsHide,true)
 assert.match(args.at(-1),/LocalMachine|HKLM/i)
 assert.doesNotMatch(args.at(-1),/CurrentUser|HKCU/i)
 assert.ok(!args.at(-1).includes(extra))
 // The allowlist must not let a stale record launch another executable.
 fixture.redirects.set(extra,'Q:\\New location\\blender.exe')
 assert.equal(blenderExecutable(extra),null)
 fixture.redirects.clear()
 fixture.redirects.set(join(dirname(extra),'python313.dll'),'Q:\\New location\\python313.dll')
 assert.equal(blenderExecutable(),null)
 fixture.redirects.clear()
 fixture.files.delete(join(dirname(extra),'python313.dll').toLowerCase())
 assert.equal(blenderExecutable(),null)
})

test('the explicit Blender override wins, followed by Program Files and registered copies',{skip},async t=>{
 const override='P:\\Portable\\blender.exe'
 const {defaultBlender,blenderInstallations,blenderExecutable}=await setup(t,{override,files:[standard,extra,override],
  rows:[{...row,InstallLocation:'',DisplayIcon:'"'+extra+'",0'}]})
 assert.equal(defaultBlender(),override)
 assert.equal(blenderExecutable(),override)
 assert.deepEqual(blenderInstallations(),[override,standard,extra])
 assert.equal(blenderExecutable(extra),extra)
 assert.equal(blenderExecutable(),override)
 assert.equal(fixture.drives.filter(drive=>drive==='P:\\').length,1)
})

test('a disconnected explicit override does not silently switch to another local copy',{skip},async t=>{
 const {blenderInstallations,blenderExecutable}=await setup(t,{override:'P:\\Missing\\blender.exe',files:[standard,extra]})
 assert.equal(blenderExecutable(),null)
 assert.deepEqual(blenderInstallations(),[standard,extra])
})

test('a working standard Blender takes precedence and tolerates a blocked registry',{skip},async t=>{
 const {defaultBlender,blenderExecutable,blenderInstallations}=await setup(t,{error:true,files:[standard,extra]})
 assert.equal(defaultBlender(),standard)
 assert.equal(blenderExecutable(),standard)
 assert.equal(fixture.queries.length,0)
 assert.deepEqual(blenderInstallations(),[standard])
 assert.equal(blenderExecutable(extra),null)
 assert.equal(fixture.queries.length,1)
})

test('stale, wrong-version, unregistered, redirected and remote Blender candidates stay unavailable',{skip},async t=>{
 const rows=[{...row,Publisher:'Another company'},{...row,DisplayVersion:'5.20'},{...row,DisplayName:'Blender Addon'},
  {...row,InstallLocation:'Z:\\Mapped'}, {...row,InstallLocation:'\\\\other\\programs'},
  {...row,InstallLocation:'',DisplayIcon:extra+' --arg'}, {...row,InstallLocation:'Q:\\Missing'}]
 const {blenderExecutable,blenderInstallations}=await setup(t,{rows})
 assert.deepEqual(blenderInstallations(),[])
 assert.equal(blenderExecutable(),null)
 assert.equal(blenderExecutable(extra),null)
 assert.ok(fixture.reads.every(s=>!s.startsWith('Z:')&&!s.startsWith('\\\\')))
})

test('warming reads the registry without blocking and later lookups reuse it',{skip},async t=>{
 const {warmBlenders,blendersReady,defaultBlender,blenderInstallations}=await setup(t)
 assert.equal(blendersReady(),undefined)
 const ready=warmBlenders()
 assert.equal(warmBlenders(),ready)
 assert.equal(blendersReady(),ready)
 await ready
 assert.equal(defaultBlender(),extra)
 assert.ok(blenderInstallations().some(row=>JSON.stringify(row).includes('Artist tools')))
 assert.equal(fixture.warm.length,1)
 assert.equal(fixture.queries.length,0)
 assert.equal(fixture.warm[0].options.env.MESHY_API_KEY,undefined)
})

test('a failed warm lookup leaves the standard path as the default',{skip},async t=>{
 const {warmBlenders,defaultBlender}=await setup(t,{error:true})
 await warmBlenders()
 assert.equal(defaultBlender(),standard)
 assert.equal(fixture.queries.length,0)
})
