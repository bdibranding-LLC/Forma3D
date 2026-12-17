import test from 'node:test'
import assert from 'node:assert/strict'
import * as storage from '../src/storage.js'
import * as model from '../src/model.js'

const empty={template:false,hair:false,moves:false,reel:false}
const full={template:true,hair:true,moves:true,reel:true}

function localServer(t,assets,workspace=null){
 const requests=[]
 t.mock.method(globalThis,'fetch',async(url,options)=>{
  requests.push([url,options.method])
  if(url==='/api/health')return Response.json({ok:true,assets})
  if(url==='/api/workspace')return Response.json(workspace)
  throw Error('Unexpected asset request '+url)
 })
 return requests
}

test('first launch without a template creates a blank project ready for imports',async t=>{
 const requests=localServer(t,empty)
 const {saved,db,assets}=await storage.openWorkspace()
 assert.equal(saved,null)
 assert.deepEqual(assets,empty)
 assert.deepEqual(requests.sort(),[['/api/health','GET'],['/api/workspace','GET']])
 const [first]=db.projects
 assert.equal(first.id,db.current)
 assert.equal(first.source,'import')
 assert.equal(first.hair,0)
 assert.equal(first.stage,0)
 assert.deepEqual(first.done,[])
 const mesh={key:'sample.obj',type:'obj',enabled:true,stage:1}
 const edited={...first,stage:1,files:model.setPart(first,mesh)}
 assert.equal(model.initialView(edited),'3D model')
 assert.deepEqual(model.exportParts(edited),[mesh])
})

test('first launch with the template keeps the pinned example and its starting stage',async t=>{
 localServer(t,full)
 const {db}=await storage.openWorkspace()
 const [first]=db.projects
 assert.equal(first.source,'brandon')
 assert.ok(first.headRevision)
 assert.equal(first.stage,2)
 assert.deepEqual(first.done,[0,1])
})

test('reopening a mesh imported directly from the first step returns to its 3D preview',async t=>{
 const mesh={key:'sample.obj',type:'obj',enabled:true,kind:'3D model',stage:0}
 const first={...model.character('Sample'),active:mesh.key,files:[mesh]}
 localServer(t,empty,{revision:'saved',current:first.id,projects:[first]})
 const {db}=await storage.openWorkspace()
 assert.equal(model.initialView(db.projects[0]),'3D model')
 assert.equal(model.initialView({...first,active:null}),'Portrait')
 assert.equal(model.initialView({...first,files:[{...mesh,enabled:false}]}),'Portrait')
})

test('opening a saved workspace without its packs preserves identity, revisions and selection',async t=>{
 const first=model.character('Studio','brandon')
 const second={...model.character('Custom'),hair:'0011223344556677'}
 const requests=localServer(t,empty,{revision:'existing',current:first.id,projects:[first,second]})
 const {saved,db,assets}=await storage.openWorkspace()
 // The save queue identifies an unchanged workspace by object identity.
 assert.equal(db,saved)
 assert.equal(db.revision,'existing')
 assert.equal(db.current,first.id)
 assert.equal(db.projects[0].source,'brandon')
 assert.equal(db.projects[1].hair,second.hair)
 assert.ok(model.missingAsset(db.projects[0],assets))
 assert.ok(model.missingAsset(db.projects[1],assets))
 assert.ok(!model.missingAsset(db.projects[1],full))
 assert.ok(!model.missingAsset(model.character('Blank'),assets))
 assert.ok(requests.every(([,method])=>method==='GET'))
})

test('motion controls only offer installed sources and the project’s own clips',()=>{
 const clip={type:'mp4',key:'video.mp4',name:'Video'}
 const p={...model.character('Test','brandon'),files:[clip]}
 const keys=(project,assets)=>model.motionSources(project,assets).map(([key])=>key)
 assert.deepEqual(keys(p,empty),['video.mp4'])
 assert.deepEqual(keys(p,{...empty,reel:true}),['reel','video.mp4'])
 assert.deepEqual(keys(p,{...empty,moves:true}),['rig','video.mp4'])
 assert.deepEqual(keys(p,full),['rig','reel','video.mp4'])
 assert.deepEqual(keys({...p,source:'import'},full),['video.mp4'])
})
