// A lighter copy of a dense mesh for when it is small on screen. Vertices
// that fall in the same cell of a grid over the mesh are merged, and the
// triangles that collapse are dropped. One pass, so a million triangles take
// a fraction of a second. The copy is only ever drawn; picking, snapping and
// exports keep using the original.
import {BufferAttribute, BufferGeometry} from 'three'

export const HEAVY = 20000 // triangles below this are never worth replacing

export function triangleCount(geometry) {
  return (geometry.index ? geometry.index.count : geometry.attributes.position?.count ?? 0) / 3
}

// Returns null when the mesh cannot be lightened safely or would not shrink
// to less than half its triangles.
export function lighten(geometry, cells) {
  const position = geometry.attributes.position
  const names = Object.keys(geometry.attributes)
  if (!position || position.itemSize !== 3 || geometry.groups.length > 1 || Object.keys(geometry.morphAttributes).length ||
      geometry.drawRange.start !== 0 || geometry.drawRange.count !== Infinity ||
      names.some(name => geometry.attributes[name].isInterleavedBufferAttribute || geometry.attributes[name].count !== position.count)) return null
  const triangles = Math.floor(triangleCount(geometry))
  if (triangles < 1 || !(cells >= 2 && cells <= 256)) return null
  if (!geometry.boundingBox) geometry.computeBoundingBox()
  const {min, max} = geometry.boundingBox
  const size = Math.max(max.x - min.x, max.y - min.y, max.z - min.z) / cells
  if (!(size > 0)) return null
  // Vertices in one cell share a position, so the surface stays closed. They
  // stay separate vertices when they face different ways or use different
  // parts of the texture, so hard edges and texture seams survive.
  const side = cells + 1, table = new Int32Array(side ** 3).fill(-1)
  const count = position.count, cellOf = new Uint32Array(count), target = new Uint32Array(count)
  const normal = geometry.attributes.normal, uv = geometry.attributes.uv
  const centre = [], members = [], ids = new Map(), first = [], sums = [], owner = []
  for (let i = 0; i < count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i)
    const cell = Math.min(cells, Math.floor((x - min.x) / size)) + side * (Math.min(cells, Math.floor((y - min.y) / size)) + side * Math.min(cells, Math.floor((z - min.z) / size)))
    let place = table[cell]
    if (place < 0) { place = table[cell] = members.length; centre.push(0, 0, 0); members.push(0) }
    cellOf[i] = place
    centre[place * 3] += x; centre[place * 3 + 1] += y; centre[place * 3 + 2] += z
    members[place]++
    let facing = 0, region = 0, nx = 0, ny = 0, nz = 0
    if (normal) {
      nx = normal.getX(i); ny = normal.getY(i); nz = normal.getZ(i)
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz)
      facing = ax >= ay && ax >= az ? (nx < 0 ? 1 : 2) : ay >= az ? (ny < 0 ? 3 : 4) : (nz < 0 ? 5 : 6)
    }
    if (uv) {
      const u = uv.getX(i), v = uv.getY(i)
      region = (Math.floor((u - Math.floor(u)) * 8) & 7) * 8 + (Math.floor((v - Math.floor(v)) * 8) & 7)
    }
    const key = place * 512 + facing * 64 + region
    let id = ids.get(key)
    if (id === undefined) { ids.set(key, id = first.length); first.push(i); owner.push(place); sums.push(0, 0, 0) }
    target[i] = id
    sums[id * 3] += nx; sums[id * 3 + 1] += ny; sums[id * 3 + 2] += nz
  }
  const index = geometry.index, kept = []
  for (let t = 0; t < triangles; t++) {
    const a = index ? index.getX(t * 3) : t * 3, b = index ? index.getX(t * 3 + 1) : t * 3 + 1, c = index ? index.getX(t * 3 + 2) : t * 3 + 2
    // A triangle whose corners share a cell has no area left.
    if (cellOf[a] !== cellOf[b] && cellOf[b] !== cellOf[c] && cellOf[a] !== cellOf[c]) kept.push(target[a], target[b], target[c])
  }
  if (!kept.length || kept.length / 3 > triangles / 2) return null
  const light = new BufferGeometry(), total = first.length
  for (const name of names) {
    const source = geometry.attributes[name], width = source.itemSize
    const array = new source.array.constructor(total * width)
    const copy = new BufferAttribute(array, width, source.normalized)
    for (let id = 0; id < total; id++) {
      const place = owner[id]
      if (name === 'position') copy.setXYZ(id, centre[place * 3] / members[place], centre[place * 3 + 1] / members[place], centre[place * 3 + 2] / members[place])
      else if (name === 'normal') {
        const x = sums[id * 3], y = sums[id * 3 + 1], z = sums[id * 3 + 2], length = Math.hypot(x, y, z)
        if (length > 1e-6) copy.setXYZ(id, x / length, y / length, z / length)
        else copy.setXYZ(id, source.getX(first[id]), source.getY(first[id]), source.getZ(first[id]))
      // Everything else is taken from one real vertex: an average of texture
      // coordinates from two parts of a texture points at neither.
      } else for (let k = 0; k < width; k++) array[id * width + k] = source.array[first[id] * width + k]
    }
    light.setAttribute(name, copy)
  }
  light.setIndex(new BufferAttribute(total > 65535 ? Uint32Array.from(kept) : Uint16Array.from(kept), 1))
  light.computeBoundingSphere()
  light.computeBoundingBox()
  return light
}

// The lighter levels of a mesh, coarsest last. A cell of each level should
// cover about two pixels or less when it is used.
export const LEVELS = [{cells: 160, below: 320}, {cells: 64, below: 128}]

// Which level to draw at a size in pixels: 0 is the original. `current`
// keeps a mesh from flickering between levels at a boundary.
export function levelFor(pixels, current = 0) {
  let level = 0
  LEVELS.forEach(({below}, i) => {
    const edge = current > i ? below * 1.1 : below * .9
    if (pixels < edge) level = i + 1
  })
  return level
}

// How tall a sphere of `radius` at `distance` appears, in pixels.
export function pixelSize(radius, distance, camera, viewHeight) {
  if (!camera.isPerspectiveCamera || !(distance > radius)) return Infinity
  return 2 * radius / distance / Math.tan(camera.fov * Math.PI / 360) * (viewHeight / 2)
}
