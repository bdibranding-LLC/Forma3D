import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Group, PerspectiveCamera, Vector3 } from 'three'
import { decodeStrands } from '../src/denseGeometry.js'
import { makeGroom } from '../src/denseGroom.js'
import { computeOffsets } from '../src/hairline.js'
import { fitHairline, hairlineProjector } from '../src/hairlineCamera.js'
import { createHairDye } from '../src/strandColor.js'

const surface = JSON.parse(readFileSync(new URL('../public/hair/scalp.json', import.meta.url)))

test('both ribbon sides address the same full root across chunks, with metric falloff', () => {
  const samples = [0, 0, 0]
  // One groom crosses 16-bit guide IDs and the other has long strands.
  for (const id of ['0ec754c96cf9882a', 'studio-2']) {
    const file = readFileSync(new URL('../public/hair/dense/' + id + '.hair', import.meta.url))
    const buffer = file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength)
    const data = decodeStrands(buffer)
    const sizes = new Uint8Array(buffer, 36, data.strands * 4)
    const coordinates = new Uint16Array(buffer, 36 + sizes.length, 3 * data.points)
    const [x, y, z, sx, sy, sz] = new Float32Array(buffer, 12, 6)
    let guide = 0, p = 0
    assert.equal(data.roots.length, data.strands * 3)
    for (const { bindings } of data.chunks) {
      let i = 0
      while (i < bindings.length) {
        assert.equal(data.roots[guide * 3], Math.fround(x + sx * coordinates[p]))
        assert.equal(data.roots[guide * 3 + 1], Math.fround(y + sy * coordinates[p+1]))
        assert.equal(data.roots[guide * 3 + 2], Math.fround(z + sz * coordinates[p+2]))
        let arc = 0
        for (let j = 0; j < sizes[guide * 4]; j++, i += 4, p += 3) {
          if (j) arc += Math.hypot(
            (coordinates[p] - coordinates[p-3]) * sx,
            (coordinates[p+1] - coordinates[p-2]) * sy,
            (coordinates[p+2] - coordinates[p-1]) * sz,
          )
          const low = bindings[i], high = bindings[i+1]
          if (low !== bindings[i+2] || high !== bindings[i+3]) assert.fail('Split ribbon')
          if (low + ((high >> 10) << 16) !== guide) assert.fail('Wrong guide')
          const t = (high & 1023) / 1023
          const ref = Math.min(1, Math.max(0, (arc - .012) / .073))
          if (Math.abs(ref - t) > .5 / 1023 + 1e-8) assert.fail('Wrong arc fraction')
          samples[t === 0 ? 0 : t === 1 ? 2 : 1]++
        }
        guide++
      }
    }
    assert.equal(guide, data.strands)
    assert.equal(p, data.points * 3)
    const groom = makeGroom('hair:' + id, data, createHairDye())
    const material = groom.children[0].material
    const uniforms = material.uniforms
    assert.equal(uniforms.rootOffsets.value, null)
    assert.equal(uniforms.shapeHairline.value, false)
    const original = data.roots.slice()
    const moved = groom.userData.setHairline(computeOffsets, { height: 15 }, surface)
    const texture = uniforms.rootOffsets.value
    assert.equal(texture.image.data, moved)
    assert.equal(uniforms.shapeHairline.value, true)
    assert.ok(moved.some(delta => Math.abs(delta) > .005))
    const first = moved.slice()
    groom.userData.setHairline(computeOffsets, { height: -10 }, surface)
    assert.notDeepEqual(first, moved)
    assert.equal(groom.userData.setHairline(computeOffsets, { height: 15 }, surface), moved)
    assert.deepEqual(first, moved)
    assert.equal(groom.userData.setHairline(null), null)
    assert.equal(uniforms.shapeHairline.value, false)
    assert.deepEqual(data.roots, original)
    let disposed = false
    texture.addEventListener('dispose', () => { disposed = true })
    material.dispose()
    assert.equal(disposed, true)
  }
  assert.ok(samples.every(n => n > 0))
})

test('the hairline guide stays on the fitted head at wide and narrow aspect ratios', () => {
  const groom = new Group(), camera = new PerspectiveCamera(28)
  for (const aspect of [.52, 1.8]) {
    camera.aspect = aspect
    let original
    for (const fitted of [false, true]) {
      groom.position.set(...(fitted ? [8, -3, 4] : [0, 0, 0]))
      groom.rotation.set(...(fitted ? [.2, .8, -1.1] : [0, 0, 0]))
      groom.scale.setScalar(fitted ? 2.7 : 1)
      groom.updateMatrixWorld()
      fitHairline(camera, new Vector3(), groom)
      camera.updateMatrixWorld()
      const project = hairlineProjector(camera, groom.matrixWorld)
      const [cx, cy] = project([-.005, 1.665, .015])
      assert.ok(Math.abs(cx - .5) + Math.abs(cy - .5) < 1e-10)
      const [x, y] = project([.12, 1.7825, .125])
      assert.ok(x > .5 && x <= 1 + 1e-10 && y < .5 && y >= -1e-10)
      if (original) assert.ok(Math.abs(x - original[0]) + Math.abs(y - original[1]) < 1e-10)
      original = [x, y]
    }
  }
})
