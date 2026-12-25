import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {createSceneObjectPool} from '../src/sceneObjects.js'
import {sceneBatches} from '../src/sceneBatches.js'
import {sceneFrames} from '../src/sceneFrames.js'
import {createObjectPreview} from '../src/objectPreview.js'
import {pickInstance,placementBounds,surfacePoint,visibleBounds} from '../src/scenePlacement.js'
import {takeTime} from '../src/takeTiming.js'

function prop() {
  const model = new THREE.Group()
  for (let i=0;i<10;i++) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshStandardMaterial())
    mesh.position.z = i*2
    mesh.castShadow = mesh.receiveShadow = true
    model.add(mesh)
  }
  return new THREE.Group().add(model)
}

async function fixture(t,count=32,source=prop()) {
  const scene = new THREE.Scene(), entries = new Map()
  const batches = sceneBatches(scene)
  const acquire = createSceneObjectPool(async()=>source)
  for (let i=0;i<count;i++) {
    const {ready,release} = acquire('lamp.glb',new AbortController().signal)
    const model = await ready
    const meshes = model.children[0].children
    const preview = createObjectPreview(model)
    preview.update({})
    const root = new THREE.Group().add(model)
    root.position.x = i*4
    const project = {source:'import',mode:'object',files:[{enabled:true}]}
    entries.set(i,{root,meshes,preview,item:{project},assembly:{loaded:()=>true},bounds:placementBounds(root),
      dispose(){preview.dispose();release(model);root.removeFromParent()}})
    scene.add(root)
  }
  batches.invalidate()
  function render() {
    const visible = []
    batches.render(entries,()=>scene.traverseVisible(m=>{if (m.isMesh) visible.push(m)}))
    return visible
  }
  t.after(()=>{
    batches.dispose()
    for (const entry of entries.values()) entry.dispose()
  })
  return {entries,batches,render}
}

const down = x => new THREE.Raycaster(new THREE.Vector3(x,5,0),new THREE.Vector3(0,-1,0))

test('opaque duplicates batch for rendering but keep independent picking, movement, edits and shadows',async t=>{
  const {entries,batches,render} = await fixture(t)
  const initial = render()
  assert.equal(initial.length,10)
  assert.ok(initial.every(m=>m.isInstancedMesh && m.count===32 && m.castShadow && m.receiveShadow))
  const first = entries.get(0), second = entries.get(1)
  assert.equal(pickInstance(down(4),entries),1)
  assert.equal(surfacePoint(down(4),entries,0).y,.5)
  const transform = new THREE.Matrix4()
  const batch = initial[0], version = batch.instanceMatrix.version
  render()
  assert.equal(batch.instanceMatrix.version,version)
  second.root.position.x = -4
  second.root.scale.setScalar(2)
  second.bounds.invalidate()
  batches.move(second)
  assert.equal(render()[0],batch)
  batch.getMatrixAt(1,transform)
  assert.ok(transform.equals(second.meshes[0].matrixWorld))
  assert.equal(pickInstance(down(4),entries),null)
  assert.equal(pickInstance(down(-4),entries),1)
  assert.equal(surfacePoint(down(-4),entries,0).y,1)
  second.preview.update({objectEdits:{color:'#ff0000'}})
  batches.invalidate()
  const split = render()
  assert.equal(split.length,20)
  assert.ok(split.filter(m=>m.isInstancedMesh).every(m=>m.count===31))
  assert.equal(second.meshes[0].material.color.getHex(),0xff0000)
  assert.equal(batch.material.color.getHex(),0xffffff)
  first.dispose()
  entries.delete(0)
  batches.invalidate()
  render()
  assert.equal(batch.material,entries.get(2).meshes[0].material)
  assert.equal(batch.count,30)
  assert.equal(pickInstance(down(0),entries),null)
  assert.throws(()=>batches.render(entries,()=>{throw Error('lost context')}),/lost context/)
  assert.ok(entries.get(2).meshes.every(mesh=>mesh.visible))
  let disposed = 0, freed = 0
  batch.addEventListener('dispose',()=>disposed++)
  batch.geometry.addEventListener('dispose',()=>freed++)
  batches.dispose()
  assert.equal(disposed,1)
  assert.equal(freed,0)
})

