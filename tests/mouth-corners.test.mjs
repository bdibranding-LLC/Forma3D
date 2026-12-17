import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Matrix4,Vector3} from 'three'
import {decodeStrands} from '../src/denseGeometry.js'
import {makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'
import {fitCornerFibers,cornerWeight} from '../src/mouthCorners.js'
import {beardGuideCount} from '../src/beardStyles.js'
const studio=file=>readFileSync(new URL('../public/studio/'+file,import.meta.url))
const attachment=new Matrix4().fromArray(JSON.parse(studio('poses.json')).a.hairMatrix)

for(const folder of ['','photo-lips/'])test((folder||'original')+' corner fit keeps the beard and central whiskers fixed',()=>{
 for(const name of ['full','short','goatee','stubble','mustache']){
   const file=studio(folder+'beard'+(name==='full'?'':'-'+name)+'.hair')
   const data=decodeStrands(file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'beard')
   const start=name==='mustache'?0:beardGuideCount(name,data.strands,false)
   const groom=makeGroom('BeardFibers',structuredClone(data),createHairDye())
   fitCornerFibers(groom,attachment,name,!!folder)
   const moved=[0,0],root=new Vector3(),point=new Vector3()
   for(const [batch,m] of groom.children.entries()){
     const {position,restPosition,flow,restFlow,strandArc}=m.geometry.attributes
     const original=data.chunks[batch].positions
     const {lowCorner:{value:low},extent:{value:size}}=m.material.uniforms
     assert.equal(restPosition,position)
     assert.deepEqual(restFlow.array,flow.array)
     for(let i=0;i<position.count;i+=2){
       root.fromArray(original,3*i).multiplyScalar(1/65535).multiply(size).add(low).applyMatrix4(attachment).multiplyScalar(1000)
       point.fromBufferAttribute(position,i).multiply(size).add(low).applyMatrix4(attachment).multiplyScalar(1000)
       const change=root.distanceTo(point)
       if(change<.01)continue
       assert.ok(strandArc.getX(i)>=start)
       assert.ok(cornerWeight(root.x,root.y,root.z)>0)
       assert.ok(Number.isFinite(change)&&change<8)
       assert.equal(position.getZ(i),position.getZ(i+1))
       if(i%16===0)moved[Number(root.x>0)]++
     }
   }
   assert.ok(moved.every(n=>n>30),name+' refits both corners')
   const reference=groom.children.at(-1).geometry.attributes.position.array
   const first=reference.slice()
   fitCornerFibers(groom,attachment,name,!!folder)
   assert.deepEqual(reference,first)
 }
})
