import { Vector3 } from 'three'

const balanced = new WeakSet()

function smooth(a, b, value) {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

// The v48 display rig centres the eyes, but its neck centre drifts from
// -5 mm at the shoulder transition to +2.4 mm below the ears. Translate
// both sides together, preserving the width, throat, jaw and shoulder cap.
// Coordinates are in the same upright millimetre frame as lowerFace.js.
function offset(x, h, z) {
  const side = Math.abs(x)
  const weight = smooth(29, 53, side) * smooth(104, 87, side) *
    smooth(-45, -22, z) * smooth(28, 10, z)
  const base = 5.5 * smooth(1498, 1529, h) * smooth(1557, 1522, h)
  const top = 2.4 * smooth(1550, 1569, h) * smooth(1580, 1570, h)
  return (base - top) * weight
}

// Run once on the editable preview, before the sculpt rest positions are captured.
// Keep the original split normals and tangent handedness across the UV islands.
export function balanceNeck(mesh) {
  if (mesh?.name !== 'Head' && mesh?.name !== 'BareHead') return
  const { position, normal, tangent } = mesh.geometry.attributes
  if (balanced.has(position)) return
  balanced.add(position)
  const v = new Vector3(), d = .01
  for (let i = 0; i < position.count; i++) {
    const h = position.getY(i) * 1000
    if (h <= 1498 || h >= 1580) continue
    const x = position.getX(i) * 1000, z = position.getZ(i) * 1000
    const shift = offset(x, h, z)
    if (!shift) continue
    position.setX(i, (x + shift) * .001)
    // Jacobian has only one modified row. Transform normals by its inverse
    // transpose and tangents by the forward matrix, as in liveSculpt.
    const xx = 1 + (offset(x+d,h,z) - offset(x-d,h,z)) / (2*d)
    const xy = (offset(x,h+d,z) - offset(x,h-d,z)) / (2*d)
    const xz = (offset(x,h,z+d) - offset(x,h,z-d)) / (2*d)
    if (normal) {
      v.fromBufferAttribute(normal, i)
      v.x /= xx
      v.y -= xy * v.x
      v.z -= xz * v.x
      v.normalize()
      normal.setXYZ(i, v.x, v.y, v.z)
    }
    if (tangent) {
      v.fromBufferAttribute(tangent, i)
      v.x = xx * v.x + xy * v.y + xz * v.z
      v.normalize()
      tangent.setXYZ(i, v.x, v.y, v.z)
    }
  }
  position.needsUpdate = true
  if (normal) normal.needsUpdate = true
  if (tangent) tangent.needsUpdate = true
}
