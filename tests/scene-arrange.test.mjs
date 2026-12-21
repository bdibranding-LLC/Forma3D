import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,BufferGeometry,Float32BufferAttribute,Group,InstancedMesh,Matrix4,Mesh,MeshBasicMaterial,Raycaster,Vector3} from 'three'
import {addInstance,duplicatePattern,originDistance,sceneLimit,sceneProject,snapValue} from '../src/sceneModel.js'
import {objectProject} from '../src/objectModel.js'
import {activeProject,editProject,travel} from '../src/versions.js'
import {alignedPosition,dropPosition,geometryBounds,groundHeight,surfacePoint,surfacePosition,visibleBounds} from '../src/scenePlacement.js'

function fixture(){
 const scene=sceneProject('Stage'),prop=objectProject('Chair')
 prop.files=[{key:'example.glb',type:'glb',kind:'Prop',enabled:true,name:'Chair',stage:4}]
 Object.assign(scene,addInstance(scene,prop,[1,2,3]))
 return scene
}

test('one undo removes the entire row, with distinct names and independent snapshots',()=>{
 const scene=fixture(),[item]=scene.instances
 item.rotation=[0,30,90]
 item.scale=2
 const patch=duplicatePattern(scene,item.id,{kind:'row',axis:'z',count:3,spacing:-1.5})
 assert.deepEqual(patch.instances.map(i=>i.position),[[1,2,3],[1,2,1.5],[1,2,0],[1,2,-1.5]])
 assert.equal(patch.active,patch.instances.at(-1).id)
 for(const field of ['id','name'])assert.equal(new Set(patch.instances.map(i=>i[field])).size,4)
 for(const copy of patch.instances.slice(1)){
  assert.deepEqual(copy.rotation,item.rotation)
  assert.equal(copy.scale,2)
  assert.notEqual(copy.project.files,item.project.files)
  assert.equal(copy.project.files[0].key,item.project.files[0].key)
 }
 const db=editProject({current:scene.id,projects:[scene]},scene.id,patch,123)
 assert.equal(activeProject(db).instances.length,4)
 assert.equal(activeProject(travel(db)),scene)
})

test('circle places additional copies around the original pivot on XZ at constant height',()=>{
 const scene=fixture()
 const {instances}=duplicatePattern(scene,scene.active,{kind:'circle',count:4,spacing:2})
 assert.deepEqual(instances.map(i=>i.position),[[1,2,3],[3,2,3],[1,2,5],[-1,2,3],[1,2,1]])
 for(const copy of instances.slice(1))assert.equal(originDistance(instances[0],copy),2)
 assert.equal(originDistance({position:[-3,0,0]},{position:[0,4,12]}),13)
})

test('invalid and oversized patterns leave the original scene untouched',()=>{
 const scene=fixture(),settings={kind:'row',count:2,spacing:1}
 for(const options of [{kind:'other'},{axis:'xy'},{count:1.5},{count:0},{count:sceneLimit},
  {spacing:0},{spacing:NaN},{spacing:5000},{kind:'circle',spacing:-1}]){
  assert.throws(()=>duplicatePattern(scene,scene.active,{...settings,...options}))
  assert.equal(scene.instances.length,1)
 }
 assert.equal(duplicatePattern(scene,scene.active,{...settings,count:sceneLimit-1}).instances.length,sceneLimit)
})

const box=(...args)=>new Mesh(new BoxGeometry(...args),new MeshBasicMaterial())
const entry=(root,mode='object')=>({root,item:{project:{mode},enabled:true}})
const down=(x,z)=>new Raycaster(new Vector3(x,10,z),new Vector3(0,-1,0))

test('grid and rotation increments stay in range and drops re-sample sloped terrain after snapping',()=>{
 assert.equal(snapValue(.29,0),.29)
 assert.equal(snapValue(.29,.1),.3)
 assert.equal(snapValue(.15,.1),.2)
 assert.equal(snapValue(-.4,.25),-.5)
 assert.equal(snapValue(116,15),120)
 assert.equal(snapValue(-10000,90),-9990)
 const terrain=box(5,.2,5)
 terrain.userData.ground=true
 terrain.rotation.z=Math.atan(.5)
 const entries=new Map([['ground',entry(terrain,'environment')]])
 const ray=down(.78,-.23),raw=dropPosition(ray,entries,false,0)
 const snapped=dropPosition(ray,entries,false,.5)
 assert.deepEqual(snapped,[1,groundHeight([1,0,0],entries),0])
 assert.ok(snapped[1]>raw[1]+.1)
 assert.deepEqual(dropPosition(ray,entries,true,.5),[1,0,0])
})

test('surface preview skips self, hidden items and actors, placing a scaled offset base exactly on top',()=>{
 const selected=new Group(),child=box(2,1,1),support=box(4,2,4),actor=box(),hidden=box()
 selected.add(child)
 selected.scale.setScalar(2)
 child.position.set(1,2,0)
 selected.position.set(-2,0,0)
 actor.position.y=7
 hidden.position.y=8
 hidden.visible=false
 const entries=new Map([['self',entry(selected)],['prop',entry(support)],['hidden',entry(hidden)],['actor',entry(actor,'character')]])
 const hit=surfacePoint(down(.25,.25),entries,'self'),bounds=geometryBounds(selected)
 assert.deepEqual(hit.toArray(),[.25,1,.25])
 assert.deepEqual(surfacePosition(selected,bounds,hit),[-1.75,-2,.25])
 assert.deepEqual(selected.position.toArray(),[-2,0,0])
 assert.equal(surfacePoint(new Raycaster(new Vector3(8,0,0),new Vector3(-1,0,0)),entries,'self'),null)
 support.material.visible=false
 assert.equal(surfacePoint(down(0,0),entries,'self'),null)
 assert.equal(surfacePosition(selected,bounds,null),null)
 assert.equal(surfacePosition(selected,bounds,new Vector3(0,0,10001)),null)
})

test('surface picking evaluates rotated instance normals in world space',()=>{
 const prop=new InstancedMesh(new BoxGeometry(4,2,2),new MeshBasicMaterial(),1)
 prop.setMatrixAt(0,new Matrix4().makeRotationZ(Math.PI/2))
 const hit=surfacePoint(down(0,0),new Map([['prop',entry(prop)]]),'other')
 assert.equal(hit.y,2)
})

test('alignment uses the visible vertex extrema of a rotated mesh and leaves other axes unchanged',()=>{
 const geometry=new BufferGeometry()
 geometry.setAttribute('position',new Float32BufferAttribute([0,0,0,2,0,0,0,1,0],3))
 const mesh=new Mesh(geometry,new MeshBasicMaterial()),ref=box(2,2,2)
 mesh.position.set(3,0,-1)
 mesh.rotation.z=Math.PI/4
 ref.position.y=4
 assert.ok(visibleBounds(mesh).max.y>geometryBounds(mesh).max.y+.5)
 assert.deepEqual(alignedPosition(mesh,ref,'y','min'),[3,3,-1])
 assert.deepEqual(alignedPosition(mesh,ref,'y','center'),[3,3.2928932,-1])
 assert.deepEqual(alignedPosition(mesh,ref,'y','max'),[3,3.5857864,-1])
 assert.equal(alignedPosition(mesh,new Group(),'x','min'),null)
 assert.deepEqual(mesh.position.toArray(),[3,0,-1])
})
