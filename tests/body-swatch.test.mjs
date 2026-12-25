import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {bodyModel,bodyTriangles,updateOutfitColors} from '../src/bodyModel.js'
import {bodyDefaults,portraitPreviewSize,portraitMapSize} from '../src/bodyOptions.js'
import {previewSkin} from '../src/portraitAtlas.js'
import {exportPortrait} from '../src/bodyPreview.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {readMotionGLB} from '../src/motionGLB.js'

const names=['Jersey','Ribbed edges','Raglan panels','Track pants','Seams','Knee panels']
function palette(root){
 const colors={}
 root.traverse(o=>{
  if(o.isMesh&&names.includes(o.material.name))colors[o.material.name]=o.material.color.toArray()
 })
 return colors
}

test('clothing swatches match fresh body colors and restore the original pants accents',()=>{
 for(const detail of ['game','detailed']){
  const start={...bodyDefaults,detail,outfit:'utility'}
  const model=bodyModel(start),initial=palette(model)
  const changed={...start,shirt:'#a94536',pants:'#787654'}
  assert.ok(updateOutfitColors(model,null,start,changed))
  assert.deepEqual(palette(model),palette(bodyModel(changed)))
  assert.ok(updateOutfitColors(model,null,changed,start))
  assert.deepEqual(palette(model),initial)
  assert.throws(()=>updateOutfitColors(model,null,start,{...start,shirt:'red'}),/six-digit/)
  for(const setting of [{skin:'#84503a'},{outfit:'jacket'},{height:1.72},{head:'round'}]){
   assert.equal(updateOutfitColors(model,null,start,{...start,...setting}),false)
  }
 }
})

test('Portrait swatches preserve both meshes and skin textures and export the last neutral palette',async t=>{
 const start={...bodyDefaults,detail:'portrait',hair:'bald'}
 const model=bodyModel(start),samples=previewSkin(model,start.height)
 const rig=rigBody(model,start).root
 prepareFace(rig,'local',start)
 const triangles=bodyTriangles(model)
 const head=model.getObjectByName('Head sculpt').material
 const maps=[head.map,head.normalMap,head.roughnessMap]
 const meshes=[]
 for(const root of [model,rig])root.traverse(o=>{if(o.isMesh)meshes.push([o,o.geometry,o.material])})
 let previous=start
 for(const patch of [{shirt:'#a94536'},{pants:'#bfb8ac'},{shirt:'#35496e'}]){
  const next={...previous,...patch}
  assert.ok(updateOutfitColors(model,rig,previous,next))
  assert.deepEqual(palette(rig),palette(model))
  previous=next
 }
 assert.equal(bodyTriangles(model),triangles)
 for(const [mesh,geometry,material] of meshes){
  assert.equal(mesh.geometry,geometry)
  assert.equal(mesh.material,material)
 }
 assert.equal(portraitPreviewSize,512)
 assert.equal(portraitMapSize,4096)
 for(const [i,map] of [head.map,head.normalMap,head.roughnessMap].entries()){
  assert.equal(map,maps[i])
  assert.equal(map.image.width,portraitPreviewSize)
  assert.equal(map.image.height,portraitPreviewSize)
 }
 // Run the real export path with small PNGs so this test does not require
 // a browser, a WebGL context or three full-resolution texture buffers.
 const {Worker,FileReader}=globalThis
 t.after(()=>{
  if(Worker)globalThis.Worker=Worker
  else delete globalThis.Worker
  if(!FileReader)delete globalThis.FileReader
 })
 globalThis.Worker=class{
  postMessage(data){
   assert.equal(data,samples)
   this.onmessage({data:encodeSkinMaps(skinMaps(data,64),deflateSync)})
  }
  terminate(){}
 }
 globalThis.FileReader??=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 const {json}=readMotionGLB(await exportPortrait(model,samples))
 const expected=palette(bodyModel(previous))
 for(const name of names){
  const mat=json.materials.find(m=>m.name===name)
  assert.deepEqual(mat.pbrMetallicRoughness.baseColorFactor.slice(0,3),expected[name])
 }
})
