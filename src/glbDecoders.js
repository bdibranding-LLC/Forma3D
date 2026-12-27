// The decoders a browser import uses. Both are loaded only when a compressed
// file is imported, from the editor's own address.
import decoderURL from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?url'
import { dracoDecode } from './dracoDecode.js'
import { editorHeaders } from './editorSession.js'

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
    // The local server converts KTX2 textures. Its decoder cannot run under
    // this page's security policy.
    async texture(bytes) {
      const reply = await fetch('/api/texture/ktx2', { method: 'POST', headers: editorHeaders(), redirect: 'error', mode: 'same-origin', body: new Blob([bytes]) })
      if (!reply.ok) throw Error((await reply.json().catch(() => null))?.error || 'Forma3D could not convert a KTX2 texture.')
      return new Uint8Array(await reply.arrayBuffer())
    },
    async draco(stream, ids, types) {
      return dracoDecode(await loadDraco(), stream, ids, types)
    },
  }
}
