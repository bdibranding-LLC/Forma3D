import {InstancedMesh, Material, Vector3} from 'three'
import {propMaterialId} from './sceneObjects.js'

const x = new Vector3(), y = new Vector3(), z = new Vector3()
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
  const batches = new Map(), moved = new Set()
  let dirty = false
  function remove(key) {
    const {instances} = batches.get(key)
    instances.removeFromParent()
    instances.dispose() // geometry and materials still belong to the prop pool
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
        groups.get(key).push({entry,mesh})
      })
    }
    for (const key of batches.keys()) if (!(groups.get(key)?.length >= 2)) remove(key)
    for (const [key,members] of groups) {
      if (members.length < 2) continue
      const {mesh} = members[0]
      let instances = batches.get(key)?.instances
      if (!instances || instances.instanceMatrix.count < members.length) {
        const capacity = Math.max(members.length, (instances?.instanceMatrix.count ?? 0)*2)
        if (instances) remove(key)
        instances = new InstancedMesh(mesh.geometry, mesh.material, capacity)
        instances.castShadow = mesh.castShadow
        instances.receiveShadow = mesh.receiveShadow
        scene.add(instances)
      }
      // The previous first member (and therefore its material) may be gone.
      instances.material = mesh.material
      instances.count = members.length
      batches.set(key,{instances,members})
    }
  }
  function sync(entries) {
    if (!dirty && !moved.size) return
    if (dirty) rebuild(entries)
    else for (const entry of moved) entry.root.updateWorldMatrix(true,true)
    for (const {instances,members} of batches.values()) {
      let changed = false
      members.forEach(({entry,mesh},index)=>{
        if (!dirty && !moved.has(entry)) return
        instances.setMatrixAt(index,mesh.matrixWorld)
        changed = true
      })
      if (changed) {
        instances.instanceMatrix.needsUpdate = true
        instances.computeBoundingSphere()
      }
    }
    dirty = false
    moved.clear()
  }
  function originals(visible) {
    for (const {members} of batches.values()) {
      for (const {mesh} of members) mesh.visible = visible
    }
  }
  function render(entries, draw) {
    sync(entries)
    originals(false)
    try { draw() }
    finally { originals(true) }
  }
  return {
    render,
    invalidate() { dirty = true },
    move(entry) { if (entry.item.project.mode==='object') moved.add(entry) },
    dispose() {
      moved.clear()
      for (const key of batches.keys()) remove(key)
    }
  }
}
