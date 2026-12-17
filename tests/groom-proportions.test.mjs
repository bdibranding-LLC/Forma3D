import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BufferGeometry, Float32BufferAttribute, Matrix4, Mesh, PerspectiveCamera, Vector3 } from 'three'
import { makeGroom } from '../src/denseGroom.js'
import { createHairDye } from '../src/strandColor.js'
import { fitGroom } from '../src/groomProportions.js'
import { hairlineProjector } from '../src/hairlineCamera.js'
import { headOffsetAt } from '../src/proportion.js'
import { sculptFor } from '../src/sculpt.js'

const poses = JSON.parse(readFileSync(new URL('../public/studio/poses.json', import.meta.url)))
const anchor = new Matrix4().fromArray(poses.a.hairMatrix)
const settings = sculptFor({ sculpt: { headSize: 90, headWidth: -50, headDepth: 40,
  headHeight: -65, craniumWidth: 100, earHeight: 100 } })
function expected(point) {
  const { x, y, z } = point
  return point.clone().addScaledVector(new Vector3().fromArray(headOffsetAt(
    x * 1000, y * 1000, z * 1000, settings)), .001)
}

test('groom surface and shadows share head proportions without re-packing fibers or hairline', () => {
  const data = { low: [-.075,1.53,-.09], size: [.15,.21,.19], roots: new Float32Array(3),
    strands: 1, points: 2, chunks: [{ positions: new Uint16Array(12), vectors: new Int8Array(16),
      colors: new Uint8Array(16), bindings: new Uint16Array(8), indices: new Uint16Array(6) }] }
  const groom = makeGroom('hair:studio-1', data, createHairDye())
  const mesh = groom.children[0], u = mesh.material.uniforms
  const box = mesh.geometry.boundingBox.clone()
  const adjusted = groom.userData.setHairline((roots, line, surface, out) => { out[1] = .012 })
  assert.equal(fitGroom(groom, anchor, { ...sculptFor({}), earHeight: 100 }), false)
  assert.equal(fitGroom(groom, anchor, settings), true)
  assert.equal(fitGroom(groom, anchor, settings), false)
  assert.equal(u.headShape, mesh.customDepthMaterial.uniforms.headShape)
  assert.equal(u.rootOffsets.value.image.data, adjusted)
  assert.equal(mesh.geometry.attributes.position.array, data.chunks[0].positions)
  const shape = u.headShape.value
  const p = new Vector3(.077, 1.736, .041)
  const delta = expected(p).sub(p)
  assert.ok(Math.abs(delta.x - p.x * (shape.x + shape.w)) < 1e-10)
  assert.ok(Math.abs(delta.y - (p.y - 1.61) * shape.y) < 1e-10)
  assert.ok(Math.abs(delta.z - (p.z - .012) * shape.z) < 1e-10)
  assert.ok(mesh.geometry.boundingBox.containsBox(box))
  fitGroom(groom, anchor, sculptFor({}))
  assert.equal(u.headShape.value.lengthSq(), 0)
  assert.deepEqual(mesh.geometry.boundingBox, box)
  assert.ok(u.shapeHairline.value)
  mesh.material.dispose()
})

test('head-space and groom-space fallback ribbons and the hairline overlay follow the same skin', () => {
  const camera = new PerspectiveCamera(28, 1.4, .001, 100)
  camera.position.set(0, 1.65, .6)
  camera.updateMatrixWorld()
  const project = hairlineProjector(camera, anchor, settings)
  const point = new Vector3(.07, 1.683, .074)
  const target = expected(point.clone().applyMatrix4(anchor))
  const projected = target.clone().project(camera)
  const [x, y] = project(point.toArray())
  assert.ok(Math.abs(x - (1 + projected.x) * .5) + Math.abs(y - (1 - projected.y) * .5) < 1e-9)
  for (const matrix of [anchor, null]) {
    const geometry = new BufferGeometry()
    const input = matrix ? point : point.clone().applyMatrix4(anchor)
    geometry.setAttribute('position', new Float32BufferAttribute(input.toArray(), 3))
    geometry.setAttribute('normal', new Float32BufferAttribute([0, 1, 0], 3))
    const mesh = new Mesh(geometry)
    const { position, normal } = geometry.attributes
    const before = position.array.slice()
    fitGroom(mesh, matrix, settings)
    const actual = new Vector3().fromBufferAttribute(position, 0)
    if (matrix) actual.applyMatrix4(matrix)
    assert.ok(actual.distanceTo(target) < 1e-6)
    assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal, 0).length() - 1) < 1e-6)
    fitGroom(mesh, matrix, null)
    assert.deepEqual(position.array, before)
  }
})
