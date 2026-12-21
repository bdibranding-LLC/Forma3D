import { Box3, Color, Group, Material, MathUtils, MeshStandardMaterial, Vector3 } from 'three'

const axes = ['x','y','z']
const zero = [0,0,0]
const unit = [1,1,1]

export function objectResized(before, after) {
  const a = before.objectEdits?.size ?? unit, b = after.objectEdits?.size ?? unit
  return (before.scale ?? 1) !== (after.scale ?? 1) || a.some((n, i) => n !== b[i])
}

// Fit an elevated view of the entire box, including the edge nearest the camera.
export function objectDistance(size, direction, aspect, tangent) {
  const right = new Vector3(direction.z, 0, -direction.x).normalize()
  if (!right.lengthSq()) right.set(1, 0, 0)
  const up = new Vector3().crossVectors(direction, right)
  const extent = v => Math.abs(v.x)*size.x + Math.abs(v.y)*size.y + Math.abs(v.z)*size.z
  return .615 * Math.max(extent(up), extent(right)/aspect, .0001)/tangent + extent(direction)/2
}

// A scale edit can move the center as well as the edges (e.g. a floor
// pivot). Keep the user's orbit, fitting the new bounds from that angle.
export function refitObjectCamera(camera, target, bounds) {
  const direction = camera.getWorldDirection(new Vector3()).negate()
  const tangent = Math.tan(MathUtils.degToRad(camera.fov / 2))
  const distance = objectDistance(bounds.getSize(new Vector3()), direction, camera.aspect, tangent)
  bounds.getCenter(target)
  camera.position.copy(target).addScaledVector(direction, distance)
  camera.zoom = 1
  return distance
}

// Keep the original maps reachable for Reset and disposal. A packed GLB
// texture can drive both surface properties, each overridden independently.
function surface(original) {
  const color = original.color.clone()
  let lit = original
  if (!original.isMeshStandardMaterial) {
    // Plain OBJ uses Phong. Unlit GLB only switches to PBR on request.
    lit = new MeshStandardMaterial({roughness:.5})
    Material.prototype.copy.call(lit, original)
    lit.map = original.map
    lit.alphaMap = original.alphaMap
    lit.flatShading = !!original.flatShading
  }
  const {roughness, metalness, roughnessMap, metalnessMap} = lit
  function apply(edits, tint) {
    const matte = edits.roughness ?? roughness
    const metal = edits.metalness ?? metalness
    const rMap = edits.roughness == null ? roughnessMap : null
    const mMap = edits.metalness == null ? metalnessMap : null
    if (lit.roughnessMap !== rMap || lit.metalnessMap !== mMap) lit.needsUpdate = true
    Object.assign(lit, {roughness:matte, metalness:metal, roughnessMap:rMap, metalnessMap:mMap})
    const material = original.isMeshBasicMaterial && edits.roughness == null && edits.metalness == null ? original : lit
    material.color.copy(color).multiply(tint)
    return material
  }
  function restore() {
    if (original !== lit) lit.dispose()
    original.color.copy(color)
    if (original === lit) Object.assign(original, {roughness, metalness, roughnessMap, metalnessMap})
  }
  return {apply, restore}
}

export function createObjectPreview(group) {
  // The imported scene keeps its hierarchy and local transforms. The outer
  // group places the pivot, and rotation runs about that point in local axes.
  const content = new Group().add(...group.children)
  const bounds = new Box3().setFromObject(content)
  const rotor = new Group().add(content)
  group.add(rotor)
  const pivot = new Vector3(), tint = new Color()
  const materials = new Map(), meshes = new Map()
  content.traverse(node => {
    if (!node.isMesh) return
    meshes.set(node, node.material)
    for (const material of [node.material].flat()) {
      if (!materials.has(material)) materials.set(material, surface(material))
    }
  })
  let axis
  function update(part) {
    const edits = part.objectEdits ?? {}
    const scale = part.scale ?? 1
    pivot.fromArray(edits.pivot ?? zero)
    group.position.fromArray(part.position ?? zero).addScaledVector(pivot, scale)
    group.scale.setScalar(scale)
    group.rotation.set(...(part.rotation ?? zero).map(MathUtils.degToRad), 'XYZ')
    rotor.rotation.set(0,0,0)
    axis = axes.includes(edits.spin) ? edits.spin : null
    content.position.copy(pivot).negate()
    content.scale.fromArray(edits.size ?? unit)
    tint.set(edits.color ?? 0xffffff)
    const apply = material => materials.get(material).apply(edits, tint)
    for (const [mesh, original] of meshes)
      mesh.material = Array.isArray(original) ? original.map(apply) : apply(original)
  }
  function animate(elapsedMs) {
    if (!axis) return false
    rotor.rotation[axis] = (elapsedMs % 6000) * (2 * Math.PI / 6000)
    return true
  }
  // Fit the whole orbit, including parts with an off-centre hinge. Using
  // the current frame's bounds would clip them part way through the turn.
  function spinBounds() {
    if (!axis) return null
    const box = bounds.clone().applyMatrix4(content.matrix)
    const radial = axes.filter(k => k !== axis)
    const radius = Math.hypot(...radial.map(k => Math.max(Math.abs(box.min[k]), Math.abs(box.max[k]))))
    for (const k of radial) {
      box.min[k] = -radius
      box.max[k] = radius
    }
    return box.applyMatrix4(group.matrixWorld)
  }
  function dispose() {
    for (const value of materials.values()) value.restore()
    for (const [mesh, original] of meshes) mesh.material = original
  }
  return {update, animate, spinBounds, dispose}
}
