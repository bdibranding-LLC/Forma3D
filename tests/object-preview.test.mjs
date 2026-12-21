import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createObjectPreview, objectDistance, objectResized, refitObjectCamera } from '../src/objectPreview.js'

function fixture(material = new THREE.MeshStandardMaterial()) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 2, 3), material)
  const group = new THREE.Group().add(mesh)
  return {group, mesh, preview: createObjectPreview(group)}
}

test('object placement respects imported transforms, stretch, local spin, XYZ rotation and uniform scale', () => {
  const {mesh, preview} = fixture()
  mesh.position.x = 1
  const objectEdits = {size: [2, 3, 4], pivot: [1, 1, 0], spin: 'z'}
  const part = {position: [2, 3, -4], scale: 2, rotation: [90, 90, 0], objectEdits}
  const point = () => mesh.localToWorld(new THREE.Vector3(0, 1, 0))
  const expect = (x,y,z) => assert.ok(point().distanceTo(new THREE.Vector3(x,y,z)) < 1e-8)
  preview.update(part)
  // [2,3,0] - pivot gives [1,2,0]. With Ry then Rx it becomes [0,1,2].
  expect(4, 7, 0)
  preview.animate(1500)
  expect(4, 1, -2)
  preview.animate(7500)
  expect(4, 1, -2)
  preview.animate(6000)
  expect(4, 7, 0)
  preview.update({})
  assert.equal(preview.animate(1500), false)
  expect(1, 1, 0)
})

test('framing includes a full revolution of a stretched, offset object for every spin axis', () => {
  const {group, preview} = fixture()
  for (const spin of ['x','y','z']) {
    preview.update({position:[1,3,-1], rotation:[13,20,54], scale:.5,
      objectEdits:{spin, pivot:[-3,1,3], size:[.7,2,1]}})
    group.updateMatrixWorld(true)
    const sweep = preview.spinBounds().expandByScalar(1e-8)
    for (let ms=0; ms<6000; ms+=137) {
      assert.equal(preview.animate(ms), true)
      assert.ok(sweep.containsBox(new THREE.Box3().setFromObject(group)))
    }
  }
})

test('refit only when a part changes its scale or stretch, including a reset to the default', () => {
  const saved = {scale: 1, objectEdits: {size: [1,1,1]}}
  assert.equal(objectResized({}, saved), false)
  assert.equal(objectResized(saved, {scale: 4}), true)
  assert.equal(objectResized({scale: .125}, {}), true)
  for (let axis = 0; axis < 3; axis++) {
    const size = [1,1,1]
    size[axis] = axis === 1 ? .5 : 8
    const stretched = {scale: 2, objectEdits: {size}}
    assert.equal(objectResized({scale: 2}, stretched), true)
    assert.equal(objectResized(stretched, {scale: 2}), true)
    assert.equal(objectResized(stretched, {
      scale: 2, position: [3,1,0], rotation: [20,10,60],
      objectEdits: {size: [...size], color:'#ff8080', roughness: .7, metalness: 0, pivot: [0,3,0]}
    }), false)
  }
})

test('refitting after resizing uses the current orbit and the new center of all visible parts', () => {
  const main = fixture(), extra = fixture()
  main.mesh.position.y = 1
  extra.preview.update({position: [5,-2,3], rotation: [12,0,38]})
  const models = new THREE.Group().add(main.group, extra.group)
  const camera = new THREE.PerspectiveCamera(28, .62, .001, 10000)
  const direction = new THREE.Vector3(-.23,-.81,.51).normalize()
  const target = new THREE.Vector3(2,1,0)
  camera.position.copy(target).addScaledVector(direction, 4)
  camera.lookAt(target)
  for (const edits of [{scale: 20}, {scale: .1}, {objectEdits: {size: [.4,14,3]}}, {}]) {
    main.preview.update(edits)
    const box = new THREE.Box3().setFromObject(models)
    camera.zoom = 3
    const distance = refitObjectCamera(camera, target, box)
    assert.equal(camera.zoom, 1)
    assert.ok(Math.abs(camera.position.distanceTo(target) - distance) < 1e-8)
    assert.ok(box.getCenter(new THREE.Vector3()).equals(target))
    camera.updateProjectionMatrix()
    camera.lookAt(target)
    camera.updateMatrixWorld()
    assert.ok(camera.getWorldDirection(new THREE.Vector3()).negate().distanceTo(direction) < 1e-8)
    for (let i=0; i<8; i++) {
      const corner = new THREE.Vector3(i&1 ? box.max.x : box.min.x, i&2 ? box.max.y : box.min.y, i&4 ? box.max.z : box.min.z)
      corner.project(camera)
      assert.ok(Math.max(Math.abs(corner.x), Math.abs(corner.y)) < .82)
    }
  }
})

