import assert from 'node:assert/strict'
import test from 'node:test'
import {readFile,stat} from 'node:fs/promises'
import {Raycaster,Vector3} from 'three'
import {groundHeight,groundHit} from '../src/scenePlacement.js'
import {createEnvironment} from '../src/environmentGeometry.js'
import {character,initialView} from '../src/model.js'
import {environmentProject,environmentPresets,validEnvironment,environmentPreview} from '../src/environmentModel.js'
import {sceneProject,libraryProjects,addInstance,refreshInstance} from '../src/sceneModel.js'
import {buildScene,buildSceneInput} from '../src/sceneBuild.js'
import {editProject,travel,activeProject,separateEdit} from '../src/versions.js'
import {buildSceneJob,checkAsset} from '../server/app.mjs'
import {withEnvironmentFiles} from '../server/environment-files.mjs'
import {queueBuild} from '../server/mcp-build.mjs'
import {listLibrary,describeScene} from '../server/mcp-projects.mjs'

test('rooms and terrain are reusable without uploading meshes, with independent scene snapshots',()=>{
 const room=environmentProject('Lobby'),hill=environmentProject('Park','terrain')
 assert.equal(initialView(room),'3D model')
 for(const preset of environmentPresets)assert(validEnvironment(preset.settings))
 assert.equal(hill.environment.kind,'terrain')
 const scene=sceneProject('Exterior')
 const actor=character('Studio','brandon')
 assert.deepEqual(libraryProjects([room,scene,hill]),[room,hill])
 Object.assign(scene,addInstance(scene,room))
 const id=scene.active
 Object.assign(scene,addInstance(scene,actor))
 assert.deepEqual(scene.instances[1].position,[0,0,0])
 assert.equal(scene.instances[0].project.environment.kind,'room')
 const copy=scene.instances[0].project.environment.width
 room.environment.width=copy+1
 assert.equal(scene.instances[0].project.environment.width,copy)
 Object.assign(scene,refreshInstance(scene,id,room))
 assert.deepEqual(scene.instances[0].project.environment,room.environment)
 const db={projects:[room,hill,scene],current:scene.id}
 const listing=listLibrary(db,{offset:0,limit:30},{})
 assert.equal(listing.assets[0].mode,'environment')
 assert.equal(describeScene(db,scene).instances[0].mode,'environment')
 const neighbor=addInstance(scene,hill).instances.at(-1)
 assert.equal(neighbor.position[0],(room.environment.width+hill.environment.width)/2)
 assert.throws(()=>addInstance(scene,room,undefined,'part.glb'))
})

test('environment slider drags coalesce into one undo without folding distinct adjustments',()=>{
 const p=environmentProject('Studio')
 let db={projects:[p],current:p.id}
 for(const [i,patch] of [{width:8},{width:9},{height:5}].entries())
  db=editProject(db,p.id,{environment:{...activeProject(db).environment,...patch}},i*100)
 assert.equal(activeProject(travel(db)).environment.width,9)
 assert.deepEqual(activeProject(travel(travel(db))).environment,p.environment)
 assert.equal(environmentPreview(p).instances[0].project,p)
})

test('a preset or reset between slider gestures gets its own undo even when only width differs',()=>{
 for(const {name,settings} of environmentPresets){
  const p=environmentProject(name,settings.kind)
  p.environment={...settings}
  let db={projects:[p],current:p.id}
  const before={...settings,width:settings.width+1}
  db=editProject(db,p.id,{environment:before},100)
  db=editProject(db,p.id,{environment:{...settings},[separateEdit]:true},200)
  assert.deepEqual(activeProject(db),p)
  db=editProject(db,p.id,{environment:{...settings,width:settings.width+2}},300)
  db=travel(db)
  assert.deepEqual(activeProject(db).environment,settings)
  db=travel(db)
  assert.deepEqual(activeProject(db).environment,before)
  assert.deepEqual(activeProject(travel(db,true)).environment,settings)
  assert.deepEqual(activeProject(travel(db)).environment,settings)
 }
})

