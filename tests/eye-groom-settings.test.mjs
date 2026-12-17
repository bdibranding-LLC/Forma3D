import test from 'node:test'
import assert from 'node:assert/strict'
import {character} from '../src/model.js'
import {sculptFor,validSculpt,faceSettings} from '../src/sculpt.js'
import {activeProject,editProject,makeVersion,restoreVersion,timeline,travel} from '../src/versions.js'

test('legacy projects get natural strands, and zero density is preserved independently',()=>{
 const p={source:'brandon',sculpt:{eyeSpacing:28,browHeight:20,eyeColor:'#123456'}}
 const s=sculptFor(p)
 assert.deepEqual([s.browDensity,s.lashDensity,s.lashLength,s.browColor,s.lashColor],[72,65,0,null,null])
 assert.ok(validSculpt(s))
 assert.deepEqual(p.sculpt,{eyeSpacing:28,browHeight:20,eyeColor:'#123456'})
 const off=faceSettings({...p,sculpt:{...p.sculpt,browDensity:0,lashColor:'#ABCE00'}}).sculpt
 assert.deepEqual([off.browDensity,off.lashDensity,off.lashColor,off.eyeColor],[0,65,'#abce00','#123456'])
 assert.equal(sculptFor({sculpt:{lashDensity:0}}).lashDensity,0)
 assert.deepEqual(faceSettings({...p,source:'import'}),{})
})

test('strand settings reject out-of-range build jobs and sanitize imported projects',()=>{
 for(const field of ['browDensity','lashDensity','lashLength']){
  const min=field==='lashLength'?-100:0
  for(const v of [min,0,100])assert.ok(validSculpt({[field]:v}))
  for(const v of [min-1,101,12.5,'40',null,NaN,Infinity])assert.equal(validSculpt({[field]:v}),false)
  assert.equal(sculptFor({sculpt:{[field]:min-5}})[field],min)
  assert.equal(sculptFor({sculpt:{[field]:120}})[field],100)
  assert.equal(sculptFor({sculpt:{[field]:'52'}})[field],sculptFor({})[field])
 }
 for(const field of ['browColor','lashColor']){
  for(const v of [null,'#ABCdef'])assert.ok(validSculpt({[field]:v}))
  for(const v of ['bad','hair','#fff',123,{},[]]){
   assert.equal(validSculpt({[field]:v}),false)
   assert.equal(sculptFor({sculpt:{[field]:v}})[field],null)
  }
 }
})

test('eye grooms round-trip through undo, redo, a named version and the Blender job',()=>{
 const p=character('Brandon','brandon',true)
 let db={current:p.id,projects:[p]}
 const set=(patch,time)=>{db=editProject(db,p.id,{sculpt:{...sculptFor(activeProject(db)),...patch}},time)}
 set({lashLength:10},1);set({lashLength:30},2)
 set({lashDensity:90},3);set({browDensity:0},4)
 set({browColor:'#39251f'},5);set({lashColor:'#b4552b'},6)
 assert.equal(timeline(db).past.length,5)
 assert.equal(sculptFor(activeProject(travel(db))).lashColor,null)
 assert.equal(sculptFor(activeProject(travel(travel(db),true))).lashColor,'#b4552b')
 const saved=JSON.parse(JSON.stringify(makeVersion(activeProject(db),'Strands')))
 set({browColor:null,browDensity:72},7)
 const restored=activeProject(restoreVersion(db,saved,makeVersion(activeProject(db),'Before')))
 const s=faceSettings(restored).sculpt
 assert.ok(validSculpt(s))
 assert.deepEqual([s.browDensity,s.lashDensity,s.lashLength,s.browColor,s.lashColor],[0,90,30,'#39251f','#b4552b'])
})
