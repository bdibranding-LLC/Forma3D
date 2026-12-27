import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {lightUniforms,prepareLighting} from '../src/studioLighting.js'
import {applyIrisColor} from '../src/irisColor.js'

const eyes=()=>{
 const group=new THREE.Group()
 for(const name of ['Eye_L','Eye_R']){
  const mesh=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),new THREE.MeshStandardMaterial({name,map:new THREE.Texture(),roughness:.5,color:'#fdfdfd'}))
  mesh.name=name;group.add(mesh)
 }
 const skin=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),new THREE.MeshStandardMaterial({name:'Head'}));skin.name='Head';group.add(skin)
 return group
}

test('under WebGPU the studio eyes become node materials that keep their maps and take the iris colour',async()=>{
 const nodes=await import('../src/eyeNodes.js')
 const group=eyes(),uniforms=lightUniforms(),before=group.getObjectByName('Eye_L').material
 prepareLighting(group,true,uniforms,null,nodes)
 const eye=group.getObjectByName('Eye_L').material
 assert.equal(eye.isMeshStandardNodeMaterial,true)
 assert.equal(eye.name,'Eye_L')
 assert.equal(eye.map,before.map)
 assert.equal(eye.roughness,.31)
 assert.ok(eye.colorNode&&eye.emissiveNode)
 assert.equal(group.getObjectByName('Head').material.isNodeMaterial,undefined,'other materials are left alone')
 assert.deepEqual(eye.formaIrisTint.value.toArray(),[0,0,0,0])
 applyIrisColor(group,'#204060')
 const {r,g,b}=new THREE.Color('#204060')
 for(const name of ['Eye_L','Eye_R'])assert.deepEqual(group.getObjectByName(name).material.formaIrisTint.value.toArray(),[r,g,b,1])
 applyIrisColor(group,null)
 assert.equal(eye.formaIrisTint.value.w,0)
 assert.equal(eye.onBeforeCompile,THREE.Material.prototype.onBeforeCompile,'no WebGL shader edit is attached')
})

test('without WebGPU the eyes keep the WebGL shader edits',()=>{
 const group=eyes()
 prepareLighting(group,true,lightUniforms())
 const eye=group.getObjectByName('Eye_L').material
 assert.equal(eye.isMeshStandardMaterial,true)
 assert.notEqual(eye.onBeforeCompile,THREE.Material.prototype.onBeforeCompile)
 applyIrisColor(group,'#204060')
 assert.equal(eye.formaIrisTint,undefined)
 assert.ok(eye.customProgramCacheKey().includes('forma-iris'))
})
