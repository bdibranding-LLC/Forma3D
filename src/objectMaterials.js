// Slot keys are glTF material indices. Names can be duplicated or absent.
// Keep the validator dependency-free for the local server and MCP.
export const materialLimit = 256
const plain = value => value != null && typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype

export function validMaterialOverrides(materials) {
  if (!plain(materials)) return false
  const slots = Object.entries(materials)
  return slots.length > 0 && slots.length <= materialLimit && slots.every(([key, edit]) => {
    if (!/^(0|[1-9]\d{0,5})$/.test(key) || !plain(edit)) return false
    const values = Object.entries(edit)
    return values.length > 0 && values.every(([field, value]) => {
      if (field === 'color' || field === 'emissive') return typeof value === 'string' && /^#[\da-f]{6}$/i.test(value)
      return ['roughness', 'metalness', 'intensity'].includes(field) && Number.isFinite(value) &&
        value >= 0 && value <= (field === 'intensity' ? 8 : 1)
    })
  })
}

const invalid = 'Choose a self-contained binary GLB with embedded images.'
function readGLB(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input)
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const word = offset => view.getUint32(offset, true)
  if (bytes.length < 20 || word(0) !== 0x46546c67 || word(4) !== 2 || word(8) !== bytes.length ||
    word(16) !== 0x4e4f534a || word(12) > bytes.length - 20) throw Error(invalid)
  const end = 20 + word(12)
  const json = JSON.parse(new TextDecoder().decode(bytes.subarray(20, end)))
  return {bytes, json, end, word}
}

export function readMaterialNames(input) {
  const {json} = readGLB(input)
  return (json.materials || []).map((m, i) => typeof m?.name === 'string' && m.name.trim() || 'Material ' + (i + 1))
}

// Only retire the old pixels if no other material, sampler input or buffer
// view uses them. Shared packed maps and overlapping views stay intact.
function exclusiveImage(doc, ref, length) {
  const texture = doc.textures?.[ref?.index]
  const image = doc.images?.[texture?.source]
  if (!image || texture.extensions || image.extensions) return
  const view = doc.bufferViews?.[image.bufferView]
  const offset = view?.byteOffset ?? 0
  if (view && (view.buffer !== 0 || view.extensions || !Number.isSafeInteger(offset) || offset < 0 ||
      !Number.isSafeInteger(view.byteLength) || view.byteLength <= 0 || offset + view.byteLength > length ||
      doc.bufferViews.some(v => v !== view && (v.byteOffset ?? 0) < offset + view.byteLength &&
        (v.byteOffset ?? 0) + v.byteLength > offset))) return
  const stack = [doc]
  while (stack.length) {
    const item = stack.pop()
    if ((item !== ref && item.index === ref.index) || (item !== texture && item.source === texture.source) ||
        (view && item !== image && item.bufferView === image.bufferView)) return
    for (const child of Object.values(item)) if (child && typeof child === 'object') stack.push(child)
  }
  return {image, view, offset}
}

// Leave all existing geometry offsets, UV transforms, sampler settings
// and original assets intact. Repeated changes reuse the final image slot.
export function replaceMaterialTexture(input, index, image, mimeType) {
  const {bytes, json, end, word} = readGLB(input)
  if (end + 8 > bytes.length || word(end + 4) !== 0x004e4942 || end + 8 + word(end) !== bytes.length ||
      json.buffers?.length !== 1 || json.buffers[0].uri || json.buffers[0].byteLength > word(end) ||
      json.images?.some(image => image.uri && !/^data:/i.test(image.uri))) throw Error(invalid)
  const slot = Number(index), material = json.materials?.[slot]
  if (!Number.isInteger(slot) || !material || index === '') throw Error('Choose a material.')
  const png = mimeType === 'image/png' && [137,80,78,71,13,10,26,10].every((v, i) => image[i] === v)
  const jpeg = mimeType === 'image/jpeg' && image[0] === 255 && image[1] === 216 && image[2] === 255
  if (!png && !jpeg) throw Error('Choose a PNG or JPEG image.')
  const pbr = material.pbrMetallicRoughness ??= {}
  const old = pbr.baseColorTexture
  const uv = old?.extensions?.KHR_texture_transform?.texCoord ?? old?.texCoord ?? 0
  const users = (json.meshes || []).flatMap(mesh => mesh.primitives).filter(p => p.material === slot)
  if (!users.length || users.some(p => p.attributes['TEXCOORD_' + uv] == null))
    throw Error('This material needs UV coordinates on every surface.')
  const sampler = json.textures?.[old?.index]?.sampler
  const align = n => Math.ceil(n / 4) * 4
  const oldImage = exclusiveImage(json, old, word(end))
  const tail = oldImage?.view && oldImage.offset % 4 === 0 &&
    align(oldImage.offset + oldImage.view.byteLength) === word(end)
  const byteOffset = tail ? oldImage.offset : align(word(end))
  const nextView = {buffer:0, byteOffset, byteLength:image.length}
  const bufferView = oldImage?.view ? oldImage.image.bufferView : (json.bufferViews ??= []).length
  json.bufferViews[bufferView] = nextView
  const texture = oldImage ? old.index : (json.textures ??= []).length
  const source = oldImage ? json.textures[texture].source : (json.images ??= []).length
  json.images[source] = {bufferView, mimeType}
  json.textures[texture] = {source, sampler}
  pbr.baseColorTexture = {...old, index:texture}
  json.buffers[0].byteLength = byteOffset + image.length
  const text = new TextEncoder().encode(JSON.stringify(json))
  const jsonLength = align(text.length), binLength = align(json.buffers[0].byteLength)
  const total = 28 + jsonLength + binLength
  if (total > 200 * 1024 * 1024) throw Error('The textured model exceeds the 200 MB limit.')
  const output = new Uint8Array(total), view = new DataView(output.buffer)
  const write = (offset, value) => view.setUint32(offset, value, true)
  output.set(bytes.subarray(0, 20))
  write(8, total)
  write(12, jsonLength)
  output.set(text, 20)
  output.fill(32, 20 + text.length, 20 + jsonLength)
  write(20 + jsonLength, binLength)
  write(24 + jsonLength, 0x004e4942)
  const start = 28 + jsonLength
  output.set(bytes.subarray(end + 8, end + 8 + byteOffset), start)
  if (oldImage?.view && !tail) {
    const from = start + oldImage.offset
    output.fill(0, from, from + oldImage.view.byteLength)
  }
  output.set(image, start + byteOffset)
  return output
}
