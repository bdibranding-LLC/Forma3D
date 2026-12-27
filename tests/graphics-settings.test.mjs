import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createStudioLighting} from '../src/studioLighting.js'
import {preferenceDefaults} from '../src/preferenceDefaults.js'
import {exportStem} from '../src/exportName.js'

test('Forma3D is the default export prefix and the fallback for an empty custom label',()=>{
 assert.equal(preferenceDefaults.prefix,'Forma3D')
 assert.match(exportStem('Scout',{naming:'custom',prefix:'  '}),/^Forma3D-/)
})

test('shadows off disables the depth pass and the contact plane but keeps the studio lights',()=>{
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(28)
 const renderer={extensions:{has:()=>true},capabilities:{maxTextureSize:2048},shadowMap:{}}
 const models=new THREE.Group()
 for(const name of ['Shoe_L','Shoe_R']){
  const shoe=new THREE.Mesh(new THREE.BoxGeometry(.1,.3,.2))
  shoe.name=name
  models.add(shoe)
 }
 const lights=createStudioLighting(scene,renderer,false)
 lights.setStudio(models)
 lights.track(camera,models)
 assert.equal(renderer.shadowMap.enabled,false)
 assert.equal(renderer.shadowMap.needsUpdate,false)
 assert.equal(scene.children.filter(o=>o.isDirectionalLight).length,3)
 assert.equal(scene.children.some(o=>o.castShadow||o.visible&&o.isMesh),false)
 lights.dispose()
})

test('shadows switch on and off in place, keeping the lights and the studio floor target',()=>{
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera(28)
 const renderer={extensions:{has:()=>true},capabilities:{maxTextureSize:2048},shadowMap:{}}
 const models=new THREE.Group()
 for(const name of ['Shoe_L','Shoe_R']){
  const shoe=new THREE.Mesh(new THREE.BoxGeometry(.1,.3,.2))
  shoe.name=name
  models.add(shoe)
 }
 const lights=createStudioLighting(scene,renderer,false)
 const lamps=scene.children.filter(o=>o.isDirectionalLight),floor=scene.children.find(o=>o.isMesh)
 lights.setStudio(models)
 lights.track(camera,models)
 const state=()=>[renderer.shadowMap.enabled,lamps.filter(l=>l.castShadow).length,floor.visible,renderer.shadowMap.needsUpdate]
 assert.deepEqual(state(),[false,0,false,false])
 lights.setShadows(true)
 lights.track(camera,models)
 assert.deepEqual(state(),[true,1,true,true],'the weather sun reads the renderer switch, so it follows too')
 assert.deepEqual(scene.children.filter(o=>o.isDirectionalLight),lamps,'the same lights, not new ones')
 let released=0
 lamps[0].shadow.map={dispose(){released++}}
 lights.setShadows(false)
 lights.track(camera,models)
 assert.deepEqual(state(),[false,0,false,false])
 assert.equal(released,1,'the shadow texture is released while shadows are off')
 lights.setShadows(false)
 assert.equal(released,1)
 // A character opened while shadows are off still gets its floor when they come back.
 lights.setStudio(null)
 lights.setStudio(models)
 assert.equal(floor.visible,false)
 lights.setShadows(true)
 assert.equal(floor.visible,true)
 lights.dispose()
})

test('viewport resolution responds to quality and remains bounded on high-DPI displays',async()=>{
 const {viewportRatio}=await import('../src/graphicsSettings.js')
 assert.equal(viewportRatio('low',3),1)
 assert.equal(viewportRatio('auto',1),1.65)
 assert.equal(viewportRatio('auto',4),2)
 assert.ok(viewportRatio('high',1)>viewportRatio('auto',1))
 assert.ok(viewportRatio('high',4)<=2.5)
})

test('FPS limits follow elapsed time, support uncapped mode and never burst after pausing',async()=>{
 const {frameGate}=await import('../src/graphicsSettings.js')
 for(const fps of [30,60,0]){
  const ready=frameGate(fps)
  const frames=Array.from({length:144},(_,i)=>i*1000/144).filter(ready)
  assert.equal(frames.length,fps||144)
  assert.equal(ready(5000),true)
  assert.equal(ready(5001),!fps)
 }
})

test('export filenames follow the local calendar, daylight saving and fractional time zones',()=>{
 const previous=process.env.TZ
 try{
  process.env.TZ='America/New_York'
  const midnight=new Date('2026-01-01T02:03:05.860Z')
  assert.equal(exportStem('Scout',{},midnight),'Scout-2025-12-31T210305')
  assert.equal(exportStem('Scout',{naming:'date'},new Date('2026-07-01T04:03:05Z')),'2026-07-01T000305-Scout')
  process.env.TZ='Asia/Kathmandu'
  assert.equal(exportStem('Scout',{naming:'custom',prefix:'Kit'},midnight),'Kit-2026-01-01T074805')
  assert.equal(midnight.toISOString(),'2026-01-01T02:03:05.860Z')
 }finally{
  if(previous===undefined)delete process.env.TZ
  else process.env.TZ=previous
 }
})

