import { BufferGeometry, Color, Mesh } from 'three'
import { outfitChannel } from './outfitColors.js'

const bindings = new WeakMap()
const owners = new WeakMap()
const contactMeshes = new WeakMap()

// Resolve the source hierarchy before fitting flattens the garment or mirrors
// a shoe. The fitted meshes reuse these same materials, including on reset.
export function bindOutfitMaterials(group, part) {
  if (!part || bindings.has(group)) return
  const channels = new Map(), slots = [], layers = []
  const root = group.children[0]
  root.traverse(node => {
    if (!node.isMesh) return
    const names = [node.name]
    for (let parent = node.parent; parent && parent !== group && parent !== root; parent = parent.parent)
      names.push(parent.name)
    const label = names.join(' ')
    function bind(source) {
      if (!source?.color?.isColor) return source
      const channel = outfitChannel(part, label, source.name)
      // A GLB or OBJ can put the same material on several garments and
      // their hardware. Split only those uses that need independent tints.
      if (!channels.has(source)) channels.set(source, new Map())
      const uses = channels.get(source)
      if (!uses.has(channel)) {
        const material = uses.size ? source.clone() : source
        uses.set(channel, material)
        if (channel) slots.push({ channel, color: material.color, base: material.color.clone() })
        if (part.kind === 'Top') {
          // The zipper and other hardware follow the outer layer's eye even
          // though they deliberately have no fabric dye channel.
          const layer = channel ?? 'jacket'
          owners.set(material, layer)
          layers.push({ layer, material, visible: material.visible })
        }
      }
      return uses.get(channel)
    }
    node.material = Array.isArray(node.material) ? node.material.map(bind) : bind(node.material)
  })
  bindings.set(group, {slots, layers})
}

const tint = new Color()
export function applyOutfitColors(group, colors) {
  const slots = bindings.get(group)?.slots
  if (!slots) return
  for (const { channel, color, base } of slots) {
    const value = colors?.[channel]
    color.copy(base)
    // Color.set converts the picker sRGB value to linear, leaving the
    // texture, fabric relief and any transparent shells unchanged.
    if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value))
      color.multiply(tint.set(value))
  }
}

// Fitting reuses these materials on new, flattened meshes. Visibility belongs
// to the material use, not the source node, which may parent other layers.
export function applyOutfitVisibility(group, hiddenLayers = []) {
  const layers = bindings.get(group)?.layers
  if (!layers) return
  for (const {layer,material,visible} of layers)
    material.visible = visible && !hiddenLayers?.includes(layer)
}

// GLB primitives usually have one material. An OBJ may share positions across
// several material groups, so only pass faces owned by the requested layer to
// necklace fitting. The temporary index shares the live posed positions.
function contactMesh(node,layer) {
  let cached = contactMeshes.get(node)
  if (!cached) {
    cached = {}
    contactMeshes.set(node,cached)
  }
  if (!cached[layer]) {
    const {groups,index,attributes} = node.geometry
    const ids = []
    for (const {start,count,materialIndex} of groups) {
      const material = node.material[materialIndex]
      if (!material?.visible || owners.get(material) !== layer) continue
      for (let i=start; i<start+count; i++) ids.push(index ? index.getX(i) : i)
    }
    if (!ids.length) return
    const geo = new BufferGeometry()
    geo.setAttribute('position',attributes.position)
    geo.setIndex(ids)
    cached[layer] = new Mesh(geo,node.material)
  }
  cached[layer].matrixWorld.copy(node.matrixWorld)
  return cached[layer]
}

// Traverse only the displayed geometry. The hidden source of a fitted Top
// stays in the group to preserve its original mesh and authored pose data.
export function collectTopSurfaces(group, surfaces) {
  group.updateWorldMatrix(true, true)
  group.traverseVisible(node => {
    if (!node.isMesh) return
    const materials = [node.material].flat().filter(m=>m.visible)
    for (const layer of new Set(materials.map(m=>owners.get(m)).filter(Boolean))) {
      const mesh = Array.isArray(node.material) ? contactMesh(node,layer) : node
      if (mesh) surfaces[layer].push(mesh)
    }
  })
}
