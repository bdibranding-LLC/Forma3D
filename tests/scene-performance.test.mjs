import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createSceneObjectPool} from '../src/sceneObjects.js'
import {bindMaterialIndices,createObjectPreview} from '../src/objectPreview.js'
import {createStudioLighting} from '../src/studioLighting.js'
import {walkPlayback} from '../src/walkPlayback.js'
import {takeTime} from '../src/takeTiming.js'

function prop() {
  const releases = {geometry:0, material:0, map:0, packed:0, image:0}
  const geometry = new THREE.BoxGeometry()
  const image = {close(){ releases.image++ }}
  const map = new THREE.Texture(image), packed = new THREE.Texture(image)
  const material = new THREE.MeshStandardMaterial({map, roughnessMap:packed, metalnessMap:packed})
  bindMaterialIndices({associations:new Map([[material,{materials:3}]])})
  for (const [name,resource] of Object.entries({geometry,material,map,packed}))
    resource.addEventListener('dispose',()=>releases[name]++)
  const mesh = new THREE.Mesh(geometry,material)
  const source = new THREE.Group().add(new THREE.Group().add(mesh,mesh.clone()))
  return {source,releases}
}

test('32 props share one decode and one set of buffers, retaining private slots, spins and teardown',async()=>{
  const {source,releases} = prop()
  let loads = 0
  const acquire = createSceneObjectPool(async()=>{loads++; return source})
  const items = await Promise.all(Array.from({length:32},async()=>{
    const {ready,release} = acquire('lamp.glb',new AbortController().signal)
    const group = await ready
    const [mesh,other] = group.children[0].children
    assert.equal(mesh.material,other.material)
    const preview = createObjectPreview(group)
    assert.equal(preview.pick(mesh),'3')
    return {mesh,group,preview,dispose(){preview.dispose();release(group)}}
  }))
  assert.equal(loads,1)
  assert.equal(new Set(items.map(i=>i.mesh.geometry)).size,1)
  assert.equal(new Set(items.map(i=>i.mesh.material.map)).size,1)
  assert.equal(new Set(items.map(i=>i.mesh.material)).size,32)
  const [a,b] = items
  a.preview.update({position:[1,0,0],objectEdits:{
    spin:'z',pivot:[1,0,0],materials:{3:{roughness:.25,color:'#ee4400'}}
  }})
  b.preview.update({objectEdits:{spin:'x'}})
  a.preview.animate(1500)
  assert.equal(a.mesh.material.color.getHex(),0xee4400)
  assert.equal(b.mesh.material.color.getHex(),0xffffff)
  assert.equal(a.mesh.material.roughnessMap,null)
  assert.equal(b.mesh.material.roughnessMap,a.mesh.material.metalnessMap)
  assert.ok(Math.abs(a.group.children[0].rotation.z-Math.PI/2)<1e-10)
  assert.ok(b.group.children[0].quaternion.equals(new THREE.Quaternion()))
  assert.equal(b.group.position.x,0)
  let discarded = 0
  a.mesh.material.addEventListener('dispose',()=>discarded++)
  a.dispose()
  for (const item of items.slice(2)) item.dispose()
  assert.equal(discarded,1)
  assert.ok(Object.values(releases).every(n=>n===0))
  b.preview.animate(1500)
  assert.ok(Math.abs(b.group.children[0].rotation.x-Math.PI/2)<1e-10)
  b.dispose()
  assert.ok(Object.values(releases).every(n=>n===1))
})

test('skinned props retain independent bones and morph weights',async()=>{
  const geometry = new THREE.BoxGeometry()
  geometry.morphAttributes.position = [geometry.attributes.position.clone()]
  const mesh = new THREE.SkinnedMesh(geometry)
  const bone = new THREE.Bone()
  mesh.add(bone)
  mesh.bind(new THREE.Skeleton([bone]))
  const acquire = createSceneObjectPool(async()=>new THREE.Group().add(mesh))
  const a = acquire('fan.glb',new AbortController().signal)
  const b = acquire('fan.glb',new AbortController().signal)
  const [one,two] = await Promise.all([a.ready,b.ready])
  const first = one.children[0], second = two.children[0]
  first.skeleton.bones[0].position.x = 2
  first.morphTargetInfluences[0] = .6
  assert.equal(first.skeleton.bones[0],first.children[0])
  assert.equal(second.skeleton.bones[0].position.x,0)
  assert.equal(second.morphTargetInfluences[0],0)
  a.release(one)
  b.release(two)
})

