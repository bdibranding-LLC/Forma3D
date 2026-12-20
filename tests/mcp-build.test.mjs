import test from 'node:test'
import assert from 'node:assert/strict'
import {queueBuild} from '../server/mcp-build.mjs'
import {character} from '../src/model.js'
import {pinHead} from '../src/headLock.js'
import {newRing} from '../src/rings.js'
import {necklaceDefaults} from '../src/wardrobe.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {buildSceneInput} from '../src/sceneBuild.js'

const health={blender:true,assets:{template:true,hair:true},wardrobe:1,piercings:2,wristwear:1,rings:1}
const root='0123456789abcdef'
const library=[{root,id:root,label:'Locs 02',family:'Locs',presentation:'Neutral',length:'Long',types:['Twisted'],tags:['Twisted','Blue']}]
const rig=pinHead(character('Test','brandon'))
const custom=character('Import')
const mesh={type:'obj',enabled:true,key:'a'.repeat(36)+'.obj',kind:'Body',name:'Body.obj',position:[0,0,0],rotation:[0,0,0],scale:1}

function fakeServer(status=health){
 const jobs=[]
 const job={id:crypto.randomUUID(),status:'queued'}
 async function api(path,method='GET',data){
  if(path==='health'&&method==='GET')return status
  assert.equal(path,'build')
  assert.equal(method,'POST')
  jobs.push(JSON.parse(JSON.stringify(data)))
  return job
 }
 return {api,jobs,job}
}

test('MCP exports the saved action, groom, face and visible wardrobe through the normal build API',async()=>{
 const {api,jobs,job}=fakeServer()
 const ring=newRing()
 const p={...rig,move:22,hair:root,hairColor:'#Aa1100',beard:'goatee',beardColor:'hair',
  sculpt:{eyeColor:'#ffee00'},hairlines:{[root]:{height:3}},necklace:necklaceDefaults,
  rings:[ring,{...newRing('right','index'),enabled:false}],
  files:[{...mesh,stage:3,kind:'Top',topLayers:['jacket','shirt'],hiddenLayers:['shirt'],file:'ignore'},
   {...mesh,enabled:false},{type:'png',enabled:true}],
  output:'ignore',render:{},notes:{0:'private'}}
 const before=structuredClone(p)
 assert.equal(await queueBuild(api,p,library,'blend',health),job)
 assert.deepEqual(p,before)
 assert.equal(jobs.length,1)
 const [body]=jobs
 assert.equal(body.move,22)
 assert.equal(body.hair,root)
 assert.equal(body.hairColor,'#aa1100')
 assert.equal(body.beard,'goatee')
 assert.equal(body.beardColor,body.hairColor)
 assert.equal(body.sculpt.eyeColor,'#ffee00')
 assert.equal(body.matchedLips,true)
 assert.equal(body.hairline.height,3)
 assert.deepEqual(body.hairInfo,{label:'Locs 02',tags:['Locs','Neutral','Long','Twisted','Blue']})
 assert.deepEqual(body.rings,[ring])
 assert.equal(body.necklace.surface,'skin')
 assert.equal(body.parts.length,1)
 assert.equal(body.parts[0].fitBody,'top')
 assert.deepEqual(body.parts[0].hiddenLayers,['shirt'])
 assert.ok(!('file' in body.parts[0]))
 for(const key of ['render','output','notes','files'])assert.ok(!(key in body))
})

test('MCP still renders use a fixed front 4:5 camera with saved lighting and display pose',async()=>{
 const {api,jobs}=fakeServer()
 const p={...rig,pose:'relaxed',lighting:{preset:'daylight',exposure:1,output:'ignore'}}
 for(const [quality,width,height] of [['preview',768,960],['final',1920,2400]]){
  await queueBuild(api,p,[],quality,health)
  const {render}=jobs.at(-1)
  assert.deepEqual(render,{quality,width,height,preset:'daylight',exposure:1,pose:'relaxed',
   camera:{position:[0,.9,5],target:[0,.9,0],quaternion:[0,0,0,1],fov:28}})
 }
 await queueBuild(api,{...custom,files:[mesh]},[],'preview',{blender:true,assets:{template:false,hair:false}})
 assert.equal(jobs.at(-1).render.preset,'studio')
 assert.ok(!('pose' in jobs.at(-1).render))
})

test('a standalone library hairstyle can be exported with a saved fit',async()=>{
 const {api,jobs}=fakeServer()
 const fit={position:[0,.2,.1],rotation:[0,1,0],scale:1.1}
 await queueBuild(api,{...custom,hair:root,hairFit:{...fit,output:'ignore'}},library,'blend',health)
 assert.deepEqual(jobs[0].hairFit,fit)
 assert.deepEqual(jobs[0].parts,[])
 assert.ok(!('sculpt' in jobs[0]))
})

test('MCP scene exports send saved placements via the scene builder and frame stills automatically',async()=>{
 const {api,jobs}=fakeServer()
 const scene=sceneProject('Desk'),ready={...health,sceneMode:true}
 await assert.rejects(queueBuild(api,scene,[],'blend',ready))
 Object.assign(scene,addInstance(scene,{...custom,files:[mesh]},[2,1,0]))
 await assert.rejects(queueBuild(api,scene,[],'blend',health),/restart/i)
 assert.equal(jobs.length,0)
 scene.lighting={preset:'daylight',exposure:.5}
 await queueBuild(api,scene,[],'blend',ready)
 assert.deepEqual(jobs[0],JSON.parse(JSON.stringify(buildSceneInput(scene))))
 for(const quality of ['preview','final']){
  await queueBuild(api,scene,[],quality,ready)
  const {render}=jobs.at(-1)
  assert.equal(render.quality,quality)
  assert.equal(render.fitObject,true)
  assert.equal(render.preset,'daylight')
  assert.equal(render.exposure,.5)
  assert.ok(!('pose' in render))
 }
})

test('MCP rejects unsupported formats, unavailable assets and empty projects before queueing',async()=>{
 const {api,jobs}=fakeServer({...health,rings:0})
 for(const [project,format,overrides,message] of [
  [rig,'zip',{},/format/i],
  [rig,'blend',{blender:false},/Blender/],
  [rig,'blend',{assets:undefined},/restart/i],
  [{...rig,source:'other'},'blend',{},/saved character/i],
  [rig,'blend',{assets:{template:false}},/template/i],
  [{...rig,headRevision:'other'},'preview',{},/head revision/i],
  [{...rig,hair:root},'blend',{assets:{template:true,hair:false}},/hair library/i],
  [{...custom,hair:root},'blend',{assets:{template:false,hair:true}},/template/i],
  [{...rig,hair:'ffffffffffffffff'},'blend',{},/hairstyle/i],
  [{...custom,files:[{...mesh,enabled:false}]},'blend',{},/mesh/i],
  [{...rig,rings:[newRing()]},'blend',{},/rings/i]
 ])await assert.rejects(queueBuild(api,project,library,format,{...health,...overrides}),message)
 assert.equal(jobs.length,0)
})
