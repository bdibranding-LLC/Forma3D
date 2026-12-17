import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry, Float32BufferAttribute, Mesh, Group} from 'three'
import {pinHead} from '../src/headLock.js'
import {character} from '../src/model.js'
import {proportions,proportionAt,headOffsetAt} from '../src/proportion.js'
import {sculptFor,validSculpt,faceSettings} from '../src/sculpt.js'
import {applySculpt} from '../src/liveSculpt.js'
import {makeVersion,editProject,restoreVersion,activeProject,travel} from '../src/versions.js'

const shape={headSize:35,headWidth:50,headHeight:-12,headDepth:30,craniumWidth:60,
 earSize:65,earHeight:34,earFlare:70,earTilt:75,earLobe:55}
const normalized=sculpt=>sculptFor({sculpt})

test('head and ear edits round trip through versions, undo, and the export payload',()=>{
 const p=pinHead(character('Brandon','brandon',true))
 let db={current:p.id,projects:[p]}
 const initial=makeVersion(p,'Before')
 const entries=Object.entries(shape)
 for(const [field,value] of entries){
   assert.equal(sculptFor(p)[field],0)
   for(const bad of [1.5,-101,101,null,'100'])assert.equal(validSculpt({[field]:bad}),false)
   db=editProject(db,p.id,{sculpt:{...sculptFor(activeProject(db)),[field]:value}},10)
 }
 const version=JSON.parse(JSON.stringify(makeVersion(activeProject(db),'After')))
 assert.deepEqual(faceSettings(version.project).sculpt,normalized(shape))
 assert.ok(validSculpt(version.project.sculpt))
 for(const [key] of entries.reverse()){
   db=travel(db)
   assert.equal(sculptFor(activeProject(db))[key],0)
 }
 assert.deepEqual(sculptFor(activeProject(restoreVersion(db,version,initial))),normalized(shape))
})

test('the neck base stays fixed, the cranium starts above eye level and ear actions spare the face',()=>{
 const crown=normalized({craniumWidth:100})
 assert.equal(proportions.length,10)
 for(const [x,y,z] of [[67,1525,19],[0,1300,-40],[-71,1518,30]])
   assert.ok(proportionAt(x,y,z,normalized(shape)).every(v=>v===0))
 assert.equal(headOffsetAt(60,1720,0,crown)[0],6)
 assert.equal(headOffsetAt(31,1650,92,crown)[0],0)
 for(const sign of [1,-1]){
   const wide=normalized({earFlare:100})
   assert.ok(sign*proportionAt(sign*92,1641,-7,wide)[0]>3.9)
   assert.ok(proportionAt(sign*92,1641,-7,normalized({earHeight:100}))[1]>4.9)
   assert.ok(proportionAt(sign*91,1660,0,normalized({earTilt:100}))[2]<-3)
   assert.ok(proportionAt(sign*82,1602,10,normalized({earLobe:100}))[1]<-3)
   assert.equal(proportionAt(sign*92,1641,-7,normalized({earLobe:100}))[1],0)
   const ear=normalized({earSize:100})
   assert.ok(proportionAt(sign*90,1660,0,ear)[1]>0)
   assert.ok(proportionAt(sign*82,1602,10,ear)[1]<0)
   for(const xyz of [[sign*70,1640,62],[sign*31,1650,101],[0,1585,110],[sign*72,1710,0]])
     assert.ok(proportionAt(...xyz,ear).every(v=>v===0))
 }
})

test('attachments follow head scale, never local ear motion. Mixed sculpt resets recover exact rest data',()=>{
 const group=new Group(),entry={group}
 const names=['Head','BareHead','Eye_L','Eye_R','Eyelids','InnerEyelids','Beard','BeardUndercoat','Mouth','BareMouth']
 const points=[.092,1.644,-.009,.035,1.65,.094,.018,1.586,.11,.012,1.612,.111,.04,1.52,.04]
 for(const name of names){
   const geo=new BufferGeometry()
   geo.setAttribute('position',new Float32BufferAttribute(points,3))
   geo.setAttribute('normal',new Float32BufferAttribute(points.map((_,i)=>i%3===0?1:0),3))
   const mesh=new Mesh(geo);mesh.name=name;group.add(mesh)
 }
 const snapshot=()=>group.children.map(m=>m.geometry.attributes.position.array.slice())
 const original=snapshot()
 applySculpt(entry,{sculpt:{earFlare:100}})
 const ears=snapshot()
 for(const [i,v] of ears.entries()){
   if(i<2)assert.ok(v[0]>original[i][0]+.0039)
   else assert.deepEqual(v,original[i])
   assert.deepEqual(v.slice(3),original[i].slice(3))
 }
 const sculpt={...shape,lipWidth:38,upperLip:20,noseWidth:30,eyeColor:'#568ab8'}
 applySculpt(entry,{sculpt})
 const first=snapshot()
 for(const [i,v] of first.entries()){
   assert.ok(v[3]>original[i][3])
   assert.deepEqual(v.slice(12),original[i].slice(12))
   assert.ok(group.children[i].geometry.attributes.normal.array.every(Number.isFinite))
 }
 for(const settings of [{headWidth:50},{lipWidth:-45},{earSize:-60},{noseWidth:93},{}]){
   applySculpt(entry,{sculpt:settings})
   applySculpt(entry,{sculpt})
   assert.deepEqual(snapshot(),first)
 }
 applySculpt(entry,{})
 assert.deepEqual(snapshot(),original)
})
