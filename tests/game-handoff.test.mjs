import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash,randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readdir,readFile,writeFile,rm,rename} from 'node:fs/promises'
import {join,dirname,basename} from 'node:path'
import {createApp,checkAsset} from '../server/app.mjs'
import {environmentGLB} from '../src/environmentExport.js'
import {createSaveQueue} from '../src/saveQueue.js'
import {gameAssets} from '../src/gameProfiles.js'
import {saveHandoff,describeAsset} from '../server/gameHandoff.mjs'
import {preferenceDefaults} from '../src/preferenceDefaults.js'

async function setup(t){
 const temp=join(process.cwd(),'.temp')
 await mkdir(temp,{recursive:true})
 const root=await mkdtemp(join(temp,'game-test-')),data=join(root,'data'),out=join(root,'Game exports')
 await mkdir(data);await mkdir(out)
 let server,origin
 async function start(){
  if(server)await new Promise(r=>server.close(r))
  server=createApp(data)
  await new Promise(r=>server.listen(0,'127.0.0.1',r))
  origin='http://127.0.0.1:'+server.address().port
 }
 await start()
 t.after(async()=>{await new Promise(r=>server.close(r));await rm(root,{recursive:true,force:true})})
 async function request(path,body,headers={}){
  return fetch(origin+'/api/'+path,{method:body===undefined?'GET':'POST',headers:{origin,...server.access.editorHeaders(),...headers},
   body:Buffer.isBuffer(body)?body:JSON.stringify(body)})
 }
 async function api(path,body,headers){
  const res=await request(path,body,headers),result=await res.json()
  assert.ok(res.ok,result.error);return result
 }
 const settings=await api('settings')
 async function configure(p){
  const {preferences,revision}=await api('settings')
  return api('settings',{preferences:{...preferences,...p},revision})
 }
 return {data,out,root,request,api,settings,configure,start,bridgeHeaders:()=>server.access.bridgeHeaders()}
}

test('game profiles persist separately with older settings, validated local folders and editable export defaults',async t=>{
 const {configure,request,settings,api,start,out,data,root}=await setup(t)
 assert.equal(settings.preferences.gameProfile,'unreal')
 assert.deepEqual(Object.keys(settings.preferences.gameProfiles).sort(),['aio','blender','glb','unreal'])
 assert.ok(Array.isArray(settings.blenderInstallations))
 assert.equal(settings.paths.handoff,join(settings.paths.exports,'Handoff'))
 assert.equal(settings.paths.exports,join(root,'exports'))
 assert.equal((await request('settings',{revision:null,preferences:{...settings.preferences,exportPath:data}})).status,400)
 const gameProfiles=structuredClone(settings.preferences.gameProfiles)
 gameProfiles.aio={scale:2,front:'-X',fps:60,includeSpin:false}
 const saved=await configure({gameProfile:'aio',gameProfiles,handoffPath:out})
 await start()
 assert.deepEqual((await api('settings')).preferences,saved.preferences)
 assert.equal((await api('settings')).paths.handoff,out)
 const prefs=saved.preferences
 for(const patch of [{gameProfile:'other'},{gameProfiles:null},{gameProfiles:{...gameProfiles,bad:{}}},
  ...[{scale:0},{scale:2000},{front:'up'},{includeSpin:1},{fps:29},{extra:1}].map(item=>({gameProfiles:{...gameProfiles,aio:{...gameProfiles.aio,...item}}})),
  {handoffPath:'//host/share'},{handoffPath:'relative'},{handoffPath:join(root,'missing')},{handoffPath:data}]){
  const res=await request('settings',{revision:saved.revision,preferences:{...prefs,...patch}})
  assert.equal(res.status,400,JSON.stringify(patch))
 }
 assert.equal((await api('settings')).revision,saved.revision)
 await writeFile(join(data,'settings.json'),JSON.stringify({revision:randomUUID(),preferences:{theme:'light',fps:30}}))
 await start()
 const legacy=await api('settings')
 assert.equal(legacy.preferences.theme,'light')
 assert.equal(legacy.preferences.gameProfiles.unreal.fps,30)
 assert.equal(legacy.issue,'')
})

test('only an acknowledged workspace revision can label a game export',async()=>{
 const writer=createSaveQueue(null,async({writeId})=>({ok:true,revision:writeId}),()=>{})
 writer.edit({version:1})
 assert.equal(writer.savedRevision,null)
 await writer.flush()
 assert.match(writer.savedRevision,/^[\da-f-]{36}$/)
 writer.edit({version:1,projects:[]})
 assert.equal(writer.savedRevision,null)
 writer.dispose()
})

