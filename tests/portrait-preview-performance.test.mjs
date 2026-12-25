import assert from 'node:assert/strict'
import test from 'node:test'
import {Color} from 'three'
import {deflateSync} from 'node:zlib'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {createBodyPreviewModel} from '../src/bodyPreview.js'
import {rigBody} from '../src/bodyRig.js'
import {capturePoses,captureTiles,sheetPoses} from '../src/expressionSheet.js'
import {prepareFace} from '../src/faceMotion.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {previewSkin} from '../src/portraitAtlas.js'
import {applyExpression,portraitWeights} from '../src/portraitExpressions.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'

const settings={...bodyDefaults,detail:'portrait',height:1.89,head:'round',hair:'bald'}
const material=(root,name)=>root.children.find(m=>m.material?.name===name).material
function shaderTint(material){
 const shader={uniforms:{},vertexShader:'#include <uv_vertex>',fragmentShader:'#include <color_fragment>'}
 material.onBeforeCompile(shader,{})
 return shader.uniforms.formaIrisTint.value
}

test('eye edits reuse the neutral body and posed rig and update compiled optics and GLB fallback colors',async t=>{
 const preview=createBodyPreviewModel()
 t.after(()=>preview.dispose())
 for(const detail of ['game','detailed']){
  const start={...bodyDefaults,detail},model=preview.update(start)
  const next={...start,eyes:'#81949b'}
  assert.ok(preview.update(next)===model)
  assert.equal(material(model,'Iris').color.getHex(),0x81949b)
  assert.throws(()=>preview.update({...start,eyes:'red'}),/six-digit/)
  assert.equal(material(model,'Iris').color.getHex(),0x81949b)
 }
 const model=preview.update(settings)
 const start={...settings,eyes:'#587356'}
 assert.ok(preview.update(start)===model)
 const rig=preview.update(start,'blink')
 const dark=material(model,'Pupil').color.clone()
 const tints=[model,rig].flatMap(root=>['Iris','Pupil'].map(name=>shaderTint(material(root,name))))
 for(const tint of tints)assert.equal(tint.getHex(),0x587356)
 const final={...start,eyes:'#5a809a',shirt:'#35496e'}
 assert.ok(preview.update(final,'blink')===rig)
 const expected=new Color(final.eyes)
 for(const tint of tints)assert.ok(tint.equals(expected))
 for(const root of [model,rig]){
  assert.deepEqual(material(root,'Pupil').userData.formaIrisTint,expected.toArray())
  assert.ok(material(root,'Pupil').color.equals(dark))
  assert.ok(material(root,'Iris').color.equals(expected))
  assert.equal(material(root,'Jersey').color.getHex(),0x35496e)
 }
 const {Worker,FileReader}=globalThis
 t.after(()=>{
  if(Worker)globalThis.Worker=Worker
  else delete globalThis.Worker
  if(!FileReader)delete globalThis.FileReader
 })
 globalThis.Worker=class{
  postMessage(data){this.onmessage({data:encodeSkinMaps(skinMaps(data,64),deflateSync)})}
  terminate(){}
 }
 globalThis.FileReader??=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 const {json}=readMotionGLB(await preview.exportModel(final))
 const glb=name=>json.materials.find(m=>m.name===name)
 assert.deepEqual(glb('Iris').pbrMetallicRoughness.baseColorFactor.slice(0,3),expected.toArray())
 assert.deepEqual(glb('Pupil').pbrMetallicRoughness.baseColorFactor.slice(0,3),dark.toArray())
 assert.deepEqual(glb('Pupil').extras.formaIrisTint,expected.toArray())
 assert.ok(!json.skins&&!json.meshes.some(m=>m.primitives.some(p=>p.targets)))
 assert.equal(json.images.length,3)
})

