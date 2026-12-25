import test from 'node:test'
import assert from 'node:assert/strict'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {importBatch,runImportBatch} from '../src/importBatch.js'
import {neutralPhoto,neutralView,referenceView} from '../src/compareMath.js'
import {activeProject,deleteVersion,editProject,makeVersion,timeline,undoVersionDeletion,versionsFor} from '../src/versions.js'

test('a file error does not skip later files and only failures are retried',async()=>{
 const project=objectProject('Desk')
 const files=['A.obj','B.obj','C.obj'].map(name=>new File(['fixture'],name))
 const batch=importBatch(project,files,'Prop')
 const attempts=[]
 const first=await runImportBatch(batch,async file=>{
  attempts.push(file.name)
  if(file===files[1])throw Error('Missing faces')
 })
 assert.deepEqual(attempts,['A.obj','B.obj','C.obj'])
 assert.equal(first.rows[1].error,'Missing faces')
 assert.equal(first.rows[0].file,undefined)
 assert.equal(first.rows[2].file,undefined)
 const retried=await runImportBatch(first,async file=>attempts.push(file.name))
 assert.deepEqual(attempts,['A.obj','B.obj','C.obj','B.obj'])
 assert.ok(retried.rows.every(row=>row.added))
 assert.equal(retried.id,project.id)
 assert.equal(retried.stage,project.stage)
})

test('a replacement targets only its failed slot, even with repeated names',async()=>{
 const files=[1,2,3].map(n=>new File([String(n)],'part.obj'))
 const batch=importBatch(character('Actor'),files,'Body')
 const first=await runImportBatch(batch,async file=>{if(file!==files[0])throw Error('Invalid')})
 const replacement=new File(['fixed'],'part.obj')
 const writes=[]
 const fixed=await runImportBatch(first,async file=>writes.push(await file.text()),{index:1,file:replacement})
 assert.deepEqual(writes,['fixed'])
 assert.deepEqual(fixed.rows.map(row=>row.added),[true,true,false])
 assert.equal(fixed.rows[2].file,files[2])
 await runImportBatch(fixed,async file=>writes.push(await file.text()),{index:0,file:replacement})
 assert.deepEqual(writes,['fixed'])
})

test('undoing a version removal restores the exact entry, order and timestamp without rewinding edits',()=>{
 const p=character('Base'),other=character('Other')
 const list=['Newest','Middle','Oldest'].map((name,i)=>({...makeVersion(p,name),createdAt:new Date(3000-1000*i).toISOString()}))
 const db={current:p.id,projects:[p,other],versions:{[p.id]:list}}
 const removed=deleteVersion(db,list[1].id)
 const current=editProject(removed,p.id,{brief:'New work'},5)
 const restored=undoVersionDeletion(current,list[1],1)
 assert.deepEqual(versionsFor(restored),list)
 assert.equal(versionsFor(restored)[1],list[1])
 assert.equal(activeProject(restored),activeProject(current))
 assert.equal(timeline(restored),timeline(current))
 assert.equal(undoVersionDeletion(restored,list[1],1),restored)
 const different={...removed,current:other.id}
 assert.equal(undoVersionDeletion(different,list[1],1),different)
})

test('saved photo framing and camera are restored, and new references start neutral',()=>{
 const orbit={yaw:37,pitch:12,zoom:1.6,x:-.17,y:.08}
 const fit={x:.1,y:-.15,scale:1.1,angle:8,fit:.9,span:1.25,orbit,full:true}
 assert.deepEqual(referenceView(fit),{photo:fit,orbit,full:true})
 assert.deepEqual(referenceView(),{photo:neutralPhoto,orbit:neutralView,full:false})
 assert.deepEqual(referenceView({orbit:{yaw:25}}).orbit,{...neutralView,yaw:25})
})