test('cancelling a pending placement leaves other consumers intact and late parses cannot replace a retry',async()=>{
  const loads = []
  const acquire = createSceneObjectPool((key,signal)=>new Promise((resolve,reject)=>{
    loads.push({signal,resolve,reject})
  }))
  const start = () => {
    const controller = new AbortController()
    return {...acquire('chair.obj',controller.signal),cancel:()=>controller.abort()}
  }
  const first = start(), second = start()
  first.cancel()
  assert.equal(loads.length,1)
  assert.equal(loads[0].signal.aborted,false)
  second.cancel()
  assert.equal(loads[0].signal.aborted,true)
  const retry = start()
  const stale = prop()
  loads[0].resolve(stale.source)
  await Promise.all([first,second].map(item=>assert.rejects(item.ready,{name:'AbortError'})))
  assert.equal(stale.releases.geometry,1)
  const extra = start()
  assert.equal(loads.length,2)
  loads[1].reject(new Error('Bad file'))
  await Promise.all([retry,extra].map(item=>assert.rejects(item.ready,/Bad file/)))
  const survivor = start(), removed = start()
  removed.cancel()
  const current = prop()
  loads[2].resolve(current.source)
  await assert.rejects(removed.ready,{name:'AbortError'})
  const copy = await survivor.ready
  assert.equal(current.releases.map,0)
  survivor.release(copy)
  assert.equal(current.releases.map,1)
})

function actor(startSeconds) {
  const root = new THREE.Group()
  root.animations = [new THREE.AnimationClip('Take',3,[
    new THREE.NumberKeyframeTrack('.position[x]',[0,3],[1,4])
  ])]
  return {root,player:walkPlayback(root),motion:{startSeconds,duration:3}}
}

test('staggered takes skip held mixer poses, allow backward seeks and resume after gaps and loops',()=>{
  const actors = Array.from({length:10},(_,i)=>actor(i*3))
  let changes = 0
  for (let tick=0;tick<1800;tick++) {
    for (const {player,motion} of actors) {
      if (player.sample(takeTime(motion,tick/60),true)) changes++
    }
  }
  assert.equal(changes,1809)
  const {player,root} = actors[0]
  assert.ok(root.position.x>3.99)
  assert.equal(player.sample(5,true),false)
  assert.equal(player.sample(1,true),true)
  assert.equal(root.position.x,2)
  assert.equal(player.sample(1,true),false)
  assert.equal(player.sample(0,true),true)
  assert.equal(root.position.x,1)
  assert.equal(player.sample(3,false),false)
  assert.equal(player.sample(3.5,false),true)
  assert.equal(root.position.x,1.5)
  for (const {player,root} of actors) {
    player.dispose()
    assert.equal(root.position.x,0)
  }
})

function lighting() {
  const scene = new THREE.Scene()
  const renderer = {extensions:{has:()=>false},capabilities:{maxTextureSize:2048},shadowMap:{}}
  const studio = createStudioLighting(scene,renderer)
  const light = scene.children.find(item=>item.isDirectionalLight && item.castShadow)
  return {studio, light, renderer}
}

test('one moving placement keeps full-scene shadow bounds with no repeated static mesh visits',()=>{
  const cached = lighting(), full = lighting()
  const camera = new THREE.PerspectiveCamera(), models = new THREE.Group()
  const geometry = new THREE.BoxGeometry(), material = new THREE.MeshStandardMaterial()
  let visits = 0
  const handles = Array.from({length:32},(_,i)=>{
    const root = new THREE.Group()
    root.position.x = i*2
    models.add(root)
    for (let j=0;j<10;j++) {
      const mesh = new THREE.Mesh(geometry,material)
      mesh.position.y = j
      root.add(mesh)
      const original = mesh.updateWorldMatrix
      mesh.updateWorldMatrix = function(...args) { visits++; return original.apply(this,args) }
    }
    return cached.studio.placement(root)
  })
  let measured = 0, baseline = 0
  function check() {
    visits = 0
    cached.renderer.shadowMap.needsUpdate = false
    cached.studio.track(camera,models)
    measured += visits
    visits = 0
    full.studio.invalidate()
    full.studio.track(camera,models)
    baseline += visits
    assert.ok(cached.renderer.shadowMap.needsUpdate)
    assert.ok(cached.light.target.position.equals(full.light.target.position))
    assert.equal(cached.light.shadow.camera.right,full.light.shadow.camera.right)
    assert.equal(cached.light.shadow.camera.far,full.light.shadow.camera.far)
  }
  for (let i=0;i<60;i++) {
    models.children[0].position.x = -i
    handles[0].invalidate()
    check()
  }
  assert.equal(baseline,19200)
  assert.equal(measured,910)
  const last = models.children.at(-1)
  last.position.x = 130
  handles.at(-1).invalidate()
  check()
  last.add(new THREE.Mesh(geometry,material))
  last.children.at(-1).position.y = 100
  handles.at(-1).invalidate()
  check()
  models.remove(last)
  handles.at(-1).invalidate()
  check()
  models.scale.setScalar(2)
  cached.studio.invalidate()
  check()
  const total = measured
  camera.rotation.y = .25
  check()
  assert.equal(measured,total)
  cached.studio.dispose()
  full.studio.dispose()
  geometry.dispose()
  material.dispose()
})