test('export stems follow the selected order and prevent paths, hidden names and control characters',()=>{
 const at=new Date('2026-12-17T12:03:05.860')
 assert.equal(exportStem('Scout',{naming:'character'},at),'Scout-2026-12-17T120305')
 assert.equal(exportStem('Scout',{naming:'date'},at),'2026-12-17T120305-Scout')
 assert.equal(exportStem('Scout',{naming:'custom',prefix:'Demo_3'},at),'Demo_3-2026-12-17T120305')
 assert.equal(exportStem('Scout',{naming:'custom',prefix:'Diseño 2'},at),'Diseño_2-2026-12-17T120305')
 for(const value of ['../test/..','a:b?q=1\\evil','\u0000','CON','..',null,'a'.repeat(420)]){
  const stem=exportStem(value,{},at)
  assert.match(stem,/^[a-zA-Z0-9_-]{1,50}-2026-12-17T120305$/)
 }
})

test('quality and the FPS cap change in place, so the renderer and its models are kept',async()=>{
 const {viewportResolution,viewportRatio,frameGate}=await import('../src/graphicsSettings.js')
 let ratio=1
 const renderer={getPixelRatio:()=>ratio,setPixelRatio:value=>{ratio=value}}
 const resolution=viewportResolution(renderer,'low',()=>{})
 resolution.apply()
 assert.equal(ratio,1)
 resolution.setQuality('high')
 resolution.apply()
 assert.equal(ratio,viewportRatio('high',globalThis.devicePixelRatio))
 resolution.dispose()
 const ready=frameGate(30)
 assert.equal([0,10,20,30,40].filter(now=>ready(now)).length,2)
 ready.limit(0)
 assert.equal([50,51,52].filter(now=>ready(now)).length,3)
 ready.limit(60)
 assert.equal([100,105,110,117].filter(now=>ready(now)).length,2)
 const {sceneFrames}=await import('../src/sceneFrames.js')
 const queue=[],rendered=[]
 const frames=sceneFrames(30,(now,changed)=>{changed();return true},()=>rendered.push(1),fn=>queue.push(fn),()=>{})
 frames.draw()
 for(const now of [0,10,20])queue.shift()(now)
 assert.equal(rendered.length,1)
 frames.limit(0)
 for(const now of [30,31])queue.shift()(now)
 assert.equal(rendered.length,3,'the removed cap applies to the running loop')
 frames.dispose()
})

test('actors are posed again only when the time changes or a non-camera frame is requested',async()=>{
 const {poseGate}=await import('../src/sceneFrames.js')
 const pose=poseGate()
 assert.equal(pose.due(0,null),true,'the first frame poses the scene')
 assert.equal(pose.due(0,null),false,'an orbit frame at the same time reuses the pose')
 assert.equal(pose.due(0,0),true,'starting playback poses again')
 assert.equal(pose.due(.5,500),true)
 assert.equal(pose.due(.5,500),false)
 pose.invalidate()
 assert.equal(pose.due(.5,500),true,'an edit poses again at the same time')
 assert.equal(pose.due(.5,500),false)
})

test('frame statistics count back-to-back frames and ignore pauses in on-demand drawing',async()=>{
 const {createFrameStats}=await import('../src/frameStats.js')
 let clock=0,read=0
 const info={autoReset:true,render:{calls:0,triangles:0},memory:{geometries:3,textures:2},reset(){this.render.calls=0;this.render.triangles=0}}
 const renderer={info,getPixelRatio:()=>1.65,domElement:{width:1650,height:990},
  getContext:()=>({RGBA:1,UNSIGNED_BYTE:2,readPixels(){read++;clock+=4}})}
 const stats=createFrameStats(()=>clock,5)
 function frame(at,work){
  clock=at
  stats.begin(renderer)
  info.render.calls+=7;info.render.triangles+=1200
  info.render.calls+=2;info.render.triangles+=300
  clock+=work
  stats.end(renderer)
 }
 assert.equal(stats.summary().frames,0)
 assert.equal(stats.summary().fps,0)
 frame(0,2);frame(20,3);frame(40,4)
 // The view was still for five seconds, then moved again.
 frame(5040,6);frame(5060,2)
 let s=stats.summary()
 assert.equal(info.autoReset,false)
 assert.deepEqual([s.frames,s.calls,s.triangles,s.geometries,s.textures,s.ratio,s.width],[5,9,1500,3,2,1.65,1650])
 assert.equal(s.fps,50)
 assert.equal(s.interval.max,20,'the pause is not a slow frame')
 assert.deepEqual([s.work.median,s.work.max],[3,6])
 assert.equal(stats.summary(5000).frames,2)
 frame(5080,1)
 assert.equal(stats.summary().frames,5,'only the newest frames are kept')
 assert.equal(stats.summary().total,6)
 stats.end(renderer)
 assert.equal(stats.summary().total,6,'an end without a begin records nothing')
 stats.waitForGraphics(true)
 frame(5100,1)
 assert.equal(read,1)
 assert.equal(stats.summary(5100).work.max,5,'waiting for the graphics card is part of the work')
 assert.equal(stats.time('body rebuild',()=>{clock+=30;return 'built'}),'built')
 assert.throws(()=>stats.time('body rebuild',()=>{clock+=12;throw Error('failed')}),/failed/)
 stats.time('other',()=>{clock+=1})
 assert.deepEqual(stats.timed('body rebuild'),[30,12],'failed work is timed too')
 stats.reset()
 assert.deepEqual([stats.summary().frames,stats.summary().total,stats.timed('body rebuild').length],[0,0,0])
})
