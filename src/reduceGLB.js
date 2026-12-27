// Reduces the triangle count of a plain GLB. Only mesh data changes: each
// triangle mesh gets a shorter index list and loses the vertices that no
// triangle uses any more. Remaining vertices keep their exact positions,
// normals, texture coordinates, skin weights and morph targets. Materials,
// textures, nodes, skins and animations are untouched.
import {compression, readGLB} from './expandGLB.js'

const MAGIC = 0x46546c67, JSON_CHUNK = 0x4e4f534a, BIN_CHUNK = 0x004e4942
const ARRAYS = {5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}
const SIZES = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT2: 4, MAT3: 9, MAT4: 16}
const pad = n => n + 3 & ~3
const invalid = () => Error('This GLB file is damaged or incomplete. Export it again.')

function reader(json, bin) {
  const views = json.bufferViews ?? [], accessors = json.accessors ?? []
  // Tightly packed copy of an accessor, or null when it is not plain data.
  return index => {
    const accessor = accessors[index], Type = ARRAYS[accessor?.componentType], size = SIZES[accessor?.type]
    if (!accessor || !Type || !size || accessor.sparse || accessor.bufferView === undefined || !Number.isInteger(accessor.count) || accessor.count < 0) return null
    const view = views[accessor.bufferView]
    if (!view || view.buffer !== 0 || !bin) return null
    const width = size * Type.BYTES_PER_ELEMENT, stride = view.byteStride ?? width
    const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0)
    if (stride < width || accessor.count && start + (accessor.count - 1) * stride + width > bin.length) throw invalid()
    const out = new Type(accessor.count * size), bytes = new Uint8Array(out.buffer)
    for (let i = 0; i < accessor.count; i++) bytes.set(bin.subarray(start + i * stride, start + i * stride + width), i * width)
    return out
  }
}

// Triangles in every mesh that can be reduced, and those that cannot.
export function countTriangles(json) {
  const accessors = json.accessors ?? []
  let triangles = 0, fixed = 0
  for (const mesh of json.meshes ?? []) for (const primitive of mesh?.primitives ?? []) {
    const count = accessors[primitive?.indices ?? primitive?.attributes?.POSITION]?.count ?? 0
    if ((primitive.mode ?? 4) === 4) triangles += Math.floor(count / 3)
    else fixed += Math.max(0, primitive.mode === 5 || primitive.mode === 6 ? count - 2 : 0)
  }
  return {triangles, fixed}
}

