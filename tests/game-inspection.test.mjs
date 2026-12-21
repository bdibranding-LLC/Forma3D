import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,Mesh,MeshStandardMaterial,DataTexture} from 'three'
import {measureAsset,inspectLevels} from '../src/gameInspection.js'

function model(){
 const root=new Group()
 const material=new MeshStandardMaterial({map:new DataTexture(null,1024,512)})
 const mesh=new Mesh(new BoxGeometry(1,2,1),material)
 mesh.position.y=1
 root.add(mesh)
 return root
}
test('game inspection measures placed geometry, shared materials and texture dimensions',()=>{
 const root=model()
 const second=root.children[0].clone()
 second.position.x=3
 root.add(second)
 const stats=measureAsset(root)
 assert.equal(stats.triangles,24)
 assert.equal(stats.materials,1)
 assert.equal(stats.meshes,2)
 assert.equal(stats.textures,1)
 assert.deepEqual(stats.textureSize,[1024,512])
 assert.deepEqual(stats.size.toArray(),[4,2,1])
 assert.equal(stats.bounds.min.y,0)
 assert.deepEqual(inspectLevels({main:stats},'prop',{prop:{height:1,ground:true}},2),[])
 assert.throws(()=>measureAsset(new Group()),/triangles/)
})
test('game checks catch raised LODs even at identical height, wrong box, missing levels and profile budgets',()=>{
 const main=measureAsset(model()),copy=model()
 copy.position.y=.02
 const raised=measureAsset(copy)
 assert.deepEqual(inspectLevels({main,lod1:raised,lod2:main,collision:raised},'prop'),['alignment','reduction','box'])
 assert.deepEqual(inspectLevels({main:raised},'prop',{prop:{triangles:4,height:1,ground:true},texture:512,collision:true,lods:true}),
  ['triangles','height','floor','texture','collision','lods'])
 assert.deepEqual(inspectLevels({main},'walk'),['rig'])
 assert.deepEqual(inspectLevels({main,lod1:{...main,triangles:9},lod2:{...main,triangles:6},collision:main},'prop'),[])
})
