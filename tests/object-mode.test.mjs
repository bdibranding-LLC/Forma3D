import {test} from 'node:test'
import assert from 'node:assert/strict'
import {objectProject,objectFileKind,editObject,objectArchive} from '../src/objectModel.js'
import {character,exportParts,initialView,setPart} from '../src/model.js'
import {editProject,activeProject,travel,variantOf,makeVersion} from '../src/versions.js'
import {buildCharacter} from '../src/storage.js'
import {summarize,updateProject} from '../server/mcp-projects.mjs'

const prop=(name='Lamp')=>({name,key:crypto.randomUUID()+'.glb',type:'glb',kind:'Prop',stage:4,
 enabled:true,position:[0,0,0],rotation:[0,0,0],scale:1})

test('object projects keep references and multiple meshes separate across reload and variants',()=>{
 const p=objectProject('Desk'),a=prop(),b=prop('Clock')
 assert.equal(character('New').mode,undefined)
 assert.equal(initialView(p),'3D model')
 assert.equal(p.source,'import')
 assert.equal(p.mode,'object')
 assert.equal(p.stage,4)
 for(const ext of ['JpG','jpeg','webp','png'])assert.equal(objectFileKind('plate.'+ext),'Reference')
 for(const ext of ['OBJ','glb'])assert.equal(objectFileKind('lid.'+ext),'Prop')
 assert.equal(objectFileKind('chair.mp4'),null)
 const photo={key:'photo.png',type:'png',stage:4,kind:'Reference',enabled:true}
 for(const f of [a,b,photo])p.files=setPart(p,f)
 p.active=photo.key
 const copy=JSON.parse(JSON.stringify(p))
 assert.equal(initialView(copy),'Portrait')
 assert.deepEqual(exportParts(copy),[a,b])
 assert.equal(variantOf({projects:[p]},copy).mode,'object')
 assert.equal(makeVersion(copy,'v1').project.mode,'object')
 const archive=objectArchive(copy)
 assert.equal(archive.mode,'object')
 assert.deepEqual(archive.files,copy.files)
 assert.equal(archive.steps,undefined)
})

test('object edits preserve source files, reset cleanly and support undo and redo',()=>{
 const p=objectProject('Clock'),a=prop(),b=prop('Hands')
 p.files=[a,b]
 const db={current:p.id,projects:[p]}
 const settings={color:'#443322',pivot:[0,.1,0],spin:'z',metalness:0}
 const next=editProject(db,p.id,old=>editObject(old,b.key,settings),100)
 const edited=activeProject(next)
 assert.deepEqual(exportParts(edited)[1].objectEdits,settings)
 assert.equal(edited.files[0],a)
 assert.equal(b.objectEdits,undefined)
 assert.equal(activeProject(travel(next)),p)
 assert.equal(activeProject(travel(travel(next),true)),edited)
 const clear=editObject(edited,b.key,{spin:undefined,color:undefined,pivot:undefined,metalness:undefined})
 assert.deepEqual(clear.files,p.files)
})

test('older servers cannot silently discard object edits during export',async()=>{
 const p=objectProject('Console')
 const input={parts:[{...prop(),objectEdits:{spin:'y'}}]}
 const calls=[]
 await assert.rejects(buildCharacter(p,input,async path=>{calls.push(path);return {}}),/Restart Forma/)
 assert.deepEqual(calls,['health'])
 await buildCharacter(p,input,async path=>{calls.push(path);return {objectEdits:true}})
 assert.deepEqual(calls,['health','health','build'])
})

test('one material slider gesture undoes together, independently of other properties',()=>{
 const p=objectProject('Teapot'),a=prop()
 p.files=[a]
 const first={current:p.id,projects:[p]}
 const change=(db,patch,time)=>editProject(db,p.id,old=>editObject(old,a.key,patch),time)
 const initial=change(first,{roughness:.8},5)
 const last=change(initial,{roughness:.2},15)
 const next=change(last,{metalness:.35},20)
 assert.equal(activeProject(travel(next)),activeProject(last))
 assert.equal(activeProject(travel(travel(next))),p)
})

test('MCP recognizes object projects and rejects character-specific edits',async()=>{
 const p=objectProject('Desk')
 const db={current:p.id,projects:[p]}
 assert.equal(summarize(p).stage,'Object mode')
 await assert.rejects(updateProject(null,db,{},{},{projectId:p.id,changes:{hair:1}}),/Object mode/)
})
