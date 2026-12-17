import test from 'node:test'
import assert from 'node:assert/strict'
import {character, reviewed, included, steps, chapter, promptFor,initialView} from '../src/model.js'
test('resume the working stage when opening projects',()=>{
 const p=character('Example')
 assert.equal(initialView(p),'Portrait')
 p.stage=1;p.files=[{type:'png'},{type:'glb',enabled:true}]
 assert.equal(initialView(p),'3D model')
 p.stage=5;assert.equal(initialView(p),'Motion')
 p.stage=2;p.source='brandon';assert.equal(initialView(p),'Portrait')
})
test('independent project defaults, workflow indexes and tutorial links',()=>{
  const a=character('Ada'), b=character('Sam','brandon'), c=character('Brandon','brandon',true)
  assert.deepEqual(a.done,[]); assert.deepEqual(b.done,[]); assert.deepEqual(c.done,[0,1])
  assert.equal(a.source,'import');assert.equal(c.hair,2);assert.equal(c.stage,2)
  assert.notEqual(a.id,b.id);assert.equal(steps.length,8);assert.match(chapter(steps[0].time),/t=211s/)
  a.notes[0]='first';assert.equal(b.notes[0],undefined);assert.match(promptFor(a),/Ada/)
})
test('review is reversible and does not skip final stage',()=>{
  const a=character('Test'); const b=reviewed(a)
  assert.deepEqual(a.done,[]);assert.equal(b.stage,1);assert.deepEqual(b.done,[0])
  assert.deepEqual(reviewed({...b,stage:0}).done,[]);assert.equal(reviewed({...b,stage:7}).stage,7)
})
test('only active 3D parts enter the output',()=>{
  const a=character('Test');a.files=[{type:'glb',enabled:true},{type:'obj',enabled:false},{type:'png',enabled:true}]
  assert.equal(included(a).length,1)
})
