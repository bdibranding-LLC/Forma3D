import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Group,Mesh,BufferGeometry,Float32BufferAttribute,MeshStandardMaterial} from 'three'
import {pinHead,snapshotHead,verifyHead} from '../src/headLock.js'
import {sculptFor,lipSettings,lipMode,offsetAt,validSculpt,faceSettings} from '../src/sculpt.js'
import {applySculpt} from '../src/liveSculpt.js'
import {character} from '../src/model.js'
import {bodyFile,poseOptions} from '../src/poses.js'
import {makeVersion,restoreVersion,activeProject,timeline,editProject,travel} from '../src/versions.js'

test('new head defaults to photo match, previous checkpoints retain original or relaxed mouths',()=>{
 const p=pinHead(character('Brandon','brandon',true))
 assert.equal(lipMode(p),'matched')
 for(const mode of ['previous','relaxed','matched']){
  const face={...p,...lipSettings(mode)}
  assert.equal(lipMode(face),mode)
  assert.equal(lipMode(faceSettings(face)),mode)
  assert.equal(lipMode(snapshotHead(face)),mode)
 }
 const {matchedLips,...earlier}=p
 const raw=character('Archived','brandon',true)
 assert.equal(lipMode(snapshotHead(raw)),'previous')
 assert.equal(lipMode(snapshotHead(earlier)),'relaxed')
 const db={current:p.id,projects:[p]}
 const next=restoreVersion(db,{project:earlier},makeVersion(p,'Before'))
 assert.equal(lipMode(activeProject(next)),'relaxed')
 assert.equal(lipMode(activeProject(travel(next))),'matched')
 assert.deepEqual(faceSettings(character('Other')), {})
})
test('sculpt settings round trip, group slider drags, and keep undo boundaries per feature',()=>{
 const p=pinHead(character('Brandon','brandon',true))
 let db={current:p.id,projects:[p]}
 const adjust=(patch,time)=>{db=editProject(db,p.id,{sculpt:{...sculptFor(activeProject(db)),...patch}},time)}
 adjust({lipHeight:20},1);adjust({lipHeight:45},50);adjust({lipWidth:42},100);adjust({eyeColor:'#568ab8'},150)
 assert.equal(timeline(db).past.length,3)
 const restored=JSON.parse(JSON.stringify(makeVersion(activeProject(db),'Look')))
 assert.deepEqual(faceSettings(restored.project),faceSettings(activeProject(db)))
 assert.equal(faceSettings(restored.project).sculpt.eyeColor,'#568ab8')
 assert.equal(sculptFor(activeProject(travel(db))).eyeColor,null)
 assert.equal(sculptFor(activeProject(travel(travel(db)))).lipHeight,45)
 assert.equal(sculptFor(activeProject(travel(travel(travel(db))))).lipHeight,0)
 adjust({eyeColor:'#cc8866'},170);adjust({eyeColor:'#568ab8'},220)
 assert.equal(sculptFor(activeProject(travel(db))).eyeColor,'#cc8866')
 assert.equal(sculptFor(activeProject(travel(travel(db)))).eyeColor,'#568ab8')
 assert.ok(validSculpt(activeProject(db).sculpt))
 for(const bad of [{noseHeight:101},{lipWidth:-101},{noseWidth:1.25},{other:1},{eyeColor:'not a color'},null,[]])assert.equal(validSculpt(bad),false)
})
test('sliders deform from neutral, restore exactly and exclude the chin, eyes and back of head',()=>{
 const samples=[0,1585.5,110,20,1585,110,4,1589,115,12,1612,112,0,1540,110,22,1656,110,0,1585,-95]
 const settings=sculptFor({sculpt:{lipHeight:100,lipWidth:100,upperLip:100,noseWidth:100,noseHeight:100}})
 const heightOnly=sculptFor({sculpt:{lipHeight:100}})
 assert.ok(Math.abs(offsetAt(0,1585.5,110,heightOnly)[1]-3.5)<1e-9)
 assert.ok(offsetAt(20,1585,110,settings)[0]>2.8)
 assert.ok(offsetAt(4,1589,115,settings)[2]>1.1)
 assert.ok(offsetAt(12,1612,112,settings)[1]>4.1)
 assert.ok(offsetAt(12,1612,112,settings,true).every(v=>v===0))
 const geo=new BufferGeometry(),a=new Float32BufferAttribute(samples.map(x=>x*.001),3)
 geo.setAttribute('position',a)
 geo.setAttribute('normal',new Float32BufferAttribute(samples.map((_,i)=>i%3===2?1:0),3))
 const mesh=new Mesh(geo,new MeshStandardMaterial());mesh.name='BareHead'
 const entry={group:new Group()};entry.group.add(mesh)
 const original=a.array.slice()
 applySculpt(entry,{sculpt:settings})
 const applied=a.array.slice()
 assert.notDeepEqual(applied,original)
 assert.deepEqual(applied.slice(12),original.slice(12))
 for(let i=0;i<10;i++){
  applySculpt(entry,{sculpt:{lipHeight:-97,noseWidth:80}})
  applySculpt(entry,{sculpt:settings})
  assert.deepEqual(a.array,applied)
 }
 applySculpt(entry,{})
 assert.deepEqual(a.array,original)
})
function unpack(bytes){
 const end=bytes.readUInt32LE(12)+20
 const doc=JSON.parse(bytes.subarray(20,end))
 function positions(name){
  const node=doc.nodes.find(item=>item.name===name)
  const part=doc.meshes[node.mesh].primitives[0]
  const a=doc.accessors[part.attributes.POSITION],v=doc.bufferViews[a.bufferView]
  const data=new Float32Array(bytes.buffer,bytes.byteOffset+end+8+(v.byteOffset||0)+(a.byteOffset||0),a.count*3)
  // UV seams can split vertices differently when the lip texture is rebaked.
  // Compare unique positions, with 0.001 mm resolution.
  const outer=new Set(),inner=new Set()
  for(let i=0;i<data.length;i+=3){
   const x=Math.round(data[i]*1e6),y=Math.round(data[i+1]*1e6),z=Math.round(data[i+2]*1e6)
   const region=Math.abs(x)<33000 && y>1565000 && y<1602000 && z>89000
   const group=region?inner:outer
   group.add([x,y,z].join(','))
  }
  return {outer,inner,triangles:doc.accessors[part.indices].count/3}
 }
 return {positions,meta:doc.scenes[0].extras}
}

