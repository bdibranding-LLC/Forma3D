import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Mesh,Group} from 'three'
import {character} from '../src/model.js'
import {faceSettings,validSculpt,sculptFor} from '../src/sculpt.js'
import {applySculpt} from '../src/liveSculpt.js'
import {upperOffsetAt,upperControls} from '../src/upperFace.js'
import {makeVersion,activeProject,editProject,travel,restoreVersion} from '../src/versions.js'

const shape={cheekHeight:65,cheekFullness:50,eyeSpacing:46,eyeWidth:45,eyeOpening:45,eyeTilt:30,
 browHeight:40,browArch:55,browTilt:25,browThickness:35}
const settings=sculpt=>sculptFor({sculpt})
const delta=(p,s)=>upperOffsetAt(...p,settings(s))
const near=(a,b,tol=1e-7)=>assert.ok(Math.abs(a-b)<tol,a+' vs '+b)

test('upper face sliders start neutral on older projects and survive undo, versions and export',()=>{
 const base=character('Brandon','brandon',true)
 let db={current:base.id,projects:[base]}
 for(const key of upperControls){
  assert.equal(sculptFor(base)[key],0)
  assert.ok(validSculpt({[key]:-100})&&validSculpt({[key]:100}))
  for(const value of [-101,101,1.2,NaN,'3',null])assert.equal(validSculpt({[key]:value}),false)
  db=editProject(db,base.id,{sculpt:{...sculptFor(activeProject(db)),[key]:shape[key]}},10)
 }
 const version=JSON.parse(JSON.stringify(makeVersion(activeProject(db),'Cheeks and eyes')))
 for(const key of [...upperControls].reverse()){
  assert.equal(activeProject(db).sculpt[key],shape[key])
  db=travel(db)
  assert.equal(sculptFor(activeProject(db))[key],0)
 }
 const restored=activeProject(restoreVersion(db,version,makeVersion(base,'Original')))
 assert.deepEqual(faceSettings(restored).sculpt,settings(shape))
 assert.deepEqual(faceSettings({...restored,source:'import'}),{})
})

test('eye spacing translates both spheres rigidly. Shape bends the lids along the eye surface',()=>{
 const s=settings(shape)
 for(const side of [-1,1]){
  const x=side*30.91,y=side<0?1649.98:1650.15,z=88.07
  for(const p of [[x,y,z+12],[x+10,y,z],[x,y-12,z]]){
   const offset=upperOffsetAt(...p,s,[],false,true)
   near(offset[0],side*1.61)
   near(offset[1],0);near(offset[2],0)
  }
  const moves={eyeWidth:100,eyeTilt:-80,eyeOpening:95}
  for(const [u,v,d] of [[0,3,11.6],[0,-4,11.5],[9,-1,8.6],[-9,0,7.9]]){
   const [a,b,c]=delta([x+u,y+v,z+d],moves)
   near(Math.hypot(u+a,v+b,d+c),Math.hypot(u,v,d))
  }
  assert.ok(delta([x,y+3,z+12],{eyeOpening:100})[1]>.85)
  assert.ok(delta([x,y-4,z+12],{eyeOpening:100})[1]<-.85)
  assert.ok(side*delta([x+9*side,y,z+9],{eyeWidth:100})[0]>1)
  assert.ok(delta([x+9*side,y,z+9],{eyeTilt:100})[1]>1)
 }
})

test('cheek, arch, tilt and thickness influence distinct landmarks without moving the mouth or ears',()=>{
 const p=[45,1621,89]
 assert.ok(delta(p,{cheekHeight:100})[1]>4)
 assert.ok(delta(p,{cheekFullness:100})[2]>3)
 const crown=[35,1666,104],inner=[15,1666,105],outer=[48,1666,98]
 assert.ok(delta(crown,{browArch:100})[1]>delta(inner,{browArch:100})[1]+1)
 assert.ok(delta(outer,{browTilt:100})[1]>0&&delta(inner,{browTilt:100})[1]<0)
 assert.ok(delta(crown,{browHeight:100})[1]>3)
 assert.ok(delta([35,1670,105],{browThickness:100})[1]>0)
 assert.ok(delta([35,1662,105],{browThickness:100})[1]<0)
 for(const q of [[0,1585,110],[21,1585,110],[0,1621,125],[93,1645,0],[35,1720,66],[60,1599,-55]])
   assert.ok(delta(q,shape).every(v=>Math.abs(v)<1e-10))
})

test('alternating slider groups always gives the same geometry as a single edit, including reset',()=>{
 function entry(){
  const group=new Group()
  for(const name of ['Head','BareHead','Eye_L','Eyelids','InnerEyelids','Beard','BeardUndercoat','Mouth','Hair_1']){
   const g=new BufferGeometry()
   g.setAttribute('position',new Float32BufferAttribute([.048,1.620,.081,.032,1.653,.099,.04,1.666,.102,.037,1.659,.103],3))
   g.setAttribute('normal',new Float32BufferAttribute(Array(4).fill([0,0,1]).flat(),3))
   const mesh=new Mesh(g);mesh.name=name;group.add(mesh)
  }
  return {group}
 }
 const snapshot=e=>e.group.children.map(m=>m.geometry.attributes.position.array.slice())
 const subject=entry(),rest=snapshot(subject)
 for(const sculpt of [{eyeOpening:90},{...shape,chinWidth:20,headSize:60},{...shape,browHeight:-90},{eyeWidth:80},{cheekFullness:40},shape]){
  applySculpt(subject,{sculpt})
  const clean=entry()
  applySculpt(clean,{sculpt})
  assert.deepEqual(snapshot(subject),snapshot(clean))
 }
 const result=snapshot(subject)
 for(const i of [0,1,5,6])assert.deepEqual(result[i].slice(0,3),result[0].slice(0,3))
 for(const i of [7,8])assert.deepEqual(result[i],rest[i])
 applySculpt(subject,{})
 assert.deepEqual(snapshot(subject),rest)
})