test('handoffs stay local, reject stale windows and write a matching GLB and metadata pair without private data',async t=>{
 const {request,api,configure,out,start,root,bridgeHeaders}=await setup(t)
 const {revision:settings}=await configure({handoffPath:out,gameProfile:'aio',naming:'custom',prefix:'Stage'})
 const {scope}=await api('health')
 const id=randomUUID(),revision=randomUUID()
 const p={id,mode:'environment',name:'Café -2026-12-21 · West room',brief:'PRIVATE_NOTE',files:[],environment:{kind:'room'}}
 await api('workspace',{version:1,current:id,projects:[p],revision:null,writeId:revision})
 const glb=await readFile('examples/Scout.glb')
 const headers={'X-Forma-Scope':scope}
 const route='handoff?'+new URLSearchParams({project:id,revision,settings})
 for(const [path,body,h,status] of [
  [route,glb,{},403],[route,glb,{...headers,...bridgeHeaders()},403],
  [route,glb,{'X-Forma-Scope':'stale'},409],[route,Buffer.from('junk'),headers,400],
  [route.replace(revision,randomUUID()),glb,headers,409],
  [route.replace(settings,randomUUID()),glb,headers,409]
 ]){
  const res=await request(path,body,h)
  assert.equal(res.status,status,await res.text())
 }
 assert.deepEqual(await readdir(out),[])
 const save=async()=>{
  const res=await request(route,glb,headers)
  const value=await res.json()
  assert.equal(res.status,201,value.error)
  return value
 }
 const result=await save()
 const preview='inspection/'+result.inspection+'/'
 assert.equal((await request(preview+'main')).status,403)
 assert.equal((await request(preview+'other',undefined,headers)).status,404)
 assert.deepEqual(Buffer.from(await (await request(preview+'main',undefined,headers)).arrayBuffer()),glb)
 assert.notEqual((await save()).path,result.path)
 assert.equal(dirname(dirname(result.path)),out)
 assert.match(result.path,/\.glb$/)
 assert.equal(result.sidecar,result.path.replace(/\.glb$/,'.forma.json'))
 assert.deepEqual(await readFile(result.path),glb)
 const text=await readFile(result.sidecar,'utf8'),meta=JSON.parse(text)
 assert.equal(meta.asset.sha256,createHash('sha256').update(glb).digest('hex'))
 assert.equal(meta.asset.bytes,glb.length)
 assert.equal(meta.asset.file,basename(result.path))
 assert.match(meta.asset.file,/^Stage-/)
 assert.equal(meta.schema,'forma3d/handoff/1')
 assert.equal(meta.name,p.name)
 assert.equal(meta.kind,'environment')
 assert.equal(meta.profile,'aio')
 assert.equal(meta.source.revision,revision)
 assert.equal(meta.source.projectId,id)
 assert.equal(meta.units,'m');assert.equal(meta.up,'+Y')
 assert.ok(!text.includes('PRIVATE_NOTE')&&!text.includes('game-test-'))
 await writeFile(result.path,Buffer.alloc(glb.length))
 assert.equal((await request(preview+'main',undefined,headers)).status,404)
 await rename(out,join(root,'offline'))
 await start()
 assert.equal((await api('workspace')).current,id)
 assert.equal((await request(route,glb,headers)).status,400)
 assert.equal((await readdir(root)).includes('Game exports'),false)
})

test('a malformed project title cannot copy a private path or an object into the display name',async t=>{
 const {api,configure}=await setup(t)
 const {revision:settings}=await configure({naming:'custom',prefix:'Scene'})
 const {scope}=await api('health')
 const id=randomUUID(),glb=await readFile('examples/Scout.glb')
 let revision=null
 for(const name of ['Draft C:\\Private\\Scene.glb','../hidden/prop.glb','file:///private/prop.glb',{key:'private'}]){
  const writeId=randomUUID()
  const p={id,mode:'environment',name,files:[],environment:{kind:'room'}}
  await api('workspace',{version:1,current:id,projects:[p],revision,writeId})
  revision=writeId
  const result=await api('handoff?'+new URLSearchParams({project:id,revision,settings}),glb,{'X-Forma-Scope':scope})
  assert.equal(JSON.parse(await readFile(result.sidecar,'utf8')).name,'environment')
 }
})

test('a workspace change mid-export leaves no stale pair or pending files',async t=>{
 const {out}=await setup(t)
 const db={revision:randomUUID(),projects:[{id:'unit',name:'Unit',mode:'environment'}]}
 let reads=0
 const state={revision:null,preferences:preferenceDefaults,workspace:{async read(){
  return ++reads===1?db:{...db,revision:randomUUID()}
 }}}
 const args={settings:{active:state,handoffDirectory:async()=>out},state,bytes:Buffer.from('test'),
  query:new URLSearchParams({project:'unit',revision:db.revision,settings:''}),
  checkAsset:()=>({asset:{version:'2.0'},nodes:[{}],meshes:[{}]})}
 await assert.rejects(saveHandoff(args),{status:409})
 assert.deepEqual(await readdir(out),[])
})

