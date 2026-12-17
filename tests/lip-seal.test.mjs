import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Group,Mesh,BufferGeometry,Float32BufferAttribute,Matrix4} from 'three'
import {decodeStrands} from '../src/denseGeometry.js'
import {makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'
import {fitLipSeal,fitLipFibers} from '../src/lipSeal.js'
import {beardGuideCount} from '../src/beardStyles.js'

test('only the protruding oral lining and top of the coarse beard are recessed once',()=>{
 const group=new Group()
 const sample=(name,points)=>{
  const mesh=new Mesh(new BufferGeometry())
  mesh.name=name
  mesh.geometry.setAttribute('position',new Float32BufferAttribute(points.map(v=>v*.001),3))
  group.add(mesh)
  return mesh.geometry.attributes.position
 }
 const rim=sample('Mouth',[0,1591,121,20,1582,111,0,1580,106,26,1580,94])
 const beard=sample('Beard',[0,1571,117,19,1573,110,20,1551,119,42,1573,89])
 const bare=sample('BareMouth',[0,1591,121])
 const original=[rim,beard,bare].map(a=>a.array.slice())
 fitLipSeal(group)
 assert.ok(rim.getZ(0)<.111&&rim.getZ(1)<.104)
 assert.ok(beard.getZ(0)<.114&&beard.getZ(1)<.107)
 assert.deepEqual(rim.array.slice(6),original[0].slice(6))
 assert.deepEqual(beard.array.slice(6),original[1].slice(6))
 assert.deepEqual(bare.array,original[2])
 const fixed=[rim,beard].map(a=>a.array.slice())
 fitLipSeal(group)
 assert.deepEqual([rim.array,beard.array],fixed)
})

const studio=path=>readFileSync(new URL('../public/studio/'+path,import.meta.url))
test('[library] packed lip roots follow skin without overflow, tip movement or mustache edits across poses',()=>{
 const poses=JSON.parse(studio('poses.json'))
 for(const preset of ['','photo-lips/']){
  const file=studio(preset+'beard.hair')
  const data=decodeStrands(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'beard')
  const firstMustache=beardGuideCount('full',data.strands,false)
  for(const pose of ['a','t','relaxed']){
   const groom=makeGroom('BeardFibers',structuredClone(data),createHairDye())
   fitLipFibers(groom,new Matrix4().fromArray(poses[pose].hairMatrix))
   let moved=0
   for(const [batch,mesh] of groom.children.entries()){
    const {position,flow,restFlow,strandArc}=mesh.geometry.attributes
    const original=data.chunks[batch].positions
    assert.deepEqual(restFlow.array,flow.array)
    for(let i=0;i<position.count;i+=2){
     const guide=strandArc.getX(i)
     for(let axis=0;axis<3;axis++){
      const n=i*3+axis,v=position.array[n]
      if(v===original[n])continue
      moved++
      assert.ok(v>0&&v<65535&&Math.abs(v-original[n])<13000)
      assert.equal(v,position.array[n+3])
      assert.ok(i%16!==14&&guide<firstMustache)
     }
    }
   }
   assert.ok(moved>1000)
  }
 }
})
