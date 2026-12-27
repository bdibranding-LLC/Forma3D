// Writes straight RGBA pixels as a PNG. A canvas would premultiply alpha and
// lose the colour of transparent pixels, which texture data must keep.
let table
function crc(bytes, start, end) {
  if (!table) {
    table = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ c >>> 1 : c >>> 1
      table[n] = c
    }
  }
  let c = 0xffffffff
  for (let i = start; i < end; i++) c = table[(c ^ bytes[i]) & 255] ^ c >>> 8
  return (c ^ 0xffffffff) >>> 0
}

async function deflate(bytes) {
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

export async function encodePNG(rgba, width, height, alpha = true) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || rgba.length !== width * height * 4) throw Error('Invalid image size.')
  const channels = alpha ? 4 : 3, row = width * channels + 1, raw = new Uint8Array(row * height)
  for (let y = 0; y < height; y++) {
    const to = y * row + 1, from = y * width * 4
    if (alpha) raw.set(rgba.subarray(from, from + width * 4), to)
    else for (let x = 0; x < width; x++) {
      raw[to + x * 3] = rgba[from + x * 4]; raw[to + x * 3 + 1] = rgba[from + x * 4 + 1]; raw[to + x * 3 + 2] = rgba[from + x * 4 + 2]
    }
  }
  const data = await deflate(raw)
  const out = new Uint8Array(8 + 25 + 12 + data.length + 12), view = new DataView(out.buffer)
  out.set([137, 80, 78, 71, 13, 10, 26, 10])
  let at = 8
  const chunk = (type, write, length) => {
    view.setUint32(at, length)
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i)
    write(at + 8)
    view.setUint32(at + 8 + length, crc(out, at + 4, at + 8 + length))
    at += 12 + length
  }
  chunk('IHDR', o => { view.setUint32(o, width); view.setUint32(o + 4, height); out.set([8, alpha ? 6 : 2, 0, 0, 0], o + 8) }, 13)
  chunk('IDAT', o => out.set(data, o), data.length)
  chunk('IEND', () => {}, 0)
  return out
}
