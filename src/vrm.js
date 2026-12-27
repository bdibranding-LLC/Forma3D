import { Matrix4, Quaternion, Vector3 } from 'three'
import { readGLB } from './expandGLB.js'

// A VRM file is a GLB with an avatar description added. Reading one keeps
// the model as it is. Writing one adds the description to a rigged body.
const pad = n => n + 3 & ~3

export function writeGLB(json, bin) {
  const text = new TextEncoder().encode(JSON.stringify(json))
  const body = bin?.length ? pad(bin.length) : 0
  const total = 20 + pad(text.length) + (body ? 8 + body : 0)
  const out = new Uint8Array(total), view = new DataView(out.buffer)
  view.setUint32(0, 0x46546c67, true); view.setUint32(4, 2, true); view.setUint32(8, total, true)
  view.setUint32(12, pad(text.length), true); view.setUint32(16, 0x4e4f534a, true)
  out.fill(0x20, 20, 20 + pad(text.length)); out.set(text, 20)
  if (body) {
    const at = 20 + pad(text.length)
    view.setUint32(at, body, true); view.setUint32(at + 4, 0x004e4942, true)
    out.set(bin, at + 8)
  }
  return out
}

export function vrmVersion(json) {
  return json.extensions?.VRMC_vrm ? 1 : json.extensions?.VRM ? 0 : null
}

// VRM 0 avatars face away from the viewer. Turn them to face forward, the
// way VRM 1 avatars and every other model in the editor already do.
export function vrmToGLB(input) {
  const { json, bin } = readGLB(input)
  if (!json.meshes?.length) throw Error('This VRM file has no model in it.')
  if (vrmVersion(json) !== 0) return input instanceof Uint8Array ? input : new Uint8Array(input)
  const scene = json.scenes?.[json.scene ?? 0]
  if (!scene?.nodes?.length) return input instanceof Uint8Array ? input : new Uint8Array(input)
  json.nodes.push({ name: 'Avatar', rotation: [0, 1, 0, 0], children: scene.nodes })
  scene.nodes = [json.nodes.length - 1]
  return writeGLB(json, bin)
}

const required = ['hips', 'spine', 'head', ...['Left', 'Right'].flatMap(side =>
  ['UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot'].map(part => side.toLowerCase() + part))]
const optional = ['chest', 'upperChest', 'neck', 'leftShoulder', 'rightShoulder', 'leftToes', 'rightToes']
// Names other tools give the same bones.
const aliases = {
  spine1: 'chest', spine2: 'upperChest',
  ...Object.fromEntries(['left', 'right'].flatMap(side => [
    [side + 'arm', side + 'UpperArm'], [side + 'forearm', side + 'LowerArm'],
    [side + 'upleg', side + 'UpperLeg'], [side + 'leg', side + 'LowerLeg'], [side + 'toebase', side + 'Toes']
  ]))
}
const known = Object.fromEntries([...required, ...optional].map(name => [name.toLowerCase(), name]))

export function humanBones(json) {
  const joints = new Set((json.skins ?? []).flatMap(skin => skin.joints ?? []))
  const bones = {}
  for (const index of joints) {
    const key = String(json.nodes[index]?.name ?? '').replace(/^mixamorig:?/i, '').replace(/[^a-z0-9]/gi, '').toLowerCase()
    const bone = known[key] ?? aliases[key]
    if (bone && !(bone in bones)) bones[bone] = { node: index }
  }
  if (bones.upperChest && !bones.chest) { bones.chest = bones.upperChest; delete bones.upperChest }
  return bones
}

export function missingBones(json) {
  const bones = humanBones(json)
  return required.filter(name => !bones[name])
}

// VRM expects the avatar to rest with its arms straight out to the sides.
// Only the resting angles of the arm bones change; the surface and its
// weights stay as they are, so the arms follow the bones to the new pose.
export function restInTPose(json, bones = humanBones(json)) {
  const nodes = json.nodes, parent = new Map()
  nodes.forEach((node, i) => node.children?.forEach(child => parent.set(child, i)))
  const local = i => {
    const n = nodes[i]
    return n.matrix ? new Matrix4().fromArray(n.matrix) : new Matrix4().compose(
      new Vector3(...(n.translation ?? [0, 0, 0])), new Quaternion(...(n.rotation ?? [0, 0, 0, 1])), new Vector3(...(n.scale ?? [1, 1, 1])))
  }
  const world = i => i === undefined ? new Matrix4() : world(parent.get(i)).multiply(local(i))
  const place = i => new Vector3().setFromMatrixPosition(world(i))
  const turn = m => new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m))
  for (const [side, x] of [['left', 1], ['right', -1]]) {
    for (const [from, to] of [['UpperArm', 'LowerArm'], ['LowerArm', 'Hand']]) {
      const bone = bones[side + from]?.node, child = bones[side + to]?.node
      if (bone === undefined || child === undefined) continue
      if (nodes[bone].matrix) {
        // Some files store a bone as one matrix. Split it so its angle can change.
        const t = new Vector3(), r = new Quaternion(), k = new Vector3()
        local(bone).decompose(t, r, k)
        delete nodes[bone].matrix
        Object.assign(nodes[bone], { translation: t.toArray(), rotation: r.toArray(), scale: k.toArray() })
      }
      const along = place(child).sub(place(bone))
      if (along.lengthSq() < 1e-10) continue
      const swing = new Quaternion().setFromUnitVectors(along.normalize(), new Vector3(x, 0, 0))
      const above = turn(world(parent.get(bone)))
      const rest = above.clone().invert().multiply(swing).multiply(above).multiply(new Quaternion(...(nodes[bone].rotation ?? [0, 0, 0, 1])))
      nodes[bone].rotation = rest.normalize().toArray()
    }
  }
  return json
}

// Adds a VRM 1.0 avatar description to a rigged GLB. Movement is left out:
// a VRM file holds the avatar, and the program that opens it supplies motion.
export function glbToVRM(input, { name, author }) {
  const { json, bin } = readGLB(input)
  name = String(name ?? '').trim().slice(0, 80); author = String(author ?? '').trim().slice(0, 80)
  if (!name || !author) throw Error('Enter an avatar name and an author.')
  if (missingBones(json).length) throw Error('This body needs a full skeleton: hips, spine, head, arms and legs.')
  delete json.animations
  restInTPose(json)
  json.extensionsUsed = [...new Set([...(json.extensionsUsed ?? []), 'VRMC_vrm'])]
  json.extensions = {
    ...json.extensions,
    VRMC_vrm: {
      specVersion: '1.0',
      meta: { name, authors: [author], licenseUrl: 'https://vrm.dev/licenses/1.0/' },
      humanoid: { humanBones: humanBones(json) }
    }
  }
  return writeGLB(json, bin)
}
