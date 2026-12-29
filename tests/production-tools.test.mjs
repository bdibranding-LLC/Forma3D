import test from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Group,PerspectiveCamera,Scene,DirectionalLight} from 'three'
import {pilot,gameInput} from '../src/playerControl.js'
import {applyDrive,driveSample} from '../src/drive.js'
import {driveRecord} from '../src/driveSettings.js'
import {environmentDefaults,elevation,normalizeEnvironment} from '../src/environmentSettings.js'
import {createEnvironment} from '../src/environmentGeometry.js'
import {environmentProject,validEnvironment} from '../src/environmentModel.js'
import {environmentAssembly} from '../src/environmentPreview.js'
import {groundHeight} from '../src/scenePlacement.js'
import {validChoreography,choreographyDuration} from '../src/choreography.js'
import {cylindrical,paintRecord,layer} from '../src/surfacePaint.js'
import {atmosphereAt,atmosphereRecord,outdoorDefaults,pointLight} from '../src/atmosphereSettings.js'
import {atmosphere} from '../src/atmosphere.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {portableContent} from '../src/portableProject.js'

test('Playable movement combines sticks, keyboard, collision, jump, landing, crouch and replay',()=>{
 const gamepad={axes:[.09,-1,0],buttons:[{pressed:true}]}
 const direction=gameInput(new Set(['ShiftLeft']),gamepad)
 assert.equal(direction.x,0)
 assert.equal(direction.z,1)
 assert.equal(direction.run,true)
 const pilot1=pilot([1,0,0])
 const frames=[]
 for(let i=0;i<110;i++){
  const input=i<15?direction:gameInput(new Set(i<80?['KeyW']:['KeyC']))
  frames.push(pilot1.tick(1/60,input,()=>0,(_x,_y,_z,_a,b)=>b>1.4))
 }
 assert.ok(frames.some(f=>f.air>.6&&f.pace>1))
 assert.ok(frames.every(f=>f.position[2]<=1.4))
 const last=frames.at(-1)
 assert.equal(last.crouch,1)
 assert.equal(last.air,0)
 assert.equal(last.position[1],0)
 const midpoint=driveSample(frames,(frames[1].time+frames[2].time)/2)
 assert.ok(midpoint.position[2]>frames[1].position[2]&&midpoint.position[2]<frames[2].position[2])
 assert.equal(driveRecord(frames).length,110)
 assert.equal(choreographyDuration([{performance:{drive:frames}}]),last.time)
 assert.ok(!validChoreography({performance:{drive:frames.slice().reverse()}}))
 const item={position:[1,0,0],rotation:[0,0,0],project:{}},root=new Group()
 applyDrive({root,item},{find:()=>undefined},frames,99,()=>{})
 assert.equal(root.position.x,1)
 assert.equal(root.position.z,last.position[2])
})
test('Custom plans rebuild with openings, all door leaves track edits, reset restores the preset',()=>{
 const project=environmentProject('Plan'),p={...project.environment,doorLeaf:true,walls:[[0,0,12,0,1],[0,0,0,12,2],[12,0,12,12,1]]}
 assert.ok(validEnvironment(p))
 assert.ok(!validEnvironment({...p,walls:[[1,2,3,13,1]]}))
 assert.ok(!validEnvironment({...p,walls:[[0,0,0,0,2]]}))
 const view=environmentAssembly({invalidate(){}},()=>{})
 const set=environment=>view.update({project:{...project,environment},wire:false})
 set(p)
 assert.equal(view.models.getObjectsByProperty('name','Door').length,2)
 set({...p,doorAngle:75})
 assert.ok(view.models.getObjectsByProperty('name','Door').every(door=>door.userData.openingDegrees===75))
 set(project.environment)
 assert.equal(view.models.getObjectsByProperty('name','Door').length,0)
 view.dispose()
})
test('Terrain strokes change the walking surface and painted trees persist in portable scenes',()=>{
 const project=environmentProject('Mountain','terrain'),heights=Array(1089).fill(0)
 heights[16*33+16]=170
 const env={...environmentDefaults.terrain,relief:0,trees:0,heights,grove:[[520,450]]}
 assert.ok(validEnvironment(env))
 assert.equal(elevation(heights,.5,.5),1.7)
 assert.ok(!validEnvironment({...env,heights:[1]}))
 assert.ok(!validEnvironment({...env,grove:[[200,4000]]}))
 const root=createEnvironment(env)
 assert.ok(root.getObjectByName('Firs'))
 const entries=new Map([['terrain',{root,item:{project}}]])
 assert.ok(Math.abs(groundHeight([0,0,0],entries)-1.7)<.00001)
 const scene=sceneProject('Terrain')
 project.environment=normalizeEnvironment(env)
 Object.assign(scene,addInstance(scene,project))
 scene.atmosphere={...outdoorDefaults,enabled:true,lights:[pointLight()]}
 const copy=portableContent(scene).project
 assert.deepEqual(copy.atmosphere,scene.atmosphere)
 assert.deepEqual(copy.instances[0].project.environment,env)
})
test('Sky animation wraps midnight and cleanly restores lights, fog and background',()=>{
 const settings={...outdoorDefaults,enabled:true,animate:true,hour:20,endHour:4,seconds:8,
  lights:[{...pointLight(),moving:true}],weather:'snow'}
 const half=atmosphereAt(settings,4)
 assert.equal(half.hour,0)
 assert.equal(half.lights[0].position[0],0)
 assert.equal(half.lights[0].power,9)
 assert.throws(()=>atmosphereRecord({...settings,fog:Infinity}),/lighting/)
 const scene=new Scene(),camera=new PerspectiveCamera(),key=new DirectionalLight()
 key.intensity=3;scene.add(key)
 const system=atmosphere(scene,()=>{})
 system.sample(settings,4,camera)
 assert.ok(scene.fog&&key.intensity<1)
 system.sample(undefined,5,camera)
 assert.equal(scene.fog,null)
 assert.equal(key.intensity,3)
 system.dispose()
 assert.equal(scene.children.length,1)
})
test('Paint metadata preserves layer opacity and brush inputs, rejects unsafe counts and projects missing UVs',()=>{
 const one=layer(1)
 one.opacity=.38
 one.strokes.push({color:'#fe8866',radius:15,tool:'erase',text:'',points:[[0,.3],[1,.4]]})
 assert.deepEqual(paintRecord([one]),[one])
 assert.throws(()=>paintRecord(Array(9).fill(one)))
 one.strokes[0].points.push([1.1,0])
 assert.throws(()=>paintRecord([one]))
 const position=new BoxGeometry().attributes.position
 const coords=cylindrical(position)
 assert.ok(coords.array.every(n=>n>=0&&n<=1))
 assert.equal(coords.count,position.count)
})