test('lazy preview switches preserve every active position, normal and oral control from the full rig',t=>{
 const preview=createBodyPreviewModel()
 t.after(()=>preview.dispose())
 const model=bodyModel(settings)
 previewSkin(model,settings.height)
 const {root}=rigBody(model,settings)
 const full=prepareFace(root,'local',settings)
 const parts=root.children.filter(m=>m.isSkinnedMesh)
 assert.ok(full.some(m=>m.morphTargetDictionary.tongueUp!=null))
 assert.ok(full.some(m=>m.morphTargetDictionary.jawLeft!=null))
 const neutral=preview.update(settings),rig=preview.update(settings,'blink')
 const partial=rig.children.filter(m=>m.isSkinnedMesh)
 assert.equal(partial.length,parts.length)
 const built=new Set()
 const seen=new Map()
 for(const [key,strength] of [['blink',1],['smile',.001],['smile',.5],['surprise',.8],
  ['concern',1],['puff',1],['focus',.5],['blink',.6],['smile',1]]){
  const weights=portraitWeights(key,strength)
  for(const name in weights)if(weights[name])built.add(name)
  applyExpression(full,key,strength)
  assert.ok(preview.update(settings,key,strength)===rig)
  for(const [i,source] of parts.entries()){
   const mesh=partial[i]
   assert.equal(mesh.material.name,source.material.name)
   const expected=source.morphTargetDictionary??{},actual=mesh.morphTargetDictionary??{}
   assert.deepEqual(Object.keys(actual).sort(),Object.keys(expected).filter(name=>built.has(name)).sort())
   for(const [name,index] of Object.entries(actual)){
    assert.equal(mesh.morphTargetInfluences[index],source.morphTargetInfluences[expected[name]])
    for(const channel of ['position','normal']){
     const target=mesh.geometry.morphAttributes[channel]?.[index]
     const reference=source.geometry.morphAttributes[channel]?.[expected[name]]
     assert.deepEqual(target?.array,reference?.array)
     const id=[i,name,channel].join('/')
     if(seen.has(id))assert.ok(seen.get(id)===target)
     seen.set(id,target)
    }
   }
  }
 }
 assert.ok(preview.update(settings,'smile',0)===neutral)
 assert.ok(preview.update(settings,'smile',.4)===rig)
 const replacement=preview.update({...settings,head:'square'},'blink')
 assert.ok(replacement!==rig)
 assert.ok(replacement.children.every(m=>Object.keys(m.morphTargetDictionary??{}).every(name=>name.startsWith('eyeBlink'))))
})

test('comparison captures seven unique tiles, reuses neutral across intensity and retries failed captures',()=>{
 const cache=new Map(),frames={},settings={}
 const selected=['smile','blink'],rendered=[]
 let angle=0,restores=0
 function canvas(){
  return {getContext(){return {drawImage:source=>{this.image=source.image}}}}
 }
 function compare(intensity=100,body=settings,fail=false){
  const poses=sheetPoses(selected,intensity)
  for(const {key} of poses)frames[key]??=canvas()
  captureTiles(cache,poses,frames,body,angle,pending=>capturePoses(pending,
   key=>rendered.push(key),key=>{
    if(fail)throw Error('readback')
    frames[key].image=[angle,intensity,key]
   },()=>restores++))
 }
 compare()
 for(const key of ['focus','concern','puff','surprise']){selected.push(key);compare()}
 assert.equal(rendered.length,7)
 assert.equal(cache.size,7)
 assert.equal(restores,5)
 selected.pop()
 delete frames.surprise
 compare()
 selected.push('surprise')
 compare()
 assert.equal(rendered.length,7)
 assert.equal(restores,5)
 assert.deepEqual(frames.surprise.image,[0,100,'surprise'])
 compare(35)
 assert.equal(rendered.length,13)
 assert.equal(rendered.filter(k=>k==='neutral').length,1)
 angle=.2
 compare(35)
 assert.equal(rendered.length,20)
 const changed={eyes:'#81949b'}
 assert.throws(()=>compare(35,changed,true),/readback/)
 assert.equal(restores,8)
 compare(35,changed)
 assert.equal(rendered.length,28)
 assert.equal(restores,9)
 compare(35,changed)
 assert.equal(rendered.length,28)
})
