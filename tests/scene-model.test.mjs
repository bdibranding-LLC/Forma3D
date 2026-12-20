import test from 'node:test'
import assert from 'node:assert/strict'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {sceneProject,libraryProjects,addInstance,updateInstance,duplicateInstance,removeInstance,
 refreshInstance,visibleInstances,sceneFiles,sceneSnapshot} from '../src/sceneModel.js'
import {buildScene,buildSceneInput} from '../src/sceneBuild.js'
import {editProject,activeProject,travel,variantOf} from '../src/versions.js'

const file=(name='Box',enabled=true)=>({key:crypto.randomUUID()+'.glb',type:'glb',kind:'Prop',enabled,
 name,stage:4,position:[0,.2,0],rotation:[20,0,0],scale:1,objectEdits:{color:'#776655',spin:'y'}})
function fixture(){
 const char=character('Scout'),obj=objectProject('Props')
 char.files=[{...file('Scout'),stage:3,kind:'Body',objectEdits:undefined}]
 obj.files=[file(),file('Light'),file('Hidden',false),{type:'jpg',enabled:true,key:'reference.jpg'}]
 return {char,obj,scene:sceneProject('Studio')}
}

test('the shared library indexes projects, never scenes, empty work or reference-only projects',()=>{
 const {char,obj,scene}=fixture(),blank=objectProject('Empty'),studio=character('Brandon','brandon')
 blank.files=[obj.files.at(-1)]
 assert.deepEqual(libraryProjects([blank,obj,scene,studio,char]),[obj,studio,char])
 assert.throws(()=>addInstance(scene,scene))
 assert.throws(()=>addInstance(scene,blank))
 assert.equal(scene.mode,'scene')
})

test('snapshots freeze visible material changes, omit notes and photos and refresh without moving',()=>{
 const {obj,scene}=fixture()
 obj.notes={0:'private'}
 obj.brief='private'
 Object.assign(scene,addInstance(scene,obj,[1,2,3]))
 const a=scene.instances[0]
 assert.equal(a.project.files.length,2)
 assert.equal(JSON.stringify(scene).includes('private'),false)
 obj.files[0].objectEdits.color='#cccccc'
 assert.equal(a.project.files[0].objectEdits.color,'#776655')
 Object.assign(scene,refreshInstance(scene,a.id,obj))
 assert.equal(scene.instances[0].project.files[0].objectEdits.color,'#cccccc')
 assert.deepEqual(scene.instances[0].position,[1,2,3])
 assert.throws(()=>refreshInstance(scene,a.id,character('Other')))
 assert.throws(()=>sceneSnapshot(obj,'unavailable'))
})

test('a prop can be placed separately or duplicated, hidden, removed and restored independently',()=>{
 const {obj,scene}=fixture(),key=obj.files[1].key
 Object.assign(scene,addInstance(scene,obj,undefined,key))
 const a=scene.active
 assert.deepEqual(scene.instances[0].project.files.map(f=>f.key),[key])
 Object.assign(scene,duplicateInstance(scene,a))
 const b=scene.active
 assert.notEqual(a,b)
 assert.notDeepEqual(scene.instances[0].position,scene.instances[1].position)
 const db={projects:[scene],current:scene.id}
 const hidden=editProject(db,scene.id,updateInstance(scene,a,{enabled:false}),1)
 assert.deepEqual(visibleInstances(activeProject(hidden)).map(i=>i.id),[b])
 assert.equal(sceneFiles(scene).length,1)
 const removed=editProject(hidden,scene.id,removeInstance(activeProject(hidden),b),2)
 assert.equal(activeProject(removed).instances.length,1)
 assert.equal(activeProject(travel(removed)),activeProject(hidden))
 assert.equal(variantOf(db,scene).instances.length,2)
})

test('scene exports preserve grouping, rig settings, prop edits and omit hidden instances',()=>{
 const {char,obj,scene}=fixture()
 assert.throws(()=>buildSceneInput(scene),/visible/i)
 const studio=character('Brandon','brandon')
 studio.pose='relaxed'
 studio.shirt='#884422'
 for(const p of [char,studio,obj])Object.assign(scene,addInstance(scene,p))
 Object.assign(scene,updateInstance(scene,scene.instances[0].id,{enabled:false}))
 const job=buildSceneInput(scene)
 assert.equal(job.mode,'scene')
 assert.equal(job.instances.length,2)
 const [first,last]=job.instances
 assert.equal(first.project.pose,'relaxed')
 assert.equal(first.project.shirt,'#884422')
 assert.deepEqual(last.position,scene.instances[2].position)
 assert.equal(last.project.parts.length,2)
 assert.deepEqual(last.project.parts[0].objectEdits,obj.files[0].objectEdits)
 assert.throws(()=>addInstance(scene,obj,[0,NaN,0]))
})

test('a selected part can refresh independently while the original and duplicate stay separate',()=>{
 const {obj,scene}=fixture()
 const part=obj.files[1]
 Object.assign(scene,addInstance(scene,obj,[3,0,1],part.key))
 const first=scene.active
 Object.assign(scene,duplicateInstance(scene,first))
 const second=scene.active
 Object.assign(scene,updateInstance(scene,second,{name:'Desk lamp',scale:1.7,enabled:false}))
 part.objectEdits.color='#96dbff'
 obj.files.reverse()
 Object.assign(scene,refreshInstance(scene,second,obj))
 const [old,fresh]=scene.instances
 assert.equal(old.project.files[0].objectEdits.color,'#776655')
 assert.equal(fresh.project.files[0].objectEdits.color,'#96dbff')
 assert.equal(fresh.project.files.length,1)
 assert.deepEqual([fresh.name,fresh.position,fresh.scale,fresh.enabled],['Desk lamp',[4,0,1],1.7,false])
 part.enabled=false
 assert.throws(()=>refreshInstance(scene,second,obj),/no longer visible/)
 assert.equal(sceneFiles(scene).length,1)
})

test('scene export requires server support and sends only resolved visible builds',async()=>{
 const {obj,scene}=fixture()
 Object.assign(scene,addInstance(scene,obj))
 const requests=[]
 const request=async(...args)=>{requests.push(args);return {}}
 await assert.rejects(buildScene(scene,undefined,request),/Restart Forma/)
 assert.deepEqual(requests,[['health']])
 const render={quality:'preview'}
 const result=await buildScene(scene,render,async(...args)=>args[0]==='health'?{sceneMode:true}:args)
 assert.deepEqual(result,['build','POST',buildSceneInput(scene,render)])
 assert.equal(result[2].instances[0].project.parts.length,2)
 assert(!('sourceId' in result[2].instances[0]))
})

test('studio actors and library hairstyles share the export budget and hidden placements still occupy slots',()=>{
 const {char,scene}=fixture()
 char.hair='a'.repeat(16)
 const actor=character('Studio actor','brandon')
 for(let n=0;n<4;n++)Object.assign(scene,addInstance(scene,actor))
 Object.assign(scene,addInstance(scene,char))
 assert.throws(()=>buildSceneInput(scene),/four studio/)
 Object.assign(scene,updateInstance(scene,scene.active,{enabled:false}))
 assert.equal(buildSceneInput(scene).instances.length,4)
 for(let n=5;n<32;n++)Object.assign(scene,addInstance(scene,char))
 assert.throws(()=>duplicateInstance(scene,scene.active),/32/)
})
