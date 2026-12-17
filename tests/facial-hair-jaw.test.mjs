import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferGeometry,Float32BufferAttribute,Mesh,Group} from 'three'
import {character,initialView} from '../src/model.js'
import {faceSettings,validSculpt,sculptFor} from '../src/sculpt.js'
import {headOffsetAt} from '../src/proportion.js'
import {applySculpt} from '../src/liveSculpt.js'
import {lowerControls,lowerOffsetAt} from '../src/lowerFace.js'
import {facialHairColor,hasMustache,toggleMustache,pickBeard} from '../src/facialHair.js'
import {beardGuideCount} from '../src/beardStyles.js'
import {makeVersion,activeProject,editProject,travel,restoreVersion} from '../src/versions.js'
import {checkBeard} from '../server/app.mjs'

const base={...character('Brandon','brandon',true),hair:0,beard:'full'}
const shape={jawWidth:65,jawAngle:-55,jawDepth:40,chinWidth:35,chinHeight:40,chinDepth:55,neckWidth:35,neckDepth:35,neckLength:45}

test('mustache toggles leave the beard selected and standalone switches to clean shaven',()=>{
 assert.equal(hasMustache(base),true)
 for(const [id,count] of Object.entries({full:2430,short:1550,goatee:1550,stubble:680})){
  const p={...base,...pickBeard(base,id)}, no={...p,...toggleMustache(p,false)}
  assert.equal(faceSettings(no).mustache,false)
  assert.equal(no.beard,id)
  assert.equal(initialView(no),'3D model')
  assert.equal(beardGuideCount(id,24000,false),24000-count)
  assert.equal(beardGuideCount(id,24000,true),24000)
  const again={...no,...toggleMustache(no,true)}
  assert.equal(hasMustache(again),true)
 }
 let p={...base,beard:'shaved',beardColor:'#b4552b'}
 assert.equal(hasMustache(p),false)
 assert.equal(faceSettings(p).beardColor,null)
 p={...p,...toggleMustache(p,true)}
 assert.equal(p.beard,'mustache')
 assert.equal(faceSettings(p).beardColor,'#b4552b')
 assert.equal(toggleMustache(p,false).beard,'shaved')
})
test('facial hair keeps an independent color or resolves the hair dye before export',()=>{
 const p={...base,hair:4,hairColor:'#B4552B'}
 assert.equal(facialHairColor(p),null)
 assert.equal(faceSettings({...p,beardColor:'hair'}).beardColor,'#b4552b')
 assert.equal(faceSettings({...p,beardColor:'hair',hairColor:null}).beardColor,null)
 assert.equal(faceSettings({...p,beardColor:'#56372b'}).beardColor,'#56372b')
 assert.equal(faceSettings({...p,source:'import',beardColor:'#56372b'}).beardColor,undefined)
 for(const beardColor of ['hair','invalid','#xxx','#abcd','123456',true,[],4])assert.throws(()=>checkBeard({...p,beardColor}),/color/)
 for(const mustache of ['false',1,0,null,{}])assert.throws(()=>checkBeard({...p,mustache}),/mustache/)
})
test('versions preserve linked dye, whisker selection, jaw, chin and neck settings',()=>{
 let db={current:base.id,projects:[base]}
 const edits=[{beardColor:'hair'},{mustache:false},{sculpt:shape}]
 for(const patch of edits)db=editProject(db,base.id,patch,10)
 const snap=JSON.parse(JSON.stringify(makeVersion(activeProject(db),'Edited')))
 db=travel(travel(travel(db)))
 assert.equal(activeProject(db).beardColor,undefined)
 const p=activeProject(restoreVersion(db,snap,makeVersion(base,'Initial')))
 assert.equal(p.beardColor,'hair')
 assert.equal(p.mustache,false)
 assert.deepEqual(faceSettings(p).sculpt,sculptFor({sculpt:shape}))
 for(const field of lowerControls){
   assert.equal(sculptFor(base)[field],0)
   assert.equal(validSculpt({[field]:101}),false)
   assert.equal(validSculpt({[field]:-100}),true)
 }
})
test('jaw, chin and neck displacements follow their labels, avoiding the lip line and collar',()=>{
 const delta=(x,y,z,sculpt)=>{
  const s=sculptFor({sculpt}),h=headOffsetAt(x,y,z,s)
  return lowerOffsetAt(x,y,z,s).map((v,i)=>v+h[i])
 }
 for(const sign of [-1,1]){
  assert.ok(delta(sign*56,1565,50,{jawWidth:100})[0]*sign>5)
  assert.ok(delta(sign*56,1565,50,{jawAngle:100})[1]>5)
  assert.ok(delta(sign*56,1565,50,{jawDepth:100})[2]>5)
  assert.ok(delta(sign*22,1540,99,{chinWidth:100})[0]*sign>4)
  assert.ok(delta(sign*55,1564,0,{neckWidth:100})[0]*sign>5)
 }
 assert.ok(delta(0,1540,105,{chinHeight:100})[1]<-5)
 assert.ok(delta(0,1540,105,{chinDepth:100})[2]>6)
 assert.ok(delta(0,1548,-52,{neckDepth:100})[2]<-3)
 assert.equal(delta(0,1680,0,{neckLength:100})[1],8.5)
 for(const point of [[0,1585,111],[22,1585,107],[32,1651,99],[0,1700,5]])
  assert.ok(delta(...point,{...shape,neckLength:0}).every(v=>Math.abs(v)<1e-10))
 for(const point of [[0,1480,76],[81,1519,-12],[65,1521,-35]])
  assert.ok(delta(...point,shape).every(v=>Math.abs(v)<1e-10))
})
test('jaw and chin reshape matching face and beard surfaces, remain stable and reset exactly',()=>{
 const group=new Group(),entry={group}
 for(const name of ['Head','BareHead','Beard','BeardUndercoat','Shirt']){
  const g=new BufferGeometry()
  g.setAttribute('position',new Float32BufferAttribute([.056,1.565,.05,.023,1.54,.1,.086,1.518,-.03],3))
  const mesh=new Mesh(g);mesh.name=name;group.add(mesh)
 }
 const state=()=>group.children.map(m=>m.geometry.attributes.position.array.slice())
 const neutral=state()
 applySculpt(entry,{sculpt:shape})
 const result=state()
 assert.notDeepEqual(result[0],neutral[0])
 for(const a of result.slice(1,4))assert.deepEqual(a,result[0])
 assert.deepEqual(result[4],neutral[4])
 assert.deepEqual(result[0].slice(6),neutral[0].slice(6))
 applySculpt(entry,{sculpt:{chinHeight:-100,neckLength:-85,headHeight:23}})
 applySculpt(entry,{sculpt:shape})
 assert.deepEqual(state(),result)
 applySculpt(entry,{})
 assert.deepEqual(state(),neutral)
})
