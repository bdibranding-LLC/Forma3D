import { compression, expandGLB } from './expandGLB.js'

// A compressed GLB is converted once, when it is added. An ordinary file is
// returned as it is, after reading only its header.
export async function plainGLB(file, decoders = () => import('./glbDecoders.js').then(m => m.browserDecoders())) {
  if (file.size < 20) return file
  const head = new DataView(await file.slice(0, 20).arrayBuffer())
  const length = head.getUint32(12, true)
  if (head.getUint32(0, true) !== 0x46546c67 || head.getUint32(16, true) !== 0x4e4f534a || 20 + length > file.size) return file
  let json
  try { json = JSON.parse(await file.slice(20, 20 + length).text()) } catch { return file }
  if (!json || typeof json !== 'object' || !compression(json).any) return file
  const bytes = await expandGLB(new Uint8Array(await file.arrayBuffer()), await decoders())
  return new File([bytes], file.name, { type: file.type || 'model/gltf-binary', lastModified: file.lastModified })
}
