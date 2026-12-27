import {InstancedMesh, Material, Sphere, Vector3} from 'three'
import {HEAVY, LEVELS, levelFor, lighten, pixelSize, triangleCount} from './lightGeometry.js'
import {propMaterialId} from './sceneObjects.js'

const x = new Vector3(), y = new Vector3(), z = new Vector3(), ball = new Sphere(), eye = new Vector3()
function supportedMatrix(matrix) {
  // Three's instance normal transform supports nonuniform scale, but cannot
  // handle sheared axes or change triangle winding for a mirrored copy.
  if (!(matrix.determinant() > 0)) return false
  x.setFromMatrixColumn(matrix,0).normalize()
  y.setFromMatrixColumn(matrix,1).normalize()
  z.setFromMatrixColumn(matrix,2).normalize()
  return Math.max(Math.abs(x.dot(y)),Math.abs(x.dot(z)),Math.abs(y.dot(z))) < 1e-6
}

function batchKey(mesh, maxAttributes) {
  const source = propMaterialId(mesh)
  if (source == null || mesh.children.length || mesh.isInstancedMesh || mesh.isSkinnedMesh ||
      mesh.morphTargetInfluences?.length || mesh.customDepthMaterial || mesh.customDistanceMaterial ||
      !mesh.frustumCulled || mesh.layers.mask !== 1 || mesh.renderOrder ||
      Object.keys(mesh.geometry.attributes).length + 4 > maxAttributes) return
  const m = mesh.material
  if (!m.visible || !(m.isMeshStandardMaterial || m.isMeshBasicMaterial) ||
      m.transparent || m.opacity !== 1 || m.transmission || m.alphaTest || m.alphaHash ||
      m.onBeforeCompile !== Material.prototype.onBeforeCompile || !supportedMatrix(mesh.matrixWorld)) return
  // Source identity covers every imported material setting. Include every
  // field changed by objectPreview.surface(), down to the linear colors.
  return [mesh.geometry.id, source, mesh.castShadow, mesh.receiveShadow, m.type, m.wireframe,
    m.color.r,m.color.g,m.color.b, m.emissive?.r,m.emissive?.g,m.emissive?.b,m.emissiveIntensity,
    m.roughness,m.metalness,m.roughnessMap?.id,m.metalnessMap?.id,m.map?.id].join('/')
}

function staticProp({item,assembly}) {
  const {project,motion} = item
  return !motion && !item.attachment && project.mode==='object' && project.source==='import' && assembly.loaded() &&
    !project.files.some(f=>f.enabled && (f.objectEdits?.spin || f.walkCycle || f.videoMotion))
}

