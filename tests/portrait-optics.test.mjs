import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyModel} from '../src/bodyModel.js'
import {previewOptics,corneaHLSL,moistureHLSL} from '../src/portraitOptics.js'
import {irisCenter,eyeHeight,limbus} from '../src/eyeMotion.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'

const settings={detail:'portrait',height:1.78,hair:'bald'}
test('iris and pupil share the same millimetre aperture and material tint on both sides',()=>{
 const root=bodyModel(settings)
 unwrapHead(root.getObjectByName('Head sculpt'),settings.height)
 for(const side of [-1,1]){
  const get=label=>root.getObjectByName((side<0?'Right ':'Left ')+label)
  const tint=get('iris').material.color.toArray()
  assert.deepEqual(get('pupil').material.userData.formaIrisTint,tint)
  for(const part of ['iris','pupil']){
   const {position,uv}=get(part).geometry.attributes
   for(let i=0;i<position.count;i++){
    const x=irisCenter*side+(uv.getX(i)-.5)*2*limbus
    const y=eyeHeight(side)+(.5-uv.getY(i))*2*limbus
    assert.ok(Math.abs(1000*position.getX(i)-x)<.001)
    assert.ok(Math.abs(1000*position.getY(i)-y)<.001)
   }
  }
  const uv=get('eye').geometry.attributes.uv
  assert.equal(uv.getY(36),0)
  assert.equal(uv.getY(uv.count-37),1)
 }
 const rig=rigBody(root,settings).root
 prepareFace(rig,'local',settings)
 previewOptics(rig)
 previewOptics(rig)
 const found=new Set()
 rig.traverse(o=>{
  if(!o.isMesh||!o.material.userData?.formaOptics)return
  const m=o.material
  found.add(m.name)
  const uv=o.geometry.attributes.uv
  assert.ok(uv&&uv.count===o.geometry.attributes.position.count)
  const shader={uniforms:{},vertexShader:'#include <uv_vertex>',fragmentShader:'#include <roughnessmap_fragment>\n#include <color_fragment>'}
  m.onBeforeCompile(shader,{})
  assert.equal(shader.vertexShader.match(/varying vec2 vOpticalUV/g).length,1)
  if(m.name==='Sclera')assert.match(shader.fragmentShader,/roughnessFactor=tearFilm/)
  else{
   assert.equal(shader.fragmentShader.match(/refract\(/g).length,2)
   assert.deepEqual(shader.uniforms.formaIrisTint.value.toArray(),root.getObjectByName('Left iris').material.color.toArray())
  }
 })
 assert.deepEqual(found,new Set(['Iris','Pupil','Sclera']))
})

test('only optical Portraits use the new shader and the Unreal version traces both interfaces',()=>{
 const base=bodyModel({detail:'game'})
 const eye=base.getObjectByName('Left eye')
 const old=eye.material.onBeforeCompile
 previewOptics(base)
 assert.equal(eye.material.onBeforeCompile,old)
 assert.doesNotMatch(corneaHLSL+moistureHLSL,/\b(vec[234]|dFdx|dFdy|atan|mix)\b/)
 assert.doesNotMatch(corneaHLSL,/float3\([0-9.]+\)/)
 assert.match(corneaHLSL,/refract\(-viewRay,outerN,1\.0\/1\.376\)/)
 assert.match(corneaHLSL,/refract\(cornealRay,normalize\(back\),1\.376\/1\.336\)/)
 assert.match(moistureHLSL,/lerp\(DryRoughness/)
})