test('transparent, mirrored, sheared, masked, custom, moving and hidden props retain their own rendering',async t=>{
  const source = prop()
  const parts = source.children[0].children
  parts[0].material.transparent = true
  parts[1].scale.x = -1
  parts[2].rotation.z = .3
  source.children[0].scale.x = 2
  parts[3].material.alphaTest = .2
  parts[4].material = [parts[4].material]
  parts[5].visible = false
  parts[6].material = new THREE.MeshPhysicalMaterial({transmission:.6})
  const {entries,batches,render} = await fixture(t,2,source)
  for (const {meshes} of entries.values()) meshes[7].material.onBeforeCompile = ()=>{}
  const mixed = render()
  assert.equal(mixed.filter(mesh=>mesh.isInstancedMesh).length,2)
  assert.equal(mixed.filter(mesh=>!mesh.isInstancedMesh).length,14)
  entries.get(1).item.project.files[0].objectEdits = {spin:'y'}
  batches.invalidate()
  assert.equal(render().filter(mesh=>mesh.isInstancedMesh).length,0)
  assert.ok(!entries.get(0).meshes[5].visible)
})

test('outlines, surface hovering and misses share cached visible bounds until one placement changes',async t=>{
  const {entries,render} = await fixture(t)
  render()
  let visits = 0
  for (const {meshes} of entries.values()) {
    for (const mesh of meshes) {
      const original = mesh.updateMatrixWorld
      mesh.updateMatrixWorld = function(...args){visits++; return original.apply(this,args)}
    }
  }
  for (let i=0;i<60;i++) {
    for (const entry of entries.values()) assert.ok(!entry.bounds.read().bounds.isEmpty())
    assert.equal(surfacePoint(down(i/1000),entries,31).y,.5)
    assert.equal(pickInstance(down(-10),entries),null)
  }
  assert.equal(visits,320)
  const changed = entries.get(0)
  changed.meshes[0].material.visible = false
  changed.bounds.invalidate()
  assert.equal(surfacePoint(down(0),entries,31),null)
  assert.equal(visits,330)
  assert.ok(changed.bounds.read().bounds.equals(visibleBounds(changed.root)))
  changed.root.position.y = 10
  changed.bounds.invalidate()
  assert.ok(changed.bounds.read().bounds.equals(visibleBounds(changed.root)))
})

test('an outlying skinned mesh bypasses the rigid placement rejection test',()=>{
  const mesh = new THREE.SkinnedMesh(new THREE.BoxGeometry())
  mesh.boundingBox = new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1))
  mesh.raycast = (_,hits)=>hits.push({distance:1,object:mesh})
  const root = new THREE.Group().add(mesh)
  const entries = new Map([['actor',{root,bounds:placementBounds(root)}]])
  assert.equal(pickInstance(down(10),entries),'actor')
})

test('a held take advances every clock tick but only submits changed poses and explicit visual updates',()=>{
  let next, playing = true, last, audioTicks = 0, paints = 0
  const motion = {startSeconds:3,duration:2}
  const frames = sceneFrames(0,(now,changed)=>{
    audioTicks++
    const local = takeTime(motion,now/1000%6)
    if (last!==local) changed()
    last = local
    return playing
  },()=>paints++, fn=>{assert.equal(next,undefined); next=fn; return 0},()=>{next=undefined})
  function tick(ms) {
    const paint = next
    next = undefined
    paint(ms)
  }
  frames.draw()
  for (let i=0;i<180;i++) tick(i*1000/60)
  assert.equal(audioTicks,180)
  assert.equal(paints,1)
  frames.draw()
  frames.draw()
  tick(3000)
  assert.equal(paints,2)
  for (const ms of [3100,4000,5000,5100,5200,6000]) tick(ms)
  assert.equal(paints,6)
  assert.equal(last,0)
  playing = false
  frames.draw()
  tick(6001)
  assert.equal(paints,7)
  assert.equal(next,undefined)
  frames.draw()
  frames.dispose()
  assert.equal(next,undefined)
})
