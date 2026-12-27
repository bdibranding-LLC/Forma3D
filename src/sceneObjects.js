import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {sharedTexture} from './sharedModel.js'
import {cloneObjectMaterial} from './objectPreview.js'
import {previewDiffusion} from './portraitDiffusion.js'
import {previewOptics} from './portraitOptics.js'

// OBJ preview edits can replace the original Phong material with PBR.
// Remember which immutable source each mesh used before that conversion.
const sourceMaterials = new WeakMap()
export const propMaterialId = mesh => sourceMaterials.get(mesh)

// Instance materials may temporarily remove maps during roughness edits.
// The untouched source owns *all* geometry and maps through the last use.
export function disposeModel(root, instance = false) {
  const resources = new Set(), images = new Set()
  root.traverse(node => {
    if (!instance && node.geometry) resources.add(node.geometry)
    if (node.isInstancedMesh) resources.add(node)
    if (node.skeleton) resources.add(node.skeleton)
    for (const material of [node.material].flat().filter(Boolean)) {
      resources.add(material)
      if (instance) continue
      for (const value of Object.values(material)) if (value?.isTexture) resources.add(value)
    }
  })
  for (const resource of resources) {
    if (resource.isTexture && resource.image?.close && !sharedTexture(resource)) images.add(resource.image)
    resource.dispose()
  }
  for (const image of images) image.close()
}

function copyObject(source) {
  // SkeletonUtils also remaps bones for skinned props. Transforms, morph
  // weights and material overrides must stay private to this placement.
  const group = clone(source)
  const copies = new Map()
  function copy(material) {
    if (!copies.has(material)) copies.set(material, cloneObjectMaterial(material))
    return copies.get(material)
  }
  group.traverse(node => {
    if (node.isMesh && node.material?.isMaterial) sourceMaterials.set(node, node.material.id)
    if (node.material) node.material = Array.isArray(node.material) ? node.material.map(copy) : copy(node.material)
  })
  // Material.clone does not copy shader hooks. Rebind them to local colors.
  previewDiffusion(group)
  previewOptics(group)
  return group
}

// One editor, one source per immutable asset URL. Pending consumers count
// too, so deleting one placement never aborts another placement's load.
export function createSceneObjectPool(load, urlFor = key => key) {
  const sources = new Map()
  return function acquire(key, signal) {
    const url = urlFor(key)
    let slot = sources.get(url)
    if (!slot) {
      slot = {controller:new AbortController(), users:0}
      sources.set(url, slot)
      slot.ready = load(key, slot.controller.signal).then(source => {
        // GLTF parsing can finish after the last placement was removed.
        if (slot.users) slot.source = source
        else disposeModel(source)
        return source
      })
    }
    slot.users++
    let released = false
    function release(group) {
      if (released) return
      released = true
      if (group) disposeModel(group, true)
      if (--slot.users) return
      sources.delete(url)
      if (slot.source) disposeModel(slot.source)
      else slot.controller.abort()
    }
    const cancel = () => release()
    signal.addEventListener('abort', cancel, {once:true})
    async function instance() {
      try {
        const source = await slot.ready
        signal.throwIfAborted()
        return copyObject(source)
      } catch (error) {
        release()
        throw error
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    }
    return {ready:instance(), release}
  }
}
