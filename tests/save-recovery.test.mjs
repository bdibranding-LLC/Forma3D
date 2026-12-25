import test from 'node:test'
import assert from 'node:assert/strict'
import {character} from '../src/model.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {addVersion,editProject,makeVersion,versionsFor} from '../src/versions.js'
import {conflictProjects,copyConflict,createSaveQueue} from '../src/saveQueue.js'

test('a conflict after switching projects preserves both edits and their versions without touching originals',async t=>{
 const a=character('A'),b=character('B'),c=character('C')
 const initial={version:1,current:a.id,projects:[a,b,c],revision:'first'}
 let saved=editProject(initial,c.id,{brief:'Already saved'},0)
 saved=addVersion(addVersion(saved,makeVersion(a,'Baseline A')),makeVersion(b,'Baseline B'))
 const queue=createSaveQueue(initial,async body=>{
  if(body.revision==='first')return {ok:true,revision:body.writeId}
  throw Object.assign(Error('Conflict'),{status:409})
 },()=>{})
 t.after(()=>queue.dispose())
 queue.edit(saved)
 await queue.flush()
 assert.equal(queue.lastSaved,saved)
 const first=editProject(saved,a.id,{brief:'Local A'},1)
 queue.edit(first)
 const second=editProject({...first,current:b.id},b.id,{brief:'Local B'},2)
 queue.edit(second)
 await queue.flush()
 assert.equal(queue.conflict,true)
 assert.equal(queue.lastSaved,saved)
 assert.deepEqual(conflictProjects(queue.latest,queue.lastSaved).map(p=>p.id),[a.id,b.id])
 const remote={...saved,revision:'latest',projects:[{...a,brief:'Remote A'},{...b,brief:'Remote B'},saved.projects[2]]}
 const before=JSON.stringify([remote,second])
 const next=copyConflict(queue.latest,remote,queue.lastSaved)
 assert.equal(next.revision,'latest')
 assert.equal(next.projects.length,5)
 assert.deepEqual(next.projects.slice(0,3),remote.projects)
 const [copyA,copyB]=next.projects.slice(3)
 assert.equal(next.current,copyB.id)
 for(const [copy,original] of [[copyA,a],[copyB,b]]){
  assert.equal(copy.brief,'Local '+original.name)
  assert.notEqual(copy.id,original.id)
  const [version]=versionsFor(next,copy.id)
  assert.equal(version.name,'Baseline '+original.name)
  assert.equal(version.project.id,copy.id)
  assert.notEqual(version.id,versionsFor(saved,original.id)[0].id)
 }
 assert.equal(JSON.stringify([remote,second]),before)
})

test('version-only changes, new sources and their current and historical scene references survive a conflict',()=>{
 const original=character('Original'),scene=sceneProject('Scene')
 const saved={current:original.id,projects:[original,scene]}
 const source={...character('Actor'),files:[{key:'actor.glb',type:'glb',enabled:true,kind:'Body'}]}
 const edited={...scene,...addInstance(scene,source)}
 const local=addVersion(addVersion({current:scene.id,projects:[structuredClone(original),edited,source]},
  makeVersion(original,'Only a version changed')),makeVersion(edited,'First layout'))
 const next=copyConflict(local,saved,saved)
 assert.equal(next.projects.length,5)
 const [originalCopy,sceneCopy,sourceCopy]=next.projects.slice(2)
 assert.equal(versionsFor(next,originalCopy.id)[0].name,'Only a version changed')
 for(const project of [sceneCopy,versionsFor(next,sceneCopy.id)[0].project]){
  assert.equal(project.instances[0].sourceId,sourceCopy.id)
  assert.equal(project.instances[0].project.id,sourceCopy.id)
 }
 assert.equal(edited.instances[0].sourceId,source.id)
})

for(const status of [400,413,503])test('save failure '+status+' keeps the cause and preserves pending changes for retry',async t=>{
 const attempts=[],states=[]
 const failure=Object.assign(Error('Rejected'),{status})
 const queue=createSaveQueue({revision:'base'},async body=>{
  attempts.push(body)
  if(attempts.length===1)throw failure
  return {ok:true,revision:body.writeId}
 },(label,issue)=>states.push({label,issue}))
 t.after(()=>queue.dispose())
 const original={brief:'Changed data'},latest={brief:'Less'}
 queue.edit(original)
 await queue.flush()
 assert.deepEqual(states.at(-1),{label:'Retry save',issue:failure})
 assert.equal(queue.latest,original)
 queue.edit(latest)
 await queue.retry()
 if(status===503){
  assert.equal(attempts.length,3)
  assert.deepEqual(attempts[0],attempts[1])
  assert.equal(attempts[2].revision,attempts[1].writeId)
 }else{
  assert.equal(attempts.length,2)
  assert.equal(attempts[1].revision,'base')
  assert.notEqual(attempts[0].writeId,attempts[1].writeId)
 }
 assert.equal(attempts.at(-1).brief,latest.brief)
 assert.equal(queue.lastSaved,latest)
 assert.deepEqual(states.at(-1),{label:'Saved locally',issue:undefined})
})