test('pre-door rooms work in scenes and new hinges round-trip with strict settings',()=>{
 const old=environmentProject('Existing room')
 delete old.environment.doorLeaf
 delete old.environment.doorAngle
 assert(validEnvironment(old.environment))
 assert(!createEnvironment(old.environment).getObjectByName('Door'))
 const scene=sceneProject('Rooms')
 Object.assign(scene,addInstance(scene,old))
 const next=environmentProject('Hinged door')
 Object.assign(next.environment,{doorLeaf:true,doorAngle:35})
 Object.assign(scene,addInstance(scene,next))
 const built=buildSceneJob(buildSceneInput(scene),'unused',{})
 assert.deepEqual(built.instances.map(i=>i.project.environment),[old.environment,next.environment])
 for(const patch of [{doorLeaf:true},{doorAngle:45},{doorLeaf:true,doorAngle:-1},
  {doorLeaf:true,doorAngle:91},{doorLeaf:true,doorAngle:22.5},{doorLeaf:1,doorAngle:10},{other:1}]){
  assert.equal(validEnvironment({...old.environment,...patch}),false)
 }
})

test('standalone and mixed exports only accept bounded recipes and check server capabilities',async()=>{
 const p=environmentProject('Grove','terrain')
 const input=buildSceneInput(p)
 const job=buildSceneJob(input,'unused',{})
 assert.deepEqual(job.instances[0].project.environment,p.environment)
 const scene=sceneProject('View')
 Object.assign(scene,addInstance(scene,p,[2,0,-4]))
 assert.deepEqual(buildSceneInput(scene).instances[0].position,[2,0,-4])
 await assert.rejects(buildScene(scene,null,async()=>({sceneMode:true})),/Restart Forma/)
 const project=input.instances[0].project
 for(const patch of [{kind:'other'},{trees:1e7},{depth:null},{groundColor:'green'},{seed:2.6},{file:'arbitrary'}]){
  const bad={...p.environment,...patch}
  assert(!validEnvironment(bad))
  project.environment=bad
  assert.throws(()=>buildSceneJob(input,'unused',{}),{status:400})
 }
})

test('snap and drag hit the transformed floor or hillside even with geometry overhead',()=>{
 const project=environmentProject('Room')
 const root=createEnvironment(project.environment)
 root.position.set(10,3,-4)
 root.rotation.y=Math.PI/3
 root.scale.setScalar(1.5)
 const entries=new Map([['floor',{item:{project},root}]])
 assert.equal(groundHeight([10,-5,-4],entries),3)
 assert.equal(groundHeight([-10,10,0],entries),0)
 const terrain=environmentProject('Forest','terrain')
 const hill=createEnvironment(terrain.environment)
 const outdoor=new Map([['hill',{item:{project:terrain},root:hill}]])
 const ray=new Raycaster(new Vector3(4,30,-9),new Vector3(0,-1,0))
 const hit=groundHit(ray,outdoor)
 assert(hit.y>0)
 assert(Math.abs(hit.y-groundHeight([4,10,-9],outdoor))<1e-7)
 assert.equal(groundHeight([0,10,0],outdoor),0)
})

test('Blender jobs reuse identical local geometry, then clean up on success or failure',async()=>{
 const scene=sceneProject('Grounds'),p=environmentProject('Lobby')
 for(const env of [p,p,environmentProject('Forest','terrain')])Object.assign(scene,addInstance(scene,env))
 const job=buildSceneJob(buildSceneInput(scene),'unused',{})
 let paths
 await withEnvironmentFiles(job,async built=>{
  paths=built.instances.map(i=>i.project.parts[0].file)
  assert.equal(paths[0],paths[1])
  assert.notEqual(paths[1],paths[2])
  for(const path of new Set(paths))assert(checkAsset('glb',await readFile(path)).meshes.length>0)
 })
 for(const path of paths)await assert.rejects(stat(path),{code:'ENOENT'})
 let failedPath
 await assert.rejects(withEnvironmentFiles(job,async built=>{
  failedPath=built.instances[0].project.parts[0].file
  throw Error('Cannot write output')
 }),/Cannot write output/)
 await assert.rejects(stat(failedPath),{code:'ENOENT'})
})

test('connected apps export the same layout and can request automatic framing',async()=>{
 const p=environmentProject('Landscape','terrain')
 const api=async(path,method,value)=>value
 const health={assets:{},blender:true,sceneMode:true}
 await assert.rejects(queueBuild(api,p,[],'preview',health),/Restart Forma/)
 const job=await queueBuild(api,p,[],'preview',{...health,environmentMode:true})
 assert.equal(job.render.fitObject,true)
 assert.deepEqual(job.instances[0].project.environment,p.environment)
})