test('an elevated object camera frames wide and flat parts on narrow and wide screens', () => {
  for (const aspect of [.55, 1.8]) {
    for (const size of [new THREE.Vector3(1,.01,5), new THREE.Vector3(4,2,1)]) {
      const camera = new THREE.PerspectiveCamera(28, aspect, .001, 100)
      const direction = new THREE.Vector3(.6,.31,.8).normalize()
      const distance = objectDistance(size, direction, aspect, Math.tan(THREE.MathUtils.degToRad(14)))
      camera.position.copy(direction).multiplyScalar(distance)
      camera.lookAt(0,0,0)
      camera.updateMatrixWorld()
      for (let i=0; i<8; ++i) {
        const corner = new THREE.Vector3(i&1 ? .5 : -.5, i&2 ? .5 : -.5, i&4 ? .5 : -.5)
        corner.multiply(size).project(camera)
        assert.ok(Math.max(Math.abs(corner.x), Math.abs(corner.y)) < .82)
      }
    }
  }
})

test('shared GLB materials retain texture detail, restore maps, and never accumulate tint', () => {
  const packed = new THREE.Texture(), map = new THREE.Texture()
  const material = new THREE.MeshStandardMaterial({
    map, color: 0xa2baf0, roughnessMap: packed, metalnessMap: packed, roughness:.7, metalness:.6,
  })
  const {preview} = fixture([material, material])
  const original = material.color.clone()
  const objectEdits = {color:'#abcdef', roughness:0}
  preview.update({objectEdits})
  const version = material.version
  preview.update({objectEdits})
  assert.equal(version, material.version)
  assert.ok(material.color.equals(original.clone().multiply(new THREE.Color('#abcdef'))))
  assert.equal(material.map, map)
  assert.equal(material.roughness, 0)
  assert.equal(material.roughnessMap, null)
  assert.equal(material.metalnessMap, packed)
  preview.update({objectEdits:{metalness:.25}})
  assert.equal(material.roughnessMap, packed)
  assert.equal(material.roughness, .7)
  assert.equal(material.metalnessMap, null)
  assert.equal(material.metalness, .25)
  assert.ok(material.color.equals(original))
  preview.dispose()
  // The viewer can still discover and dispose every texture on unload.
  assert.equal(material.metalnessMap, packed)
  assert.equal(material.metalness, .6)
})

test('OBJ and unlit meshes support surface controls without losing source colors or transparency', () => {
  const phong = new THREE.MeshPhongMaterial({color:0xb3becb, vertexColors:true, flatShading:true})
  const basic = new THREE.MeshBasicMaterial({map:new THREE.Texture(), transparent:true, opacity:.4})
  const {preview, mesh} = fixture([phong, basic])
  preview.update({})
  assert.ok(mesh.material[0].isMeshStandardMaterial)
  assert.equal(mesh.material[0].roughness, .5)
  assert.equal(mesh.material[0].metalness, 0)
  assert.equal(mesh.material[0].vertexColors, true)
  assert.equal(mesh.material[0].flatShading, true)
  assert.equal(mesh.material[1], basic)
  preview.update({objectEdits:{metalness:.8}})
  assert.equal(mesh.material[0].metalness, .8)
  assert.equal(mesh.material[0].color.getHex(), 0xb3becb)
  assert.equal(mesh.material[1].metalness, .8)
  assert.equal(mesh.material[1].map, basic.map)
  assert.equal(mesh.material[1].opacity, .4)
  preview.update({})
  assert.equal(mesh.material[1], basic)
})
