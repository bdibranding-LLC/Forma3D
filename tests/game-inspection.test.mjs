import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationClip,BoxGeometry,Group,Mesh,MeshStandardMaterial,DataTexture,VectorKeyframeTrack} from 'three'
import {inspectionClips} from '../src/inspectionClips.js'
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

test('secondary LODs each report texture and normal faults regardless of the selected view',()=>{
 function level(segments,bad=false){
  const mesh=new Mesh(new BoxGeometry(1,1,1,segments,segments,segments),new MeshStandardMaterial({
   map:new DataTexture(null,bad?2048:1024,512)
  }))
  if(bad)mesh.geometry.deleteAttribute('normal')
  return measureAsset(mesh)
 }
 const stats={main:level(3),lod1:level(2,true),lod2:level(1)}
 const check=()=>inspectLevels(stats,'prop',{lods:true,texture:1024})
 assert.deepEqual(Object.values(stats).map(m=>m.triangles),[108,48,12])
 assert.deepEqual(check(),['lod1.texture','lod1.normals'])
 stats.lod1=level(2)
 assert.deepEqual(check(),[])
 stats.lod2=level(1,true)
 assert.deepEqual(check(),['lod2.texture','lod2.normals'])
})

test('inspector loops, selects, scrubs exact endpoints and restores poses without playing static assets',()=>{
 const root=model(),mesh=root.children[0]
 assert.equal(inspectionClips(root),null)
 mesh.name='Block'
 const clip=(name,path,end)=>new AnimationClip(name,1,[new VectorKeyframeTrack('Block.'+path,[0,1],[1,1,1,...end])])
 root.animations=[clip('Slide','position',[3,1,1]),clip('Jump','scale',[1,2,1])]
 let frames=0
 const player=inspectionClips(root,()=>frames++)
 assert.deepEqual(player.clips.map(c=>c.name),['Slide','Jump'])
 player.select(0)
 assert.equal(player.seek(1),1)
 assert.equal(mesh.position.x,3)
 assert.equal(player.seek(.5),.5)
 assert.equal(mesh.position.x,2)
 assert.equal(player.advance(.75),.25)
 assert.equal(mesh.position.x,1.5)
 player.select(1)
 assert.equal(mesh.position.x,0)
 player.seek(.5)
 assert.equal(mesh.scale.y,1.5)
 assert.equal(frames,6)
 player.dispose()
 assert.equal(mesh.scale.y,1)
})
