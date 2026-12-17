import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { BufferAttribute, BufferGeometry, Group, Mesh, Vector3 } from 'three'
import { bodyFile, poseOptions } from '../src/poses.js'
import { balanceNeck } from '../src/neckBalance.js'
import { applySculpt } from '../src/liveSculpt.js'

// Load just the editable surfaces. No browser, image decoding or workspace state.
function heads(pose) {
  const bytes = readFileSync(new URL('../public' + bodyFile(pose), import.meta.url))
  const length = bytes.readUInt32LE(12)
  const gltf = JSON.parse(bytes.subarray(20, 20 + length))
  function attribute(index) {
    const a = gltf.accessors[index], view = gltf.bufferViews[a.bufferView]
    const offset = bytes.byteOffset + 28 + length + (view.byteOffset || 0) + (a.byteOffset || 0)
    const size = {SCALAR:1, VEC3:3, VEC4:4}[a.type]
    const Type = {5123:Uint16Array, 5125:Uint32Array, 5126:Float32Array}[a.componentType]
    return new BufferAttribute(new Type(bytes.buffer, offset, size * a.count), size)
  }
  const group = new Group()
  for (const name of ['Head', 'BareHead']) {
    const node = gltf.nodes.find(node => node.name === name)
    const part = gltf.meshes[node.mesh].primitives[0]
    const g = new BufferGeometry().setIndex(attribute(part.indices))
    for (const key of ['position', 'normal', 'tangent']) {
      g.setAttribute(key, attribute(part.attributes[key.toUpperCase()]))
    }
    const mesh = new Mesh(g)
    mesh.name = name
    group.add(mesh)
  }
  return group
}

// Intersect triangle edges with a horizontal plane. Exclude the jaw in front.
function section(g, height) {
  const p = g.attributes.position, ids = g.index.array
  let min = Infinity, max = -Infinity
  for (let i = 0; i < ids.length; i++) {
    const a = ids[i], b = ids[i % 3 === 2 ? i-2 : i+1]
    const y = p.getY(a), end = p.getY(b)
    if ((y < height) === (end < height)) continue
    const t = (height - y) / (end - y)
    if (p.getZ(a) * (1 - t) + p.getZ(b) * t > .019) continue
    const x = 1000 * (p.getX(a) * (1 - t) + p.getX(b) * t)
    min = Math.min(min, x)
    max = Math.max(max, x)
  }
  return {center: (max + min) / 2, width: max - min}
}

for (const [pose] of poseOptions) {
  test(pose + ' balances both necks while preserving width, jaw, throat, shoulder and user sculpt', () => {
    const group = heads(pose), entry = {group}
    const levels = [1.520, 1.530, 1.540, 1.550, 1.560, 1.570]
    for (const mesh of group.children) {
      const g = mesh.geometry, {position, normal, tangent} = g.attributes
      const before = levels.map(h => section(g, h))
      const raw = position.clone(), n = new Vector3(), t = new Vector3()
      balanceNeck(mesh)
      levels.forEach((h, i) => {
        const s = section(g, h)
        assert.ok(Math.abs(s.center) < 1.1, 'centre at ' + h + ' = ' + s.center)
        assert.ok(Math.abs(s.width - before[i].width) < 1, 'width at ' + h)
      })
      for (let i = 0; i < raw.count; i++) {
        const x = raw.getX(i), y = raw.getY(i), z = raw.getZ(i)
        assert.equal(position.getY(i), y)
        assert.equal(position.getZ(i), z)
        if (position.getX(i) === x) continue
        assert.ok(Math.abs(x) > .029 && Math.abs(x) < .104)
        assert.ok(y > 1.498 && y < 1.580 && z > -.045 && z < .028)
        assert.ok(Math.abs(x - position.getX(i)) < .0053)
        n.fromBufferAttribute(normal, i)
        t.fromBufferAttribute(tangent, i)
        assert.ok(Math.abs(n.length() - 1) < 1e-5 && Math.abs(t.length() - 1) < 1e-5)
        assert.ok(Math.abs(n.dot(t)) < .001)
      }
      g.setAttribute('scalpPosition', position.clone())
      balanceNeck(mesh)
      assert.deepEqual(position.array, g.attributes.scalpPosition.array)
    }
    const sculpt = {neckWidth:-80, jawWidth:73, jawAngle:75, chinWidth:49, chinHeight:-71, chinDepth:34}
    applySculpt(entry, {sculpt})
    for (const {geometry} of group.children) {
      for (const h of levels) assert.ok(Math.abs(section(geometry, h).center) < 1.1)
      assert.ok(section(geometry, 1.56).width < 122)
    }
    applySculpt(entry, {})
    for (const {geometry:{attributes:a}} of group.children) {
      assert.deepEqual(a.position.array, a.scalpPosition.array)
    }
  })
}