test('game asset choices never include hidden takes, private templates or their derived walks',()=>{
 const asset={enabled:true,type:'glb',kind:'Body',videoMotion:true}
 const visible={id:'one',enabled:true,project:{source:'import',files:[asset]},motion:{original:{source:'import',files:[]}}}
 const scene={mode:'scene',instances:[visible,{...visible,id:'two',enabled:false},
  {...visible,id:'three',motion:{original:{source:'brandon'}}},
  {...visible,id:'four',motion:{original:{source:'import',files:[{...asset,rigSource:'brandon'}]}}}]}
 assert.deepEqual(gameAssets(scene).map(i=>i.instance),['one'])
 assert.deepEqual(gameAssets({source:'import',files:[{...asset,walkCycle:true,rigSource:'brandon'}]}),[])
})

test('environment role indices identify the exported groups, hinge and optional scenery',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{
   async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 for(const [recipe,expected] of [
  [{doorLeaf:true,doorAngle:45},['Floor','Walls','Door','Window']],
  [{doorLeaf:true,door:false,window:false},['Floor','Walls']],
  [{kind:'terrain'},['Ground','Trees','Rocks','Grass']],
  [{kind:'terrain',trees:0,rocks:false},['Ground','Grass']]
 ]){
  const doc=checkAsset('glb',Buffer.from(await environmentGLB(recipe)))
  doc.nodes.push({name:'Private',extras:{role:'Private',notes:'PRIVATE_NOTE'}})
  const {environment}=describeAsset(doc,{kind:'environment'},{},preferenceDefaults)
  const {roles,door}=environment
  assert.deepEqual(Object.keys(roles),expected)
  for(const role of expected){
   const node=doc.nodes[roles[role]]
   assert.equal(node.name,role)
   assert.equal(node.extras.role,role)
  }
  if(expected.includes('Door')){
   assert.deepEqual(door,{openingDegrees:45,axis:'-Y'})
   const hinge=doc.nodes[roles.Door]
   assert.deepEqual(hinge.children.map(i=>doc.nodes[i].name),['Door leaf','Door hardware'])
   assert.ok(hinge.translation[0]>0)
   const angle=2*Math.atan2(hinge.rotation[1],hinge.rotation[3])
   assert.ok(Math.abs(angle+Math.PI/4)<1e-6)
  }else assert.equal(door,undefined)
  assert.doesNotMatch(JSON.stringify(environment),/private/i)
 }
})

test('a take labels the actual skeleton, timing, coverage and face set without forwarding scene notes',()=>{
 const bones=['Root','Hips','Spine','Chest','Neck','Head',...['Left','Right'].flatMap(prefix=>
  ['Shoulder','UpperArm','LowerArm','Hand','UpperLeg','LowerLeg','Foot','Toes'].map(x=>prefix+x))]
 const gltf={nodes:bones.map(name=>({name})),skins:[{joints:bones.map((_,i)=>i)}],
  meshes:[{extras:{targetNames:['jawOpen','eyeBlinkLeft','mouthFunnel']}}],animations:[{samplers:[]}]}
 const item={kind:'take',body:{},motion:{samples:24,fps:24,duration:1,channels:{face:24,Left:null,secret:'unrelated'},
  original:{brief:'private',files:[{enabled:true,kind:'Body',generatedBy:'local'}]}}}
 const meta=describeAsset(gltf,item,{},preferenceDefaults)
 assert.equal(meta.rig.id,'forma-humanoid/1')
 assert.deepEqual(meta.rig.faceSets,['arkit-subset'])
 assert.deepEqual(meta.animation.coverage,{face:24,Left:null})
 assert.equal(meta.animation.fps,24)
 assert.equal(meta.animation.resampled,false)
 const walk=describeAsset(gltf,{kind:'walk',body:item.motion.original.files[0]}, {},
  {...preferenceDefaults,gameProfile:'aio'})
 assert.equal(walk.animation.fps,60)
 assert.equal(walk.animation.resampled,false)
 assert.doesNotMatch(JSON.stringify(meta),/private|secret|unrelated/)
 item.motion.original.files[0].generatedBy='other'
 assert.equal(describeAsset(gltf,item,{},preferenceDefaults).rig.id,null)
 const faceOnly=describeAsset({...gltf,skins:[]},item,{},preferenceDefaults)
 assert.deepEqual(faceOnly.rig.faceSets,['arkit-subset'])
 assert.deepEqual(faceOnly.rig.bones,[])
 assert.equal(faceOnly.front,null)
})
