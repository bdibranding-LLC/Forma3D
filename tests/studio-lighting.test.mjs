import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import { createStudioLighting, prepareLighting, snapshotCamera } from '../src/studioLighting.js'
import { createHairDye } from '../src/strandColor.js'
import { makeGroom } from '../src/denseGroom.js'
import { decodeStrands } from '../src/denseGeometry.js'
import { readFileSync } from 'node:fs'

function rig(moments = true) {
  const renderer = {
    capabilities: { maxTextureSize: 2048 },
    extensions: { has: name => moments && name === 'EXT_color_buffer_float' },
    shadowMap: {},
  }
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(28)
  const models = new THREE.Group()
  const body = new THREE.Mesh(new THREE.BoxGeometry(.7, 1.8, .6))
  body.position.set(5, 1, 2)
  models.add(body)
  const lights = createStudioLighting(scene, renderer)
  return { renderer, scene, camera, lights, models }
}

test('a single soft key follows the camera and reuses depth when only exposure changes', () => {
  for (const moments of [true, false]) {
    const { renderer, scene, camera, lights, models } = rig(moments)
    const lamps = scene.children.filter(o => o.isDirectionalLight)
    assert.equal(lamps.length, 3)
    assert.equal(lamps.filter(l => l.castShadow).length, 1)
    assert.equal(renderer.shadowMap.type, moments ? THREE.VSMShadowMap : THREE.PCFShadowMap)
    const key = lamps[0]
    const direction = () => key.position.clone().sub(key.target.position)
      .normalize().applyQuaternion(camera.quaternion.clone().invert())
    lights.track(camera, models)
    assert.deepEqual(key.target.position.toArray(), [5, 1, 2])
    assert.ok(direction().distanceTo(lights.uniforms.keyDirection.value) < 1e-8)
    assert.equal(renderer.shadowMap.needsUpdate, true)
    renderer.shadowMap.needsUpdate = false
    lights.configure({ preset: 'studio', exposure: 1 })
    lights.track(camera, models)
    assert.equal(renderer.toneMappingExposure, 2)
    assert.equal(renderer.shadowMap.needsUpdate, false)
    camera.rotation.set(.33, -.96, .03)
    lights.track(camera, models)
    assert.equal(renderer.shadowMap.needsUpdate, true)
    assert.ok(direction().distanceTo(lights.uniforms.keyDirection.value) < 1e-8)
    for (const preset of ['dramatic', 'daylight', 'photo']) {
      const previous = direction()
      lights.configure({ preset, exposure: -.5 })
      lights.track(camera, models)
      assert.ok(direction().distanceTo(previous) > .1)
      assert.ok(direction().distanceTo(lights.uniforms.keyDirection.value) < 1e-8)
      for (const c of ['r', 'g', 'b'])
        assert.ok(Math.abs(lights.uniforms.keyLight.value[c] * Math.PI - key.color[c] * key.intensity) < 1e-8)
    }
    lights.dispose()
  }
})

test('Photo reflections follow the camera, survive exposure edits and release with the viewer', () => {
  const {renderer, scene, camera, lights, models} = rig()
  renderer.isWebGLRenderer = true
  renderer.capabilities.maxCubemapSize = 1024
  assert.equal(scene.environment, null)
  lights.configure({preset:'photo'})
  const map = scene.environment
  assert.ok(map.isDataTexture)
  let releases = 0
  map.addEventListener('dispose', () => { releases++ })
  const ambient = scene.children.find(o => o.isHemisphereLight)
  assert.ok(ambient.color.r < lights.uniforms.skyLight.value.r)
  for (const yaw of [.66, -1.75]) {
    camera.rotation.set(.12, yaw, -.2)
    lights.track(camera, models)
    const rotation = new THREE.Quaternion().setFromEuler(scene.environmentRotation)
    assert.ok(rotation.angleTo(camera.quaternion) < 1e-6)
  }
  renderer.shadowMap.needsUpdate = false
  lights.configure({preset:'photo',exposure:-1})
  lights.track(camera, models)
  assert.equal(renderer.toneMappingExposure, .5)
  assert.equal(renderer.shadowMap.needsUpdate, false)
  assert.equal(scene.environment, map)
  lights.configure({preset:'daylight'})
  assert.equal(scene.environment, null)
  assert.equal(scene.environmentIntensity, 1)
  assert.ok(scene.environmentRotation.equals(new THREE.Euler()))
  lights.configure({preset:'photo'})
  assert.equal(scene.environment, map)
  lights.dispose()
  assert.equal(scene.environment, null)
  assert.equal(releases, 1)
  assert.equal(scene.children.length, 0)
})

test('Photo keeps soft lighting without HDR support and focuses the orthographic face preview', () => {
  const {renderer, scene, lights, models} = rig(false)
  const camera = new THREE.OrthographicCamera(-.16,.16,.18,-.18,.05,12)
  const target = new THREE.Vector3(5,1.658,2)
  camera.position.set(5,1.758,7)
  camera.lookAt(target)
  lights.configure({preset:'photo'})
  assert.equal(scene.environment, null)
  const ambient = scene.children.find(o=>o.isHemisphereLight)
  assert.ok(ambient.color.equals(lights.uniforms.skyLight.value))
  const key = scene.children.find(o=>o.isDirectionalLight && o.castShadow)
  lights.track(camera,models)
  const full = key.shadow.normalBias
  lights.track(camera,models,target)
  assert.equal(renderer.shadowMap.type, THREE.PCFShadowMap)
  assert.ok(key.target.position.equals(target))
  assert.ok(Math.abs(key.shadow.camera.right - .31) < 1e-6)
  assert.ok(key.shadow.normalBias < full)
  lights.dispose()
})

