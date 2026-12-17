import { MathUtils, Matrix4, Vector3 } from 'three'
import { headOffsetAt } from './proportion.js'

// The camera follows the fitted groom, including its scale and orientation
// on an imported head. Keep the front of the scalp inside the frame.
export function fitHairline(camera, target, groom) {
  const world = groom?.matrixWorld || new Matrix4()
  const forward = new Vector3(0, 0, 1).transformDirection(world)
  const span = Math.max(.235, .25 / camera.aspect)
  const distance = (.11 + .5 * span / Math.tan(MathUtils.degToRad(camera.fov / 2))) *
    world.getMaxScaleOnAxis()
  target.set(-.005, 1.665, .015).applyMatrix4(world)
  camera.up.set(0, 1, 0).transformDirection(world)
  camera.position.copy(target).addScaledVector(forward, distance)
  camera.zoom = 1
  camera.near = distance * .00045
  camera.far = distance * 60
  camera.lookAt(target)
  camera.updateProjectionMatrix()
  return distance
}

// Snapshot the matrices after rendering. A callback can retain this projector
// without retaining a previous multi-million-vertex groom.
export function hairlineProjector(camera, world, settings = null) {
  const matrix = new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
  const attachment = world.clone(), point = new Vector3(), delta = []
  return xyz => {
    point.fromArray(xyz).applyMatrix4(attachment)
    if (settings) {
      headOffsetAt(1000 * point.x, 1000 * point.y, 1000 * point.z, settings, delta)
      point.x += .001 * delta[0]
      point.y += .001 * delta[1]
      point.z += .001 * delta[2]
    }
    point.applyMatrix4(matrix)
    return [(1 + point.x) / 2, (1 - point.y) / 2]
  }
}
