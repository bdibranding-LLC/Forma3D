// The decoders a browser import uses. Both are loaded only when a compressed
// file is imported, from the editor's own address.
import decoderURL from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?url'
import { dracoDecode } from './dracoDecode.js'

let dracoModule
function loadDraco() {
  return dracoModule ??= new Promise((resolve, reject) => {
    const failed = () => { dracoModule = undefined; reject(Error('The Draco decoder could not start. Reload Forma3D and try again.')) }
    const script = document.createElement('script')
    script.src = decoderURL
    script.onerror = failed
    script.onload = () => {
      script.remove()
      try { Promise.resolve(globalThis.DracoDecoderModule()).then(resolve, failed) } catch { failed() }
    }
    document.head.append(script)
  })
}

export function browserDecoders() {
  return {
    async meshopt(count, size, source, mode, filter) {
      const { MeshoptDecoder } = await import('three/addons/libs/meshopt_decoder.module.js')
      if (!MeshoptDecoder.supported) throw Error('This browser cannot read meshopt-compressed models.')
      await MeshoptDecoder.ready
      const out = new Uint8Array(count * size)
      try { MeshoptDecoder.decodeGltfBuffer(out, count, size, source, mode, filter) }
      catch { throw Error('This GLB has meshopt data that could not be read. Export it again.') }
      return out
    },
    async draco(stream, ids, types) {
      return dracoDecode(await loadDraco(), stream, ids, types)
    },
  }
}