// Only the WebGL color and shadow passes see the batches. Keep original
// hierarchies for per-placement bounds, CPU picking, snapping and edits.
export function sceneBatches(scene, maxAttributes = 16) {
  const batches = new Map(), moved = new Set(), light = new Map()
  // Static props drawn on their own, which can still use a lighter copy.
  let singles = [], dirty = false, drawn = {light: 0, saved: 0}
  // The lighter copies of one dense geometry, made the first time each is
  // needed and released with the geometry.
  function lighter(geometry, level) {
    if (!level || triangleCount(geometry) < HEAVY) return null
    let copies = light.get(geometry)
    if (!copies) {
      const release = () => {
        geometry.removeEventListener('dispose', release)
        for (const copy of light.get(geometry)?.made ?? []) copy?.dispose()
        light.delete(geometry)
      }
      copies = {made: [], release}
      light.set(geometry, copies)
      geometry.addEventListener('dispose', release)
    }
    // A level that would not help falls back to the next finer one.
    for (let use = level; use >= 1; use--) {
      if (copies.made[use] === undefined) copies.made[use] = lighten(geometry, LEVELS[use - 1].cells)
      if (copies.made[use]) return copies.made[use]
    }
    return null
  }
  function levelOf(member, view) {
    if (!view || triangleCount(member.mesh.geometry) < HEAVY) return member.level = 0
    const {geometry, matrixWorld} = member.mesh
    if (!geometry.boundingSphere) geometry.computeBoundingSphere()
    ball.copy(geometry.boundingSphere).applyMatrix4(matrixWorld)
    const size = pixelSize(ball.radius, ball.center.distanceTo(eye), view.camera, view.height)
    return member.level = levelFor(size, member.level)
  }
  function remove(key) {
    for (const instances of batches.get(key).levels) {
      if (!instances) continue
      instances.removeFromParent()
      instances.dispose() // geometry and materials still belong to the prop pool
    }
    batches.delete(key)
  }
  function rebuild(entries) {
    const groups = new Map()
    for (const entry of entries.values()) {
      if (!staticProp(entry)) continue
      entry.root.updateWorldMatrix(true,true)
      entry.root.traverseVisible(mesh => {
        const key = batchKey(mesh,maxAttributes)
        if (!key) return
        if (!groups.has(key)) groups.set(key,[])
        groups.get(key).push({entry,mesh,level:0})
      })
    }
    for (const key of batches.keys()) if (!(groups.get(key)?.length >= 2)) remove(key)
    singles = []
    for (const [key,members] of groups) {
      if (members.length < 2) { singles.push(members[0]); continue }
      const previous = batches.get(key)
      if (previous && previous.capacity < members.length) remove(key)
      const batch = batches.get(key) ?? {levels: [], capacity: Math.max(members.length, (previous?.capacity ?? 0)*2)}
      batch.members = members
      batch.layout = null
      batches.set(key,batch)
    }
  }
  // One instanced mesh for each level of detail that has members this frame.
  function fill(batch, view) {
    const {members} = batch
    let layout = ''
    for (const member of members) {
      const level = levelOf(member, view)
      member.geometry = lighter(member.mesh.geometry, level) ?? member.mesh.geometry
      member.slot = member.geometry === member.mesh.geometry ? 0 : level
      layout += member.slot
    }
    const stale = dirty || batch.layout !== layout || members.some(member => moved.has(member.entry))
    if (!stale) return
    batch.layout = layout
    const {mesh} = members[0], counts = []
    for (const member of members) {
      const slot = member.slot
      let instances = batch.levels[slot]
      if (!instances) {
        instances = batch.levels[slot] = new InstancedMesh(member.geometry, mesh.material, batch.capacity)
        instances.castShadow = mesh.castShadow
        instances.receiveShadow = mesh.receiveShadow
        scene.add(instances)
      }
      instances.setMatrixAt(counts[slot] = (counts[slot] ?? 0), member.mesh.matrixWorld)
      counts[slot]++
    }
    batch.levels.forEach((instances, slot) => {
      if (!instances) return
      // The previous first member (and therefore its material) may be gone.
      instances.material = mesh.material
      instances.count = counts[slot] ?? 0
      instances.visible = instances.count > 0
      if (!instances.count) return
      instances.instanceMatrix.needsUpdate = true
      instances.computeBoundingSphere()
    })
  }
  function sync(entries, view) {
    if (dirty) rebuild(entries)
    else for (const entry of moved) entry.root.updateWorldMatrix(true,true)
    if (view) eye.setFromMatrixPosition(view.camera.matrixWorld)
    drawn = {light: 0, saved: 0}
    for (const batch of batches.values()) {
      fill(batch, view)
      for (const member of batch.members) note(member)
    }
    for (const member of singles) {
      levelOf(member, view)
      member.geometry = lighter(member.mesh.geometry, member.level) ?? member.mesh.geometry
      note(member)
    }
    dirty = false
    moved.clear()
  }
  function note(member) {
    if (member.geometry === member.mesh.geometry) return
    drawn.light++
    drawn.saved += triangleCount(member.mesh.geometry) - triangleCount(member.geometry)
  }
  function originals(visible) {
    for (const {members} of batches.values()) {
      for (const {mesh} of members) mesh.visible = visible
    }
    // A lone prop keeps its own mesh and borrows the lighter geometry.
    for (const member of singles) {
      if (!visible) { member.original = member.mesh.geometry; member.mesh.geometry = member.geometry }
      else if (member.original) { member.mesh.geometry = member.original; member.original = null }
    }
  }
  // `view` is {camera, height} in pixels. Without it everything is drawn
  // at full detail, which final renders use.
  function render(entries, draw, view) {
    sync(entries, view)
    originals(false)
    try { draw() }
    finally { originals(true) }
  }
  return {
    render,
    invalidate() { dirty = true },
    move(entry) { if (entry.item.project.mode==='object') moved.add(entry) },
    // How many placements used a lighter copy in the last frame, and the triangles that saved.
    get detail() { return drawn },
    dispose() {
      moved.clear()
      for (const key of batches.keys()) remove(key)
      for (const copies of [...light.values()]) copies.release()
      singles = []
    }
  }
}
