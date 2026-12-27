import { LoadingManager } from 'three'
import { USDLoader } from 'three/addons/loaders/USDLoader.js'
import { USDZExporter } from 'three/addons/exporters/USDZExporter.js'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'

const blank = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII='

// Only pictures packed inside the file are read. A picture the file points
// to somewhere else is replaced by plain white, and counted.
function packedOnly(count) {
  return new LoadingManager().setURLModifier(uri => {
    if (/^(blob:|data:)/.test(uri)) return uri
    count.missing++
    return blank
  })
}

export async function usdToGroup(bytes) {
  const count = { missing: 0 }
  let group
  try {
    group = await new Promise((resolve, reject) => {
      new USDLoader(packedOnly(count)).parse(bytes, '', resolve, reject)
    })
  } catch {
    throw Error('This USD file could not be read. Save it again as USDZ and try once more.')
  }
  let meshes = 0
  group.traverse(node => { if (node.isMesh && node.geometry?.attributes.position?.count) meshes++ })
  if (!meshes) throw Error('This USD file has no surfaces the editor can show.')
  return { group, missing: count.missing }
}

// Converted once, when the file is added, so every later step reads a GLB.
export async function usdToGLB(bytes) {
  const { group, missing } = await usdToGroup(bytes)
  const glb = await new GLTFExporter().parseAsync(group, { binary: true, animations: group.animations ?? [] })
  return { bytes: new Uint8Array(glb), missing }
}

export async function glbToUSDZ(bytes) {
  const manager = new LoadingManager().setURLModifier(uri => {
    if (!/^(blob:|data:)/.test(uri)) throw Error('External resource')
    return uri
  })
  const buffer = bytes instanceof ArrayBuffer ? bytes : bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength)
  const { scene, animations } = await new GLTFLoader(manager).parseAsync(buffer, '')
  scene.updateMatrixWorld(true)
  return new USDZExporter().parseAsync(scene, { animations })
}
