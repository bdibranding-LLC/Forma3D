import { Matrix3, Vector3, Vector4 } from 'three'
import { headOffsetAt } from './proportion.js'

// Dense strand data is immutable. The depth and surface shaders share these
// uniforms, so a slider drag never has to walk millions of hair vertices.
function fitDense(groom, anchor, shape, neutral, lift) {
  const u = groom.children[0].material.uniforms
  u.headShape.value.copy(shape)
  u.neckLift.value=lift
  const box = groom.children[0].geometry.boundingBox.copy(neutral)
  if (anchor) {
    u.groomToHead.value.copy(anchor)
    u.headToGroom.value.setFromMatrix4(anchor).invert()
    // Include the displaced tips when culling a close-up. Preserve the
    // unmodified extent used by the shader to decode compressed positions.
    const extent = neutral.clone().applyMatrix4(anchor)
    const x = Math.max(Math.abs(extent.min.x), Math.abs(extent.max.x))
    const y = Math.max(.084, extent.max.y - 1.61)
    const z = Math.max(Math.abs(extent.min.z - .012), Math.abs(extent.max.z - .012))
    const pad = new Vector3(x * Math.max(Math.abs(shape.x), Math.abs(shape.x + shape.w)),
      y * Math.abs(shape.y)+Math.abs(lift), z * Math.abs(shape.z))
    const absolute = u.headToGroom.value.clone()
    absolute.elements = absolute.elements.map(Math.abs)
    box.expandByVector(pad.applyMatrix3(absolute))
  }
  for (const { geometry } of groom.children) box.getBoundingSphere(geometry.boundingSphere)
}

// Emergency previews are ordinary meshes. The embedded Hair_N ribbons are
// already in head space. Catalog ribbons use the same anchor as dense hair.
function fitRibbons(mesh, anchor, settings, neutral) {
  const geo = mesh.geometry, { position, normal } = geo.attributes
  if (!settings) {
    position.copyArray(neutral.position.array)
    normal.copyArray(neutral.normal.array)
  } else {
    const forward = new Matrix3(), inverse = new Matrix3()
    if (anchor) forward.setFromMatrix4(anchor), inverse.copy(forward).invert()
    const p = new Vector3(), delta = new Vector3(), n = new Vector3()
    const offset = [], dx = [], dy = [], dz = []
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(neutral.position, i)
      if (anchor) p.applyMatrix4(anchor)
      const x = 1000 * p.x, y = 1000 * p.y, z = 1000 * p.z
      headOffsetAt(x, y, z, settings, offset)
      delta.fromArray(offset).multiplyScalar(.001).applyMatrix3(inverse)
      p.fromBufferAttribute(neutral.position, i).add(delta)
      position.setXYZ(i, p.x, p.y, p.z)
      // Inverse transpose for the height-dependent X, Y and Z scales.
      headOffsetAt(x + 1, y, z, settings, dx)
      headOffsetAt(x, y + .01, z, settings, dy)
      headOffsetAt(x, y, z + 1, settings, dz)
      n.fromBufferAttribute(neutral.normal, i).applyMatrix3(forward)
      n.x /= 1 + dx[0] - offset[0]
      n.z /= 1 + dz[2] - offset[2]
      n.y = (n.y - 100 * ((dy[0] - offset[0]) * n.x + (dy[2] - offset[2]) * n.z)) /
        (1 + 100 * (dy[1] - offset[1]))
      n.applyMatrix3(inverse).normalize()
      normal.setXYZ(i, n.x, n.y, n.z)
    }
  }
  position.needsUpdate = normal.needsUpdate = true
  geo.computeBoundingBox()
  geo.computeBoundingSphere()
}

const cache = new WeakMap()
export function fitGroom(groom, anchor, settings) {
  if (!groom) return false
  const shape = new Vector4(0, 0, 0, 0)
  if (settings) {
    const s = .0008 * settings.headSize
    shape.set(s + .001 * settings.headWidth, s + .00085 * settings.headHeight,
      s + .001 * settings.headDepth, .001 * settings.craniumWidth)
  }
  const lift = .000085 * (settings?.neckLength ?? 0)
  const active = shape.lengthSq() > 0 || lift !== 0
  const previous = cache.get(groom)
  if (!active && !previous || previous?.shape.equals(shape) && previous.anchor === anchor && previous.lift === lift) return false
  const neutral = previous?.neutral ?? (groom.isMesh ? {
    position: groom.geometry.attributes.position.clone(),
    normal: groom.geometry.attributes.normal.clone(),
  } : groom.children[0].geometry.boundingBox.clone())
  if (groom.isMesh) fitRibbons(groom, anchor, active ? settings : null, neutral)
  else fitDense(groom, active ? anchor : null, shape, neutral, lift)
  if (active) cache.set(groom, { neutral, shape, anchor, lift })
  else cache.delete(groom)
  return true
}
