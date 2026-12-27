// Rewrites a compressed GLB as a plain one when it is imported, so every
// later step (the viewer, byte-level edits, Blender) reads ordinary buffers.
// Only the compressed data is replaced. Nodes, materials, skins, animations
// and unknown extensions are kept exactly as they were written.
const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942
const DRACO = 'KHR_draco_mesh_compression'
const MESHOPT = ['EXT_meshopt_compression', 'KHR_meshopt_compression']
const BASIS = 'KHR_texture_basisu'
const ARRAYS = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }
const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16 }
const invalid = () => Error('This GLB file is damaged or incomplete. Export it again.')
const pad = n => n + 3 & ~3

export function readGLB(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  if (bytes.length < 20 || view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 2 ||
      view.getUint32(8, true) > bytes.length || view.getUint32(16, true) !== JSON_CHUNK) throw invalid()
  const total = view.getUint32(8, true), length = view.getUint32(12, true)
  if (20 + length > total) throw invalid()
  let json
  try { json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(20, 20 + length))) } catch { throw invalid() }
  if (!json || typeof json !== 'object' || Array.isArray(json)) throw invalid()
  let bin = null
  const next = 20 + length
  if (next + 8 <= total && view.getUint32(next + 4, true) === BIN_CHUNK) {
    const size = view.getUint32(next, true)
    if (next + 8 + size > total) throw invalid()
    bin = bytes.subarray(next + 8, next + 8 + size)
  }
  return { json, bin }
}

// What an imported file needs before the rest of the editor can read it.
export function compression(json) {
  const used = new Set([...(Array.isArray(json.extensionsUsed) ? json.extensionsUsed : []),
    ...(Array.isArray(json.extensionsRequired) ? json.extensionsRequired : [])])
  const draco = used.has(DRACO) || !!json.meshes?.some(mesh => mesh?.primitives?.some(p => p?.extensions?.[DRACO]))
  const meshopt = MESHOPT.some(name => used.has(name)) ||
    !!json.bufferViews?.some(view => MESHOPT.some(name => view?.extensions?.[name]))
  const textures = !!json.textures?.some(texture => texture?.extensions?.[BASIS])
  return { draco, meshopt, textures, any: draco || meshopt || textures }
}

function dataURI(uri) {
  const comma = uri.indexOf(',')
  if (comma < 0 || !/;base64$/i.test(uri.slice(0, comma))) throw invalid()
  const text = atob(uri.slice(comma + 1)), out = new Uint8Array(text.length)
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i)
  return out
}

function drop(owner, name) {
  if (!owner.extensions) return
  delete owner.extensions[name]
  if (!Object.keys(owner.extensions).length) delete owner.extensions
}

// Vertex data must start every element on a four-byte boundary.
function attributeBytes(array, itemSize) {
  const element = itemSize * array.BYTES_PER_ELEMENT
  const tight = new Uint8Array(array.buffer, array.byteOffset, array.byteLength)
  if (element % 4 === 0) return { bytes: tight }
  const stride = pad(element), count = array.length / itemSize, bytes = new Uint8Array(stride * count)
  for (let i = 0; i < count; i++) bytes.set(tight.subarray(i * element, (i + 1) * element), i * stride)
  return { bytes, byteStride: stride }
}

