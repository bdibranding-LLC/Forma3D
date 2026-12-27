import {clone} from 'three/addons/utils/SkeletonUtils.js'
import {cloneObjectMaterial} from './objectPreview.js'

// Characters that load the same file at the same time share its bytes, so
// the bytes identify one parse. The parsed model is never shown or edited:
// each character gets a copy. It is released with the bytes.
const parsed = new WeakMap()

export function parseOnce(bytes, parse) {
  let model = parsed.get(bytes)
  if (!model) {
    model = Promise.resolve().then(parse).then(result => {
      for (const scene of result.scenes) scene.traverse(node => {
        for (const material of [node.material].flat().filter(Boolean)) {
          for (const value of Object.values(material)) if (value?.isTexture) value.userData.shared = true
        }
      })
      return result
    })
    model.catch(() => { if (parsed.get(bytes) === model) parsed.delete(bytes) })
    parsed.set(bytes, model)
  }
  return model
}

// A copy owns its geometry and materials, because sculpting, fitting and
// colour edits change them. Decoded textures stay shared.
export function copyScene(scene) {
  const copy = clone(scene), geometries = new Map(), materials = new Map()
  const own = (map, value, make) => map.get(value) ?? map.set(value, make(value)).get(value)
  copy.traverse(node => {
    if (node.geometry) node.geometry = own(geometries, node.geometry, geometry => geometry.clone())
    if (Array.isArray(node.material)) node.material = node.material.map(material => own(materials, material, cloneObjectMaterial))
    else if (node.material) node.material = own(materials, node.material, cloneObjectMaterial)
  })
  return copy
}

export async function sharedModel(bytes, parse) {
  const source = await parseOnce(bytes, parse)
  const scenes = source.scenes.map(copyScene)
  return {...source, scenes, scene: scenes[Math.max(0, source.scenes.indexOf(source.scene))]}
}

// One character closing must not close an image another still draws.
export const sharedTexture = texture => texture?.userData?.shared === true
