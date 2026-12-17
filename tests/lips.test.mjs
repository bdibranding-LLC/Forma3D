import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {pinHead,verifyHead,templateRevision} from '../src/headLock.js'
import {character} from '../src/model.js'
import {makeVersion,editProject,restoreVersion,travel,activeProject} from '../src/versions.js'
import {bodyFile,poseOptions} from '../src/poses.js'

test('lip correction is independent of facial hair and older named versions',()=>{
 const p=pinHead(character('Brandon','brandon',true))
 assert.equal(p.relaxedLips,true)
 const earlier={...p,headRevision:templateRevision,beard:'goatee'}
 delete earlier.relaxedLips
 assert.equal(pinHead(earlier).relaxedLips,false)
 const saved={name:'Old version',project:earlier}
 const db={current:p.id,projects:[p]}
 const next=editProject(db,p.id,{beard:'stubble'},0)
 const restored=restoreVersion(next,saved,makeVersion(activeProject(next),'Before','automatic'))
 assert.equal(activeProject(restored).relaxedLips,false)
 assert.equal(activeProject(restored).beard,'goatee')
 assert.equal(activeProject(travel(restored)).relaxedLips,true)
 assert.equal(activeProject(travel(restored)).beard,'stubble')
 assert.equal(earlier.relaxedLips,undefined)
 assert.equal(pinHead(character('Uploaded')).relaxedLips,undefined)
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

for(const [pose] of poseOptions) test('[library] lip preview preserves jaw, cranium and anchors for '+pose,async()=>{
 const file=corrected=>readFileSync(new URL('../public'+bodyFile(pose,corrected),import.meta.url))
 const before=file(false),after=file(true)
 await verifyHead(after,pose,true)
 await assert.rejects(verifyHead(before,pose,true),/protected head/)
 await assert.rejects(verifyHead(after,pose,false),/protected head/)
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
