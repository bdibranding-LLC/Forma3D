import test from 'node:test'
import assert from 'node:assert/strict'
import { ShaderLib, Vector3 } from 'three'
import { poseOptions } from '../src/poses.js'
import { matchLowerLip } from '../src/lowerLip.js'
import { prepareCheekShading } from '../src/cheekShading.js'
import { applySculpt } from '../src/liveSculpt.js'
import { readHeads } from './read-heads.mjs'

function checkJaw(geometry, tolerance) {
  const { normal, tangent } = geometry.attributes
  const direction = corner => new Vector3().fromBufferAttribute(normal, geometry.index.getX(corner))
  for (const corner of [12230, 12317]) {
    const n = direction(corner)
    const expected = direction(corner - 2).add(direction(corner - 1)).normalize()
    assert.ok(n.x > .75 && n.y > -.6 && n.distanceTo(expected) < tolerance, 'jaw shading split')
    const t = new Vector3().fromBufferAttribute(tangent, geometry.index.getX(corner))
    assert.ok(Math.abs(t.length() - 1) < .00001 && Math.abs(t.dot(n)) < .00001)
  }
}

for (const preset of ['previous', 'relaxed', 'matched']) {
  test(preset + ' smooths the two jaw slivers and skin transition on both beard surfaces in every pose', () => {
    for (const [pose] of poseOptions) {
      const group = readHeads(pose, preset), entry = { group }
      matchLowerLip(group, preset)
      const rest = []
      for (const mesh of group.children) {
        const g = mesh.geometry
        const { position, normal, tangent, uv, color } = g.attributes
        const unchanged = [position, uv, color, g.index]
        const original = unchanged.map(attr => attr.array.slice())
        const before = normal.array.slice()
        prepareCheekShading(mesh)
        prepareCheekShading(mesh)
        assert.deepEqual(unchanged.map(attr => attr.array), original)
        checkJaw(g, .00001)
        const mask = g.attributes.cheekBlend
        const sides = [0, 0]
        for (let i = 0; i < mask.count; i++) {
          const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
          if (mask.getX(i) > .9) sides[Number(x > 0)]++
          if (Math.abs(x) < .022 || y > 1.634 || y < 1.56 || z < .06) {
            assert.equal(mask.getX(i), 0)
            for (let c = 0; c < 3; c++) assert.equal(normal.array[3*i+c], before[3*i+c])
          }
        }
        assert.ok(sides.every(count => count > 10))
        const shader = { ...ShaderLib.standard, uniforms: {} }
        mesh.material.onBeforeCompile(shader)
        assert.equal(shader.fragmentShader.match(/vec3 cheekNormal/g)?.length, 1)
        assert.ok(shader.fragmentShader.indexOf('diffuseColor.rgb = mix') < shader.fragmentShader.indexOf('#include <color_fragment>'))
        if (mesh.name === 'Head') assert.match(shader.fragmentShader, /lowerLipAtlas/)
        rest.push([normal.array.slice(), tangent.array.slice()])
      }
      applySculpt(entry, { source: 'brandon', sculpt: { jawWidth: 73, jawAngle: 75, chinWidth: 49, chinHeight: -71, chinDepth: 34 } })
      for (const mesh of group.children) checkJaw(mesh.geometry, .025)
      applySculpt(entry, {})
      for (const [i, mesh] of group.children.entries()) {
        const { normal, tangent } = mesh.geometry.attributes
        assert.deepEqual([normal.array, tangent.array], rest[i])
      }
    }
  })
}