test('a paint layer sheet stamps only new points and replays when its history changes',async()=>{
 const {continues,extend}=await import('../src/surfacePaint.js')
 const brush={color:'#ff0000',radius:8,tool:'brush',text:''}
 const a=[.1,.1],b=[.2,.2],c=[.3,.3],d=[.4,.4]
 const first={...brush,points:[a,b]},done=[],stamped=[]
 const draw=(stroke,point)=>stamped.push(point)
 extend(done,[first],draw)
 assert.deepEqual(stamped,[a,b])
 // The tool pushes onto the same stroke while the pointer moves.
 first.points.push(c)
 assert.equal(continues(done,[first]),true)
 extend(done,[first],draw)
 assert.deepEqual(stamped,[a,b,c])
 const second={...brush,tool:'erase',points:[d]}
 assert.equal(continues(done,[first,second]),true)
 extend(done,[first,second],draw)
 assert.deepEqual(stamped,[a,b,c,d])
 extend(done,[first,second],draw)
 assert.equal(stamped.length,4)
 // Undo, an edited earlier stroke, a changed brush or a different point all replay.
 assert.equal(continues(done,[first]),false)
 assert.equal(continues(done,[{...first,points:[a,b,c,d]},second]),false)
 assert.equal(continues(done,[{...first,color:'#00ff00'},second]),false)
 assert.equal(continues(done,[{...first,points:[a,b,[.3,.3]]},second]),false)
 assert.equal(continues(done,[first,{...second,points:[]}]),false)
 assert.equal(continues([],[first]),true)
})

test('indexed paint hits match testing every triangle',async()=>{
 const T=await import('three'),{indexHits}=await import('../src/surfacePaint.js')
 const make=()=>new T.Mesh(new T.TorusKnotGeometry(1,.35,120,24),new T.MeshBasicMaterial())
 const plain=make(),fast=make(),small=new T.Mesh(new T.BoxGeometry(),new T.MeshBasicMaterial())
 const order=[...fast.geometry.index.array]
 indexHits(fast,1000);indexHits(small,1000)
 assert.ok(fast.geometry.boundsTree)
 assert.equal(small.geometry.boundsTree,undefined)
 assert.deepEqual([...fast.geometry.index.array],order)
 const ray=new T.Raycaster();ray.firstHitOnly=true
 let hits=0
 for(let i=0;i<60;i++){
  const a=i*2.399,from=new T.Vector3(Math.cos(a)*4,Math.sin(i)*1.2,Math.sin(a)*4)
  ray.set(from,new T.Vector3(Math.sin(i*.7)*.6,Math.cos(i*1.3)*.4,0).sub(from).normalize())
  const want=ray.intersectObject(plain)[0],got=ray.intersectObject(fast)[0]
  assert.equal(!!got,!!want)
  if(!want)continue
  hits++
  assert.equal(got.faceIndex,want.faceIndex)
  assert.ok(got.point.distanceTo(want.point)<1e-5&&got.uv.distanceTo(want.uv)<1e-5)
 }
 assert.ok(hits>20)
})
