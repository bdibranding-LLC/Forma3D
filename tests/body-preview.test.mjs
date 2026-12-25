import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {Box3,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {createBodyPreviewModel} from '../src/bodyPreview.js'
import {bodyDefaults,portraitPreviewSize} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {readMotionGLB} from '../src/motionGLB.js'

const portrait={...bodyDefaults,detail:'portrait',hair:'bald'}
const head=model=>model.getObjectByName('Head sculpt')
const maps=model=>{
 const {map,normalMap,roughnessMap}=head(model).material
 return [map,normalMap,roughnessMap]
}
function setup(t){
 const preview=createBodyPreviewModel()
 t.after(()=>preview.dispose())
 if(!globalThis.FileReader){
  globalThis.FileReader=class{
   async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 return preview
}

test('height drags reuse geometry without accumulating scale or deferring validation',async t=>{
 const preview=setup(t)
 for(const detail of ['game','detailed']){
  const start={...bodyDefaults,detail}
  const model=preview.update(start),geometry=head(model).geometry
  const count=preview.triangles
  for(let cm=150;cm<=210;cm++){
   const next=preview.update({...start,height:cm/100})
   assert.ok(next===model&&head(next).geometry===geometry)
   assert.equal(preview.triangles,count)
   assert.equal(next.scale.y,cm/100/start.height)
  }
  const box=new Box3().setFromObject(model,true)
  assert.ok(Math.abs(box.max.y-2.1)<.001&&Math.abs(box.min.y)<.001)
  for(const height of [1.49,2.11,NaN])assert.throws(()=>preview.update({...start,height}),/body measurements/)
  assert.equal(preview.update(start).scale.y,1)
  // Saving before the next animation frame should still use the final edit.
  const final={...start,height:1.51,shirt:'#35496e'}
  const actual=await preview.exportModel(final)
  const expected=await new GLTFExporter().parseAsync(bodyModel(final),{binary:true})
  assert.ok(Buffer.from(actual).equals(Buffer.from(expected)))
 }
})

test('a rig created after resizing scales once and exports neutral geometry and fresh atlas samples',async t=>{
 const preview=setup(t),model=preview.update(portrait),original=maps(model)
 const small={...portrait,height:1.5},large={...portrait,height:2.1,pants:'#bfb8ac'}
 preview.update(small)
 const rig=preview.update(small,'smile',.8)
 const lips=rig.children.find(m=>m.material?.name==='Lips')
 function lipPoint(height){
  rig.updateMatrixWorld(true)
  const pivot=rig.getObjectByName('Head').getWorldPosition(new Vector3())
  assert.ok(Math.abs(pivot.y-1585*height/1780)<1e-6)
  return lips.getVertexPosition(0,new Vector3()).applyMatrix4(lips.matrixWorld)
 }
 const low=lipPoint(small.height)
 assert.ok(preview.update(large,'smile',.8)===rig)
 assert.ok(lipPoint(large.height).distanceTo(low.multiplyScalar(large.height/small.height))<1e-6)
 assert.ok(preview.update(large)===model)
 assert.equal(model.scale.y,large.height/portrait.height)
 assert.ok(maps(model).every((map,i)=>map===original[i]))
 assert.ok(preview.update(large,'blink')===rig)
 // Use small test PNGs but the real geometry exporter and worker input.
 const fresh=bodyModel(large),samples=unwrapHead(head(fresh),large.height)
 const {Worker}=globalThis
 t.after(()=>{if(Worker)globalThis.Worker=Worker;else delete globalThis.Worker})
 globalThis.Worker=class{
  postMessage(data){
   assert.deepEqual(data,samples)
   this.onmessage({data:encodeSkinMaps(skinMaps(data,64),deflateSync)})
  }
  terminate(){}
 }
 const {json,bin}=readMotionGLB(await preview.exportModel(large))
 assert.equal(json.images.length,3)
 assert.ok(!json.skins&&!json.nodes.some(n=>n.matrix||n.scale))
 assert.ok(!json.meshes.some(m=>m.primitives.some(p=>p.targets)))
 const node=json.nodes.find(n=>n.name==='Head sculpt')
 const accessor=json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION]
 const view=json.bufferViews[accessor.bufferView]
 const positions=new Float32Array(bin.buffer,bin.byteOffset+(view.byteOffset??0)+(accessor.byteOffset??0),accessor.count*3)
 assert.deepEqual(positions,head(fresh).geometry.attributes.position.array)
 assert.ok(preview.update(large,'blink')===rig)
})

test('one set of maps survives build and shoulder edits, then releases on invalidation or close',t=>{
 const preview=setup(t)
 function watch(model){
  const textures=maps(model),disposed=[0,0,0]
  textures.forEach((map,i)=>{
   assert.equal(map.image.width,portraitPreviewSize)
   map.addEventListener('dispose',()=>disposed[i]++)
  })
  return {textures,disposed}
 }
 let settings=portrait,model=preview.update(settings),tracked=watch(model)
 for(const patch of [{build:.8},{shoulders:1.2},{height:2.1,build:1.2},{shoulders:.8}]){
  settings={...settings,...patch}
  const replacement=preview.update(settings)
  assert.ok(replacement!==model)
  assert.ok(maps(replacement).every((map,i)=>map===tracked.textures[i]))
  assert.deepEqual(tracked.disposed,[0,0,0])
  const lid=replacement.getObjectByName('Left upper eyelid')
  assert.ok(lid.material===head(replacement).material&&lid.geometry.attributes.uv)
  model=replacement
 }
 settings={...settings,skin:'#84503a'}
 assert.ok(preview.update(settings)===model)
 assert.ok(maps(model).every((map,i)=>map===tracked.textures[i]))
 assert.deepEqual(tracked.disposed,[0,0,0])
 for(const patch of [{head:'square'},{head:'round'}]){
  settings={...settings,...patch}
  model=preview.update(settings)
  assert.ok(maps(model).every((map,i)=>map!==tracked.textures[i]))
  assert.deepEqual(tracked.disposed,[1,1,1])
  tracked=watch(model)
 }
 preview.update(bodyDefaults)
 assert.deepEqual(tracked.disposed,[1,1,1])
 tracked=watch(preview.update(portrait))
 preview.dispose()
 preview.dispose()
 assert.deepEqual(tracked.disposed,[1,1,1])
})
