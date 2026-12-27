import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {createApp} from '../server/app.mjs'
import {advance,guideSteps,guiding,observed,readGuide,sampleName,writeGuide} from '../src/firstProject.js'
import {character} from '../src/model.js'
import {attachImport} from '../src/importCleanup.js'
import {readGLB} from '../src/expandGLB.js'

const store=(text=null)=>({text,getItem(){return this.text},setItem(_,value){this.text=value}})

test('guide progress survives a reload and ignores anything unexpected in storage',()=>{
 const blank={project:null,done:[],closed:false}
 assert.deepEqual(readGuide(store()),blank)
 for(const bad of ['{','null','7','[]','{"done":"look","project":4,"closed":"yes"}'])assert.deepEqual(readGuide(store(bad)),blank)
 assert.deepEqual(readGuide({getItem(){throw Error('Storage is blocked')}}),blank)
 const kept=store()
 writeGuide({project:'a',done:['export','look','made-up'],closed:false},kept)
 assert.deepEqual(readGuide(kept),{project:'a',done:['look','export'],closed:false},'steps keep their order and unknown ones are dropped')
 assert.doesNotThrow(()=>writeGuide(blank,{setItem(){throw Error('Storage is full')}}))
})

test('each step is ticked by what the editor shows, and stays ticked after an undo',()=>{
 const scout={id:'s',files:[{enabled:true,rotation:[0,0,0]}]}
 assert.deepEqual(observed(scout),[])
 assert.deepEqual(observed(scout,{dragged:true}),['look'])
 assert.deepEqual(observed({...scout,files:[{enabled:true,rotation:[0,18,0]}]}),['turn'])
 assert.deepEqual(observed({...scout,files:[{enabled:false,rotation:[0,18,0]}]}),[],'a hidden file does not count')
 assert.deepEqual(observed(scout,{versions:[{kind:'auto'}]}),[],'an autosave is not a named version')
 assert.deepEqual(observed(scout,{versions:[{kind:'named'}],modal:'export'}),['version','export'])
 assert.deepEqual(observed(scout,{modal:'history'}),[])
 let state={project:'s',done:[],closed:false}
 assert.equal(advance(state,[]),state,'nothing new leaves the state untouched')
 state=advance(state,['turn'])
 state=advance(state,['look'])
 assert.deepEqual(state.done,['look','turn'])
 assert.equal(advance(state,[]),state,'undoing the rotation does not untick the step')
 assert.deepEqual(advance(state,['export','version']).done,guideSteps)
})

test('the guide shows only on the sample project and only until it is closed',()=>{
 const state={project:'s',done:[],closed:false}
 assert.equal(guiding(state,{id:'s'}),true)
 assert.equal(guiding(state,{id:'other'}),false)
 assert.equal(guiding({...state,closed:true},{id:'s'}),false)
 assert.equal(guiding({project:null,done:[],closed:false},{id:'s'}),false)
 assert.equal(guiding(state,undefined),false)
 assert.equal(sampleName([{name:'Untitled character'}]),'Scout')
 assert.equal(sampleName([{name:'scout'},{name:'Scout 2'}]),'Scout 3')
})

test('the server hands out the bundled sample only to the editor, and it opens as a body',async t=>{
 const temp=join(process.cwd(),'.temp')
 await mkdir(temp,{recursive:true})
 const base=await mkdtemp(join(temp,'forma-sample-'))
 const app=createApp(base)
 await new Promise(done=>app.listen(0,'127.0.0.1',done))
 t.after(async()=>{await new Promise(done=>app.close(done));await rm(base,{recursive:true,force:true})})
 const url='http://127.0.0.1:'+app.address().port
 const get=(path,headers=app.access.editorHeaders())=>fetch(url+path,{headers:{origin:url,...headers}})
 const reply=await get('/api/sample')
 assert.equal(reply.status,200)
 assert.equal(reply.headers.get('content-type'),'model/gltf-binary')
 const bytes=new Uint8Array(await reply.arrayBuffer())
 assert.deepEqual(bytes,new Uint8Array(await readFile('examples/Scout.glb')))
 assert.ok(readGLB(bytes).json.meshes.length>0)
 assert.equal((await get('/api/sample',{})).status>=400,true,'a request without the editor\'s access is refused')
 assert.equal((await get('/api/sample?file=../package.json')).status,400)
 assert.equal((await fetch(url+'/api/sample',{method:'POST',headers:{origin:url,...app.access.editorHeaders()}})).status,400)
 // The project the editor builds from it is an ordinary imported character.
 const blank=character(sampleName([]))
 const mesh={key:'k.glb',type:'glb',kind:'Body',stage:3,name:'Scout.glb',size:bytes.length,enabled:true,scale:1,rotation:[0,0,0],position:[0,0,0]}
 const sample={...blank,stage:3,...attachImport(blank,mesh,null)}
 assert.deepEqual([sample.name,sample.source,sample.stage,sample.active,sample.files.length],['Scout','import',3,'k.glb',1])
 assert.deepEqual(observed(sample),[])
})