test('portrait shadows concentrate on the head and return to full bounds for the body', () => {
  const { lights, camera, models, scene } = rig()
  const key = scene.children.find(o => o.isDirectionalLight && o.castShadow)
  camera.position.set(5, 1.6, 3)
  lights.track(camera, models)
  const full = key.shadow.camera.right
  const softness = key.shadow.radius
  const target = new THREE.Vector3(5, 1.6, 2)
  lights.track(camera, models, target)
  assert.ok(key.shadow.camera.right < full / 2)
  assert.ok(key.shadow.radius > softness)
  assert.deepEqual(key.target.position.toArray(), target.toArray())
  target.y += .05
  lights.track(camera, models, target)
  assert.equal(key.target.position.y, target.y)
  lights.track(camera, models)
  assert.equal(key.shadow.camera.right, full)
  assert.equal(key.shadow.radius, softness)
  assert.equal(key.target.position.y, 1)
  lights.dispose()
})

test('render framing captures current zoom, pan, camera rotation and CSS viewport', () => {
  const camera = new THREE.PerspectiveCamera(28, 4/3)
  const target = new THREE.Vector3(.01, 1.5, -.01)
  camera.position.set(1, 2, 3)
  camera.lookAt(target)
  camera.zoom = 1.5
  camera.updateProjectionMatrix()
  assert.equal(snapshotCamera(camera, target, 0, 600), null)
  const shot = snapshotCamera(camera, target, 800, 600)
  assert.deepEqual(shot.position, camera.position.toArray())
  assert.deepEqual(shot.target, target.toArray())
  assert.deepEqual(shot.quaternion, camera.quaternion.toArray())
  assert.equal(shot.width, 800)
  assert.equal(shot.height, 600)
  const renderCamera = new THREE.PerspectiveCamera(shot.fov, shot.width / shot.height)
  assert.ok(Math.abs(camera.projectionMatrix.elements[5] - renderCamera.projectionMatrix.elements[5]) < 1e-8)
  camera.position.set(0, 0, 0)
  target.set(0, 0, 0)
  assert.deepEqual(shot.position, [1, 2, 3])
  assert.deepEqual(shot.target, [.01, 1.5, -.01])
})

test('studio-only materials retain original maps while imported lookalikes keep their own shaders', () => {
  const { lights } = rig()
  const map = new THREE.Texture()
  const skin = new THREE.MeshStandardMaterial({ name: 'Head', roughnessMap: map, roughness: .79 })
  const shirt = new THREE.MeshStandardMaterial({ name: 'Shirt', map })
  const model = new THREE.Mesh(new THREE.BoxGeometry(), [skin, shirt])
  prepareLighting(model, false, lights.uniforms)
  assert.equal(model.material[1], shirt)
  assert.equal(model.material[0].roughness, .79)
  prepareLighting(model, true, lights.uniforms)
  assert.equal(model.material[0].roughness, .79)
  assert.equal(model.material[1].isMeshPhysicalMaterial, true)
  assert.equal(model.material[1].map, map)
  assert.equal(model.castShadow && model.receiveShadow, true)
  lights.dispose()
})

test('[library] shadow pass follows the groom and restores full strand counts, tint and live light uniforms', () => {
  const { lights } = rig()
  const b = readFileSync(new URL('../public/hair/dense/e57cb348aaf0c430.hair', import.meta.url))
  const data = decodeStrands(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength))
  const dye = createHairDye()
  const groom = makeGroom('hair:e57cb348aaf0c430', data, dye, lights.uniforms)
  prepareLighting(groom, false, lights.uniforms)
  const sample = groom.children[0]
  const key = sample.material.uniforms.keyLight.value
  const initial = key.clone()
  lights.configure({ preset: 'dramatic', exposure: 0 })
  assert.ok(!key.equals(initial))
  dye.set('#bd6944')
  assert.equal(sample.material.uniforms.hairDye.value.getHex(), 0xbd6944)
  for (const mesh of groom.children) {
    assert.equal(mesh.castShadow, true)
    assert.equal(mesh.customDepthMaterial.uniforms.rootOffsets, mesh.material.uniforms.rootOffsets)
    for (const count of [Infinity, mesh.userData.motion]) {
      mesh.geometry.setDrawRange(0, count)
      mesh.onBeforeShadow()
      assert.equal(mesh.geometry.drawRange.count, mesh.userData.motion)
      mesh.onAfterShadow()
      assert.equal(mesh.geometry.drawRange.count, count)
    }
  }
  let freed = false
  sample.customDepthMaterial.addEventListener('dispose', () => { freed = true })
  sample.material.dispose()
  assert.equal(freed, true)
  lights.dispose()
})