export async function expandGLB(input, decoders) {
  const { json, bin } = readGLB(input)
  const needs = compression(json)
  const sources = (json.buffers ?? []).map((buffer, i) => {
    if (typeof buffer?.uri === 'string') return buffer.uri.startsWith('data:') ? dataURI(buffer.uri) : null
    return i === 0 ? bin : null
  })
  const slice = (buffer, offset = 0, length) => {
    const source = sources[buffer]
    if (!source) throw Error('This GLB refers to data in another file. Export it as a single GLB.')
    if (!Number.isInteger(offset) || !Number.isInteger(length) || offset < 0 || length < 0 || offset + length > source.length) throw invalid()
    return source.subarray(offset, offset + length)
  }
  const views = json.bufferViews ?? [], accessors = json.accessors ?? []
  const parts = new Array(views.length).fill(null)
  // Each Draco stream, read before its buffer view is reused.
  const packed = new Map()
  for (const mesh of json.meshes ?? []) for (const primitive of mesh?.primitives ?? []) {
    const index = primitive?.extensions?.[DRACO]?.bufferView
    if (index === undefined || packed.has(index)) continue
    const view = views[index]
    if (!view) throw invalid()
    packed.set(index, slice(view.buffer, view.byteOffset, view.byteLength))
  }
  for (const [i, view] of views.entries()) {
    if (packed.has(i)) continue
    const name = MESHOPT.find(name => view.extensions?.[name])
    if (!name) { parts[i] = slice(view.buffer, view.byteOffset, view.byteLength); continue }
    const { buffer, byteOffset, byteLength, byteStride, count, mode = 'ATTRIBUTES', filter = 'NONE' } = view.extensions[name]
    if (!Number.isInteger(count) || !Number.isInteger(byteStride) || count < 0 || byteStride < 1 || count * byteStride > 2 ** 31) throw invalid()
    const decoded = await decoders.meshopt(count, byteStride, slice(buffer, byteOffset, byteLength), mode, filter)
    if (decoded.length !== count * byteStride) throw invalid()
    parts[i] = decoded
    drop(view, name)
  }
  // A Draco view's slot goes to the first array decoded from it, so every
  // other buffer view keeps its number and nothing else needs renumbering.
  const place = (slot, bytes, extra) => {
    const index = slot ?? views.length
    views[index] = { buffer: 0, byteLength: bytes.length, ...extra }
    parts[index] = bytes
    return index
  }
  const free = new Set(packed.keys()), done = new Set()
  for (const mesh of json.meshes ?? []) for (const primitive of mesh?.primitives ?? []) {
    const packing = primitive?.extensions?.[DRACO]
    if (!packing) continue
    const ids = packing.attributes
    if (!ids || typeof ids !== 'object') throw invalid()
    const names = Object.keys(ids).filter(name => primitive.attributes?.[name] !== undefined)
    const targets = names.map(name => accessors[primitive.attributes[name]])
    const indices = primitive.indices === undefined ? null : accessors[primitive.indices]
    if (targets.some(a => !a || !ARRAYS[a.componentType] || !SIZES[a.type]) || primitive.indices !== undefined && !indices) throw invalid()
    drop(primitive, DRACO)
    // Primitives that share a stream and its accessors are decoded once.
    const key = JSON.stringify([packing.bufferView, names.map(name => [ids[name], primitive.attributes[name]]), primitive.indices])
    if (done.has(key)) continue
    done.add(key)
    const types = Object.fromEntries(names.map((name, i) => [name, ARRAYS[targets[i].componentType].name]))
    const mesh = await decoders.draco(packed.get(packing.bufferView), Object.fromEntries(names.map(name => [name, ids[name]])), types)
    const take = () => free.delete(packing.bufferView) ? packing.bufferView : undefined
    for (const [i, name] of names.entries()) {
      const accessor = targets[i], array = mesh.attributes?.[name], itemSize = SIZES[accessor.type]
      if (!(array instanceof ARRAYS[accessor.componentType]) || array.length % itemSize) throw invalid()
      const { bytes, byteStride } = attributeBytes(array, itemSize)
      accessor.bufferView = place(take(), bytes, { target: 34962, ...(byteStride ? { byteStride } : {}) })
      accessor.count = array.length / itemSize
      delete accessor.byteOffset
    }
    if (indices) {
      const source = mesh.index ?? []
      if (!source.length && indices.count) throw invalid()
      let top = 0
      for (const value of source) if (value > top) top = value
      if (top >= 2 ** (8 * (ARRAYS[indices.componentType]?.BYTES_PER_ELEMENT ?? 0))) indices.componentType = 5125
      const Type = ARRAYS[indices.componentType]
      if (!Type || indices.type !== 'SCALAR') throw invalid()
      const array = Type.from(source)
      indices.bufferView = place(take(), new Uint8Array(array.buffer), { target: 34963 })
      indices.count = array.length
      delete indices.byteOffset
    }
  }
  // A stream that decoded to nothing still needs a valid view in its slot.
  for (const index of free) place(index, new Uint8Array(4))
  // KTX2 textures become PNG images in the same image slots. A texture that
  // already names an ordinary fallback image keeps it.
  const converted = new Set()
  for (const texture of json.textures ?? []) {
    const index = texture?.extensions?.[BASIS]?.source
    if (index === undefined) continue
    const image = json.images?.[index]
    if (!image) throw invalid()
    if (!converted.has(index)) {
      converted.add(index)
      let source
      if (typeof image.uri === 'string') {
        if (!image.uri.startsWith('data:')) throw Error('This GLB refers to data in another file. Export it as a single GLB.')
        source = dataURI(image.uri)
      } else source = parts[image.bufferView]
      if (!source) throw invalid()
      const png = await decoders.texture(source)
      if (typeof image.uri === 'string') { delete image.uri; image.bufferView = place(undefined, png) }
      else { parts[image.bufferView] = png; delete views[image.bufferView].byteStride; delete views[image.bufferView].target }
      image.mimeType = 'image/png'
    }
    texture.source ??= index
    drop(texture, BASIS)
  }
  let total = 0
  for (const [i, bytes] of parts.entries()) {
    if (!bytes) throw invalid()
    const { buffer, byteOffset, byteLength, ...rest } = views[i]
    views[i] = { buffer: 0, byteOffset: total, byteLength: bytes.length, ...rest }
    total = pad(total + bytes.length)
  }
  if (views.length) json.bufferViews = views
  json.buffers = total ? [{ byteLength: total }] : []
  if (!total) delete json.buffers
  for (const list of ['extensionsUsed', 'extensionsRequired']) {
    if (!Array.isArray(json[list])) continue
    json[list] = json[list].filter(name => name !== DRACO && name !== BASIS && !MESHOPT.includes(name))
    if (!json[list].length) delete json[list]
  }
  const text = new TextEncoder().encode(JSON.stringify(json))
  const head = pad(text.length), size = 12 + 8 + head + (total ? 8 + total : 0)
  const out = new Uint8Array(size), view = new DataView(out.buffer)
  view.setUint32(0, MAGIC, true); view.setUint32(4, 2, true); view.setUint32(8, size, true)
  view.setUint32(12, head, true); view.setUint32(16, JSON_CHUNK, true)
  out.fill(0x20, 20, 20 + head)
  out.set(text, 20)
  if (total) {
    view.setUint32(20 + head, total, true); view.setUint32(24 + head, BIN_CHUNK, true)
    for (const [i, bytes] of parts.entries()) out.set(bytes, 28 + head + views[i].byteOffset)
  }
  return out
}
