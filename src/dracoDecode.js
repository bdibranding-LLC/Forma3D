// Decodes one Draco stream with Google's decoder module. It follows the same
// calls three.js makes, but returns plain arrays for the GLB converter and
// runs wherever the module does, including the Node tests.
const TYPES = { Int8Array: 'DT_INT8', Uint8Array: 'DT_UINT8', Int16Array: 'DT_INT16', Uint16Array: 'DT_UINT16',
  Uint32Array: 'DT_UINT32', Float32Array: 'DT_FLOAT32' }
const ARRAYS = { Int8Array, Uint8Array, Int16Array, Uint16Array, Uint32Array, Float32Array }
const damaged = () => Error('This GLB has Draco data that could not be read. Export it again.')

export function dracoDecode(draco, stream, ids, types) {
  const decoder = new draco.Decoder()
  let mesh
  try {
    const bytes = new Int8Array(stream.buffer, stream.byteOffset, stream.byteLength)
    if (decoder.GetEncodedGeometryType(bytes) !== draco.TRIANGULAR_MESH) throw damaged()
    mesh = new draco.Mesh()
    const status = decoder.DecodeArrayToMesh(bytes, bytes.byteLength, mesh)
    if (!status.ok() || mesh.ptr === 0) throw damaged()
    const points = mesh.num_points(), attributes = {}
    for (const [name, id] of Object.entries(ids)) {
      const Type = ARRAYS[types[name]], attribute = decoder.GetAttributeByUniqueId(mesh, id)
      if (!Type || !attribute || attribute.ptr === 0) throw damaged()
      const length = points * attribute.num_components(), size = length * Type.BYTES_PER_ELEMENT
      const at = draco._malloc(size)
      try {
        decoder.GetAttributeDataArrayForAllPoints(mesh, attribute, draco[TYPES[types[name]]], size, at)
        attributes[name] = new Type(draco.HEAPF32.buffer, at, length).slice()
      } finally { draco._free(at) }
    }
    const length = mesh.num_faces() * 3, at = draco._malloc(length * 4)
    let index
    try {
      decoder.GetTrianglesUInt32Array(mesh, length * 4, at)
      index = new Uint32Array(draco.HEAPF32.buffer, at, length).slice()
    } finally { draco._free(at) }
    return { index, attributes }
  } finally {
    if (mesh) draco.destroy(mesh)
    draco.destroy(decoder)
  }
}
