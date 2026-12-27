import { Box3, Color, Group, Material, MathUtils, MeshStandardMaterial, Vector3 } from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { copyBounds, modifierCopies, validModifiers } from './modifiers.js'

const axes = ['x','y','z']
const zero = [0,0,0]
const unit = [1,1,1]

// GLTFLoader associates each material (including vertex-color variants)
// with the source index. Avoid leaking that bookkeeping via GLB extras.
const sourceIndices = new WeakMap()
export function bindMaterialIndices(parser) {
  for (const [material, ref] of parser?.associations ?? []) {
    if (material.isMaterial && Number.isInteger(ref?.materials) && ref.materials >= 0 && ref.materials <= 999999)
      sourceIndices.set(material, String(ref.materials))
  }
}

// A scene copy owns its editable material but still addresses the source
// GLB's slots. Keep that association out of exported material metadata.
export function cloneObjectMaterial(material) {
  const copy = material.clone()
  if (sourceIndices.has(material)) sourceIndices.set(copy, sourceIndices.get(material))
  return copy
}

export function objectResized(before, after) {
  const a = before.objectEdits?.size ?? unit, b = after.objectEdits?.size ?? unit
  return (before.scale ?? 1) !== (after.scale ?? 1) || a.some((n, i) => n !== b[i]) ||
    before.objectEdits?.modifiers !== after.objectEdits?.modifiers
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
  const emissive = lit.emissive.clone(), intensity = lit.emissiveIntensity
  const index = sourceIndices.get(original)
  function apply(edits, tint, highlight) {
    const local = index == null ? {} : edits.materials?.[index] ?? {}
    const r = local.roughness ?? edits.roughness, m = local.metalness ?? edits.metalness
    const rMap = r == null ? roughnessMap : null
    const mMap = m == null ? metalnessMap : null
    if (lit.roughnessMap !== rMap || lit.metalnessMap !== mMap) lit.needsUpdate = true
    Object.assign(lit, {roughness:r ?? roughness, metalness:m ?? metalness, roughnessMap:rMap, metalnessMap:mMap})
    lit.emissive.set(local.emissive ?? emissive)
    lit.emissiveIntensity = local.intensity ?? intensity
    const unlit = original.isMeshBasicMaterial && r == null && m == null && !local.emissive && local.intensity == null
    const material = unlit ? original : lit
    if (local.color) material.color.set(local.color)
    else material.color.copy(color).multiply(tint)
    if (highlight != null && index === highlight) {
      material.color.set(0x51fff8)
      lit.emissive.set(0x1cded5)
      lit.emissiveIntensity = 1.25
    }
    return material
  }
  function restore() {
    if (original !== lit) lit.dispose()
    original.color.copy(color)
    if (original === lit) {
      original.emissive.copy(emissive)
      Object.assign(original, {roughness, metalness, roughnessMap, metalnessMap, emissiveIntensity:intensity})
    }
  }
  return {apply, restore}
}

export function createObjectPreview(group, parser) {
  if (parser) bindMaterialIndices(parser)
  // The imported scene keeps its hierarchy and local transforms. The outer
  // group places the pivot, and rotation runs about that point in local axes.
  // The modifier stack draws the model once per copy. The first copy is the
  // model itself; the rest share its geometry and follow its materials.
  const model = new Group().add(...group.children)
  const content = new Group().add(model)
  const bounds = new Box3().setFromObject(content), shown = bounds.clone()
  const box = {min:bounds.min.toArray(), max:bounds.max.toArray()}, copies = []
  let stack
  const rotor = new Group().add(content)
  group.add(rotor)
  const pivot = new Vector3(), tint = new Color()
  const materials = new Map(), meshes = new Map(), slots = new Map()
  content.traverse(node => {
    if (!node.isMesh) return
    meshes.set(node, node.material)
    for (const material of [node.material].flat()) {
      if (!materials.has(material)) materials.set(material, surface(material))
      const index = sourceIndices.get(material)
      if (index == null) continue
      if (!slots.has(index)) slots.set(index, {
        index, name:typeof material.name === 'string' ? material.name : '', color:'#' + material.color.getHexString(),
        roughness:material.roughness ?? .5, metalness:material.metalness ?? 0,
        emissive:'#' + (material.emissive?.getHexString() ?? '000000'), intensity:material.emissiveIntensity ?? 1,
        texture:!!material.map, uv:true
      })
      const channel = material.map?.channel ?? 0
      if (!node.geometry.getAttribute(channel ? 'uv' + channel : 'uv')) slots.get(index).uv = false
    }
  })
  let axis, highlight, timer, edits = {}
  function build(modifiers) {
    if (modifiers === stack) return
    stack = modifiers
    for (const copy of copies.splice(0)) {
      content.remove(copy)
      copy.traverse(node => { if (node.isMesh) meshes.delete(node) })
    }
    const sources = []
    model.traverse(node => { if (node.isMesh) sources.push(node) })
    const places = validModifiers(modifiers) && !bounds.isEmpty() ? modifierCopies(modifiers, box) : [{scale:unit, offset:zero}]
    places.forEach((place, i) => {
      let node = model
      if (i) {
        node = clone(model)
        let n = 0
        node.traverse(mesh => { if (mesh.isMesh) meshes.set(mesh, meshes.get(sources[n++])) })
        copies.push(node)
        content.add(node)
      }
      node.position.fromArray(place.offset)
      node.scale.fromArray(place.scale)
    })
    const area = copyBounds(places, box)
    if (!bounds.isEmpty()) shown.set(new Vector3(...area.min), new Vector3(...area.max))
  }
  function pick(mesh, materialIndex = 0) {
    const source = meshes.get(mesh)
    return sourceIndices.get(Array.isArray(source) ? source[materialIndex] : source)
  }
  function refresh() {
    const apply = material => materials.get(material).apply(edits, tint, highlight)
    for (const [mesh, original] of meshes)
      mesh.material = Array.isArray(original) ? original.map(apply) : apply(original)
  }
  function flash(index, draw) {
    clearTimeout(timer)
    highlight = slots.has(index) ? index : null
    refresh()
    if (highlight != null) timer = setTimeout(() => {
      highlight = null
      refresh()
      draw()
    }, 520)
  }
  function update(part) {
    edits = part.objectEdits ?? {}
    build(edits.modifiers)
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
    refresh()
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
    const box = shown.clone().applyMatrix4(content.matrix)
    const radial = axes.filter(k => k !== axis)
    const radius = Math.hypot(...radial.map(k => Math.max(Math.abs(box.min[k]), Math.abs(box.max[k]))))
    for (const k of radial) {
      box.min[k] = -radius
      box.max[k] = radius
    }
    return box.applyMatrix4(group.matrixWorld)
  }
  function dispose() {
    clearTimeout(timer)
    for (const value of materials.values()) value.restore()
    for (const [mesh, original] of meshes) mesh.material = original
  }
  return {update, animate, spinBounds, dispose, pick, flash, copies:() => copies.length + 1, slots:[...slots.values()].sort((a,b) => a.index - b.index)}
}
