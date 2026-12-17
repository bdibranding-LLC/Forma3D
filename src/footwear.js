import {Box3, BufferGeometry, Group, Matrix4, MathUtils, Vector3} from 'three'

// Brandon's A, T, and relaxed previews share the same grounded foot locations.
// Use the boot length for sizing, not its shaft height. The pivot is directly
// under the tapered trouser cuff, so rotating a sneaker keeps the heel in place.
const length = .331211, floor = .000216
const fitted = new WeakMap()
const invalid = 'Fit to feet needs upright, rigid shoes facing forward. Turn it off for manual placement.'

function bounds(pieces) {
  const box = new Box3(), point = new Vector3()
  for (const {geometry, matrix} of pieces) {
    const position = geometry.getAttribute('position'), index = geometry.index
    for (let i = 0; i < (index?.count ?? position.count); i++) {
      point.fromBufferAttribute(position, index ? index.getX(i) : i).applyMatrix4(matrix)
      box.expandByPoint(point)
    }
  }
  return box
}

// Split a joined pair at the empty space between the feet. Preserve the
// original material groups and UVs, and never alter the uploaded geometry.
function half(piece, center, sign) {
  const {geometry, matrix} = piece, {index} = geometry
  const position = geometry.getAttribute('position')
  const mesh = new BufferGeometry()
  for (const [name,attr] of Object.entries(geometry.attributes)) mesh.setAttribute(name, attr)
  const point = new Vector3(), triangles = []
  const ranges = geometry.groups.length ? geometry.groups :
    [{start:0, count:index?.count ?? position.count, materialIndex:0}]
  for (const range of ranges) {
    const start = triangles.length
    for (let i = range.start; i + 2 < range.start + range.count; i += 3) {
      const a = index ? index.getX(i) : i, b = index ? index.getX(i+1) : i+1, c = index ? index.getX(i+2) : i+2
      const x = j => point.fromBufferAttribute(position, j).applyMatrix4(matrix).x
      if (((x(a)+x(b)+x(c))/3 >= center) === (sign > 0)) triangles.push(a,b,c)
    }
    if (triangles.length > start) mesh.addGroup(start, triangles.length - start, range.materialIndex)
  }
  if (!triangles.length) return null
  mesh.setIndex(triangles)
  mesh.boundingBox = new Box3()
  for (const id of triangles) mesh.boundingBox.expandByPoint(point.fromBufferAttribute(position,id))
  return {...piece, geometry:mesh}
}

function splitShoes(source) {
  const raw = []
  source.traverse(node => {
    if (!node.isMesh) return
    if (node.isSkinnedMesh || node.isInstancedMesh || !node.geometry.attributes.position) throw Error(invalid)
    raw.push({node, geometry:node.geometry, matrix:new Matrix4()})
  })
  if (!raw.length) throw Error(invalid)
  if (raw.length === 2) {
    // Some wardrobe GLBs pose the shoes separately for display, even
    // though the two local meshes are already a matched, upright pair.
    const boxes = raw.map(part => bounds([part]))
    const sizes = boxes.map(box => box.getSize(new Vector3()))
    const dx = boxes[0].getCenter(new Vector3()).x - boxes[1].getCenter(new Vector3()).x
    if (sizes.every(s => s.z > 1.15*s.x && Math.abs(dx) > .6*s.x)) {
      return dx > 0 ? [[raw[0]],[raw[1]]] : [[raw[1]],[raw[0]]]
    }
  }
  for (const part of raw) {
    for (let ob = part.node; ob && ob !== source.parent; ob = ob.parent) {
      if (ob.matrixAutoUpdate) ob.updateMatrix()
      part.matrix.premultiply(ob.matrix)
    }
  }
  const box = bounds(raw), size = box.getSize(new Vector3())
  if (size.x <= .85 * size.z) return [raw, null]
  const center = box.getCenter(new Vector3()).x
  return [1,-1].map(sign => raw.map(part => half(part, center, sign)).filter(Boolean))
}

function makePair(source) {
  const pair = new Group(), pieces = splitShoes(source)
  for (const [i,side] of [1,-1].entries()) {
    const parts = pieces[i] ?? pieces[0], box = bounds(parts)
    const center = box.getCenter(new Vector3()), size = box.getSize(new Vector3())
    if (![size.x,size.y,size.z].every(v => Number.isFinite(v) && v > 0)) throw Error(invalid)
    const scale = length/size.z
    const frame = new Matrix4().makeTranslation(side*(.187005-.1844), 0, .09346-.001)
      .multiply(new Matrix4().makeScale(pieces[i] ? scale : -scale,scale,scale))
      .multiply(new Matrix4().makeTranslation(-center.x,-box.min.y,-center.z))
    const foot = new Group()
    foot.name = i ? 'Right shoe' : 'Left shoe'
    for (const part of parts) {
      const mesh = part.node.clone(false)
      mesh.geometry = part.geometry
      mesh.matrixAutoUpdate = false
      mesh.matrix.multiplyMatrices(frame, part.matrix)
      foot.add(mesh)
    }
    pair.add(foot)
  }
  return pair
}

export function setFootwear(group, offset) {
  let pair = fitted.get(group)
  if (!offset && !pair) return
  const source = group.children[0]
  if (!pair) {
    pair = makePair(source)
    fitted.set(group, pair)
    group.add(pair)
  }
  source.visible = !offset
  pair.visible = Boolean(offset)
  if (!offset) return
  const [x,y,z] = offset.position
  for (const [i,foot] of pair.children.entries()) {
    foot.position.set((i ? -.1844 : .1844) + x, floor + y, .001 + z)
    foot.rotation.set(...offset.rotation.map(MathUtils.degToRad), 'XYZ')
    foot.scale.setScalar(offset.scale)
  }
}
