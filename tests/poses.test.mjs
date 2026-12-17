import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {bodyFile,displayPose,poseOptions} from '../src/poses.js'
import {initialView} from '../src/model.js'
import {checkRender} from '../server/app.mjs'
import {defaultLighting,renderSettings} from '../src/renderSettings.js'

test('Brandon defaults to A, imports and motions stay independent of the editor pose',()=>{
 const p={source:'brandon',stage:2,hair:0,move:4}
 assert.equal(displayPose(p),'a')
 assert.equal(displayPose({...p,pose:'unknown'}),'a')
 assert.equal(displayPose({...p,source:'import',pose:'t'}),null)
 assert.equal(initialView({...p,pose:'relaxed'}),'3D model')
 assert.equal(initialView({...p,stage:5,pose:'relaxed'}),'Motion')
 assert.throws(()=>bodyFile('bad'))
 const frame={width:600,height:900,position:[0,.8,4],target:[0,.8,0],quaternion:[0,0,0,1],fov:28}
 const spec=renderSettings(frame,defaultLighting,'preview')
 for(const [pose] of poseOptions) assert.equal(checkRender({...spec,pose}).pose,pose)
 for(const pose of [1,'bad','',null,[]])assert.throws(()=>checkRender({...spec,pose}),/body pose/)
})

test('[library] baked poses have mirrored hands, level shoulders, planted feet, and the same scalp alignment',()=>{
 const manifest=JSON.parse(readFileSync(new URL('../public/studio/poses.json',import.meta.url)))
 for(const [pose] of poseOptions){
  const bytes=readFileSync(new URL('../public'+bodyFile(pose),import.meta.url))
  const doc=JSON.parse(bytes.subarray(20,20+bytes.readUInt32LE(12)))
  const meta=doc.scenes[0].extras
  assert.equal(meta.pose,pose)
  assert.deepEqual(meta,manifest[pose])
  assert.deepEqual(meta.hairMatrix,manifest.a.hairMatrix)
  assert.deepEqual(meta.drape,manifest.a.drape)
  const bounds=name=>doc.accessors[doc.meshes[doc.nodes.find(n=>n.name===name).mesh].primitives[0].attributes.POSITION]
  const arms=bounds('Arms')
  assert.ok(Math.abs(arms.max[0]+arms.min[0])<.001)
  const span=arms.max[0]-arms.min[0]
  assert.ok(pose==='a'?span>1.29&&span<1.4:pose==='t'?span>1.78:span<.8)
  const shirt=bounds('Shirt')
  assert.ok(Math.abs(shirt.min[0]+shirt.max[0])<.003)
  const left=bounds('Shoe_L'),right=bounds('Shoe_R')
  assert.ok(Math.max(Math.abs(left.min[1]),Math.abs(right.min[1]))<.002)
  assert.ok(Math.abs(left.max[0]+right.min[0])<.001)
  const eyeL=bounds('Eye_L'),eyeR=bounds('Eye_R')
  assert.ok(Math.abs(eyeL.min[1]-eyeR.min[1])<.003)
  // The camera and spine both use x=0. A straight rig alone doesn't
  // guarantee that the scan attached to the skull looks straight ahead.
  const center=(a,i)=>(a.min[i]+a.max[i])/2
  const face=(center(eyeL,0)+center(eyeR,0))/2
  const turn=center(eyeL,2)-center(eyeR,2)
  assert.ok(Math.abs(face)<.0001,pose+' face offset (mm): '+face*1000)
  assert.ok(Math.abs(turn)<.0001,pose+' eye depth difference (mm): '+turn*1000)
  assert.ok(Math.abs(center(bounds('Beard'),0))<.001)
  assert.ok(Math.abs(center(bounds('Mouth'),0))<.002)
  assert.ok(Math.abs(center(bounds('Waistband'),0)-face)<.001)
  // Compare the upper shirt on either side of the neck at equal X distances.
  const offset=28+bytes.readUInt32LE(12)+doc.bufferViews[shirt.bufferView].byteOffset+(shirt.byteOffset||0)
  const side=[-Infinity,-Infinity]
  for(let i=0;i<shirt.count;i++){
   const x=bytes.readFloatLE(offset+i*12)
   if(Math.abs(x)>.15&&Math.abs(x)<.2){
    const k=Number(x>0)
    side[k]=Math.max(side[k],bytes.readFloatLE(offset+i*12+4))
   }
  }
  assert.ok(Math.abs(side[0]-side[1])<.008,pose+' shoulder difference '+Math.abs(side[0]-side[1]))
 }
})
