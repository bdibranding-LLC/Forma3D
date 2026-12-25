import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {walkPlayback} from '../src/walkPlayback.js'
import {character} from '../src/model.js'
import {walkingProject} from '../src/generatedModel.js'

test('walkable bodies retain the generated geometry and every vertex has a normalized skin',()=>{
 assert.throws(()=>rigBody(new Group()),/geometry/)
 for(const settings of [{height:1.5,build:.8,shoulders:1.2},{height:2.1,build:1.2,shoulders:.8}]){
  const body=bodyModel(settings)
  const {root,bones}=rigBody(body,settings)
  const mesh=root.getObjectByName('Body')
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes
  assert.equal(mesh.skeleton.bones.length,52)
  assert.equal(bones.LeftFoot.parent,bones.LeftLowerLeg)
  assert.equal(position.count,body.children.reduce((count,o)=>count+o.geometry.attributes.position.count,0))
  assert.ok(skinIndex.array.every(i=>i<52))
  for(let i=0;i<skinWeight.count;i++){
   const sum=skinWeight.getX(i)+skinWeight.getY(i)+skinWeight.getZ(i)+skinWeight.getW(i)
   assert.ok(Math.abs(sum-1)<1e-5)
  }
 }
})

test('reloaded GLB animates the actual skinned feet with opposite strides and a closed loop',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {
   async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings={height:1.82,build:1,shoulders:1.06}
 const source=await new GLTFExporter().parseAsync(bodyModel(settings),{binary:true})
 const bytes=await walkingBody(source,settings)
 const {scene,animations}=await new GLTFLoader().parseAsync(bytes,'')
 scene.animations=animations
 const player=walkPlayback(scene)
 const point=new Vector3()
 const sole=scene.getObjectByProperty('isSkinnedMesh',true).parent.children.find(o=>o.material?.name==='Seams')
 function pose(t){
  player.seek(t)
  scene.updateMatrixWorld(true)
  const floor=[Infinity,Infinity]
  for(let i=0;i<sole.geometry.attributes.position.count;i++){
   sole.getVertexPosition(i,point)
   const side=point.x>0?0:1
   floor[side]=Math.min(floor[side],point.y)
  }
  const z=name=>scene.getObjectByName(name).getWorldPosition(point).z
  return {floor,step:z('LeftFoot')-z('RightFoot'),swing:z('RightHand')-z('LeftHand')}
 }
 const start=pose(0),other=pose(player.duration/2)
 assert.ok(start.step>.4&&other.step<-.4&&start.swing>.3&&other.swing<-.3)
 for(let i=0;i<33;i++)assert.ok(Math.abs(Math.min(...pose(i*player.duration/33).floor))<.003)
 assert.deepEqual(pose(player.duration),start)
 player.dispose()
})

test('the generated walk is a separate project and the native rig metadata survives saving',()=>{
 const original=character('Forma body')
 const file={bodySettings:{height:1.82},key:crypto.randomUUID()+'.glb'}
 original.files.push(file)
 const before=structuredClone(original)
 const walk=walkingProject([original],original,file,{key:crypto.randomUUID()+'.glb',size:42,rigSource:'brandon',rigFile:'Demo.blend'})
 assert.deepEqual(original,before)
 assert.equal(walk.stage,5)
 assert.notEqual(walk.id,original.id)
 assert.equal(walk.files[0].rigFile,'Demo.blend')
 assert.equal(walk.files[0].rigSource,'brandon')
 assert.equal(walk.active,walk.files[0].key)
})