// `keep` is the share of triangles to aim for, from 0 to 1. The simplifier
// stops early where removing more would tear the surface, so the result
// reports the count it reached.
export function reduceGLB(input, keep, simplifier) {
  const {json, bin} = readGLB(input)
  if (compression(json).any) throw Error('Import this GLB again before reducing it.')
  if ((json.buffers ?? []).some((buffer, i) => i > 0 || buffer?.uri !== undefined)) throw Error('This GLB refers to data in another file. Export it as a single GLB.')
  if (!(keep > 0 && keep <= 1)) throw Error('Choose how much detail to keep.')
  const read = reader(json, bin), views = json.bufferViews ?? [], accessors = json.accessors ?? []
  const parts = views.map(view => {
    if (view?.buffer !== 0 || !bin || (view.byteOffset ?? 0) + view.byteLength > bin.length) throw invalid()
    return bin.subarray(view.byteOffset ?? 0, (view.byteOffset ?? 0) + view.byteLength)
  })
  const add = (array, definition, target) => {
    views.push({buffer: 0, byteLength: array.byteLength, ...(target ? {target} : {})})
    parts.push(new Uint8Array(array.buffer, array.byteOffset, array.byteLength))
    accessors.push({...definition, bufferView: views.length - 1})
    return accessors.length - 1
  }
  const done = new Map(), replaced = new Set()
  let before = 0, after = 0
  for (const mesh of json.meshes ?? []) for (const primitive of mesh?.primitives ?? []) {
    if ((primitive?.mode ?? 4) !== 4 || primitive.attributes?.POSITION === undefined) continue
    const key = JSON.stringify([primitive.attributes, primitive.indices ?? null, primitive.targets ?? null])
    let result = done.get(key)
    if (result === undefined) {
      result = null
      const position = accessors[primitive.attributes.POSITION]
      const positions = position?.componentType === 5126 && position.type === 'VEC3' ? read(primitive.attributes.POSITION) : null
      const names = Object.keys(primitive.attributes), targets = primitive.targets ?? []
      const sources = names.map(name => read(primitive.attributes[name]))
      const morphs = targets.map(target => Object.entries(target).map(([name, index]) => [name, index, read(index)]))
      const indexed = primitive.indices === undefined ? null : read(primitive.indices)
      const usable = positions && sources.every((array, i) => array && accessors[primitive.attributes[names[i]]].count === position.count) &&
        morphs.every(list => list.every(([, index, array]) => array && accessors[index].count === position.count)) &&
        (primitive.indices === undefined || indexed && accessors[primitive.indices].type === 'SCALAR')
      if (usable) {
        let indices = indexed ? Uint32Array.from(indexed) : Uint32Array.from({length: position.count}, (_, i) => i)
        indices = indices.subarray(0, indices.length - indices.length % 3)
        for (const value of indices) if (value >= position.count) throw invalid()
        const triangles = indices.length / 3, goal = Math.max(1, Math.round(triangles * keep)) * 3
        let reduced = goal < indices.length ? simplifier.simplify(indices, positions, 3, goal, 1)[0] : indices
        // Hard edges and unshared vertices hold the simplifier back. When it
        // stops well short, let it also merge across those edges.
        if (reduced.length > goal * 1.1) {
          const freer = simplifier.simplify(indices, positions, 3, goal, 1, ['Permissive'])[0]
          if (freer.length && freer.length < reduced.length) reduced = freer
        }
        if (reduced.length && reduced.length < indices.length) {
          // Keep only the vertices still in use, in order of first use.
          const remap = new Int32Array(position.count).fill(-1), order = []
          const compact = new (position.count > 65535 ? Uint32Array : Uint16Array)(reduced.length)
          for (let i = 0; i < reduced.length; i++) {
            const old = reduced[i]
            if (remap[old] < 0) { remap[old] = order.length; order.push(old) }
            compact[i] = remap[old]
          }
          const shrink = (array, index) => {
            const accessor = accessors[index], size = SIZES[accessor.type], out = new array.constructor(order.length * size)
            for (let i = 0; i < order.length; i++) for (let k = 0; k < size; k++) out[i * size + k] = array[order[i] * size + k]
            const {bufferView, byteOffset, count, min, max, sparse, ...rest} = accessor
            const definition = {...rest, count: order.length}
            if (min && max) {
              definition.min = new Array(size).fill(Infinity); definition.max = new Array(size).fill(-Infinity)
              for (let i = 0; i < out.length; i++) {
                if (out[i] < definition.min[i % size]) definition.min[i % size] = out[i]
                if (out[i] > definition.max[i % size]) definition.max[i % size] = out[i]
              }
            }
            // Vertex data must start every element on a four-byte boundary.
            const element = size * array.BYTES_PER_ELEMENT
            if (element % 4 === 0) return add(out, definition, 34962)
            const stride = pad(element), bytes = new Uint8Array(stride * order.length), tight = new Uint8Array(out.buffer)
            for (let i = 0; i < order.length; i++) bytes.set(tight.subarray(i * element, (i + 1) * element), i * stride)
            const made = add(bytes, definition, 34962)
            views[views.length - 1].byteStride = stride
            return made
          }
          result = {
            attributes: Object.fromEntries(names.map((name, i) => [name, shrink(sources[i], primitive.attributes[name])])),
            targets: morphs.map(list => Object.fromEntries(list.map(([name, index, array]) => {
              const made = shrink(array, index)
              delete views[accessors[made].bufferView].target
              return [name, made]
            }))),
            indices: add(compact, {componentType: compact instanceof Uint32Array ? 5125 : 5123, count: compact.length, type: 'SCALAR'}, 34963),
            before: triangles, after: reduced.length / 3,
            old: [...Object.values(primitive.attributes), ...targets.flatMap(target => Object.values(target)), ...(primitive.indices === undefined ? [] : [primitive.indices])],
          }
        } else result = {before: triangles, after: triangles}
      }
      done.set(key, result)
    }
    if (!result) continue
    before += result.before; after += result.after
    if (!result.attributes) continue
    for (const index of result.old) replaced.add(index)
    primitive.attributes = {...result.attributes}
    primitive.indices = result.indices
    if (result.targets.length) primitive.targets = result.targets.map(target => ({...target}))
  }
  // Data that nothing refers to any more is emptied in place, so every
  // other accessor and buffer view keeps its number.
  const used = new Set()
  const mark = index => { if (replaced.has(index)) used.add(index) }
  for (const mesh of json.meshes ?? []) for (const primitive of mesh?.primitives ?? []) {
    for (const index of Object.values(primitive?.attributes ?? {})) mark(index)
    for (const target of primitive?.targets ?? []) for (const index of Object.values(target ?? {})) mark(index)
    mark(primitive?.indices)
  }
  for (const skin of json.skins ?? []) mark(skin?.inverseBindMatrices)
  for (const animation of json.animations ?? []) for (const sampler of animation?.samplers ?? []) { mark(sampler?.input); mark(sampler?.output) }
  // An extension may refer to an accessor in a way this code does not know.
  // Any number inside one that matches counts as a use.
  const inside = (value, extension) => {
    if (Number.isInteger(value)) { if (extension) mark(value); return }
    if (!value || typeof value !== 'object') return
    for (const [name, child] of Object.entries(value)) inside(child, extension || name === 'extensions' || name === 'extras')
  }
  inside(json, false)
  let spare
  for (const index of replaced) {
    if (used.has(index)) continue
    spare ??= (views.push({buffer: 0, byteLength: 4}), parts.push(new Uint8Array(4)), views.length - 1)
    accessors[index] = {bufferView: spare, componentType: 5121, count: 1, type: 'SCALAR'}
  }
  const live = new Set()
  for (const accessor of accessors) {
    if (accessor?.bufferView !== undefined) live.add(accessor.bufferView)
    for (const side of [accessor?.sparse?.indices, accessor?.sparse?.values]) if (side?.bufferView !== undefined) live.add(side.bufferView)
  }
  for (const image of json.images ?? []) if (image?.bufferView !== undefined) live.add(image.bufferView)
  const extended = JSON.stringify([json.extensions ?? null, (json.meshes ?? []).map(mesh => mesh?.extensions ?? null)]).includes('"bufferView"')
  let total = 0
  for (const [i, bytes] of parts.entries()) {
    const {buffer, byteOffset, byteLength, ...rest} = views[i]
    const data = live.has(i) || extended ? bytes : (delete rest.byteStride, delete rest.target, parts[i] = new Uint8Array(4))
    views[i] = {buffer: 0, byteOffset: total, byteLength: data.length, ...rest}
    total = pad(total + data.length)
  }
  json.bufferViews = views
  json.accessors = accessors
  json.buffers = [{byteLength: total}]
  const text = new TextEncoder().encode(JSON.stringify(json))
  const head = pad(text.length), size = 28 + head + total
  const out = new Uint8Array(size), view = new DataView(out.buffer)
  view.setUint32(0, MAGIC, true); view.setUint32(4, 2, true); view.setUint32(8, size, true)
  view.setUint32(12, head, true); view.setUint32(16, JSON_CHUNK, true)
  out.fill(0x20, 20, 20 + head)
  out.set(text, 20)
  view.setUint32(20 + head, total, true); view.setUint32(24 + head, BIN_CHUNK, true)
  for (const [i, bytes] of parts.entries()) out.set(bytes, 28 + head + views[i].byteOffset)
  return {bytes: out, before, after}
}