for(const [pose] of poseOptions) test('[library] Photo match preserves jaw, cranium and anchors for '+pose,async()=>{
 const file=corrected=>readFileSync(new URL('../public'+bodyFile(pose,true,corrected),import.meta.url))
 const before=file(false),after=file(true)
 await verifyHead(after,pose,true,true)
 await assert.rejects(verifyHead(before,pose,true,true),/protected head/)
 await assert.rejects(verifyHead(after,pose,true),/protected head/)
 const src=unpack(before),dst=unpack(after)
 assert.equal(src.meta.pose,dst.meta.pose)
 assert.ok(src.meta.hairMatrix.every((v,i)=>Math.abs(v-dst.meta.hairMatrix[i])<.000001))
 for(const name of ['Head','BareHead']){
  const a=src.positions(name),b=dst.positions(name)
  assert.equal(a.triangles,b.triangles)
  assert.equal(a.outer.size,b.outer.size)
  for(const pos of a.outer)assert.ok(b.outer.has(pos),'Unexpected movement outside the mouth at '+pos)
  assert.ok(a.inner.size>1000 && [...a.inner].some(v=>!b.inner.has(v)))
 }
})

test('a quick sculpt pass moves vertices and the next full pass matches sculpting in one step',()=>{
 const points=[0,1585,110, 20,1590,112, -15,1612,112, 40,1640,60, 0,1700,20]
 function head(){
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(points.map(x=>x*.001),3))
  geo.setAttribute('normal',new Float32BufferAttribute(points.map(()=>Math.sqrt(1/3)),3))
  const mesh=new Mesh(geo,new MeshStandardMaterial());mesh.name='BareHead'
  const entry={group:new Group()};entry.group.add(mesh)
  return {entry,position:geo.attributes.position.array,normal:geo.attributes.normal.array}
 }
 const first={sculpt:{headWidth:20,noseWidth:30}},last={sculpt:{headWidth:70,noseWidth:-60,lipHeight:50}}
 const direct=head()
 applySculpt(direct.entry,last)
 const dragged=head()
 applySculpt(dragged.entry,first)
 const settled=dragged.normal.slice()
 assert.equal(applySculpt(dragged.entry,last,true),true)
 assert.deepEqual(dragged.position,direct.position)
 assert.deepEqual(dragged.normal,settled)
 assert.notDeepEqual(dragged.normal,direct.normal)
 assert.ok(dragged.entry.sculptPending)
 assert.equal(applySculpt(dragged.entry,last),true)
 assert.deepEqual(dragged.normal,direct.normal)
 assert.deepEqual(dragged.position,direct.position)
 assert.equal(dragged.entry.sculptPending,0)
 assert.equal(applySculpt(dragged.entry,last),false)
})
