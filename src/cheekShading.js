import { BufferAttribute, MathUtils, Vector3 } from 'three'
import { addNodeEdit } from './nodeEdits.js'

// On the verified Brandon preview two slivers at the jaw have downward
// normals. Higher up, two different skin bakes meet at the cheek.
// Feather across those islands in rest space, before live sculpt captures
// its basis. Positions, UVs and vertex colors stay exactly as loaded.
const smooth = MathUtils.smoothstep
function cheekWeight(x, y, z) {
  const across = smooth(x, 22, 34) * (1 - smooth(x, 58, 68))
  const seam = 1585 + .64 * (x - 34)
  const vertical = smooth(y, seam - 14, seam - 3) * (1 - smooth(y, 1616, 1634))
  return across * vertical * smooth(z, 60, 77)
}

function smoothCheeks(geometry) {
  const { position, normal, tangent } = geometry.attributes
  const sum = new Vector3(), t = new Vector3()
  function setNormal(i, direction) {
    normal.setXYZ(i, direction.x, direction.y, direction.z)
    if (tangent) {
      t.fromBufferAttribute(tangent, i).projectOnPlane(direction).normalize()
      tangent.setXYZ(i, t.x, t.y, t.z)
    }
  }

  // The two jaw midpoints fall within 33 microns of the opposite atlas
  // edge. Match its interpolated normal. As in lowerLip.js the verified
  // previews share triangle order, but their vertex numbers differ.
  for (const corner of [12230, 12317]) {
    const a = geometry.index.getX(corner - 2), b = geometry.index.getX(corner - 1)
    const i = geometry.index.getX(corner)
    sum.fromBufferAttribute(position, a).lerp(t.fromBufferAttribute(position, b), .5)
    if (sum.distanceTo(t.fromBufferAttribute(position, i)) > .00005) continue
    sum.fromBufferAttribute(normal, a).add(t.fromBufferAttribute(normal, b)).normalize()
    setNormal(i, sum)
  }

  const mask = new Float32Array(position.count)
  const samples = []
  for (let i = 0; i < position.count; ++i) {
    const x = Math.abs(position.getX(i)) * 1000
    const y = position.getY(i) * 1000, z = position.getZ(i) * 1000
    if (x < 17 || y < 1555 || y > 1640 || z < 50) continue
    const p = new Vector3().fromBufferAttribute(position, i).multiplyScalar(1000)
    const n = new Vector3().fromBufferAttribute(normal, i)
    mask[i] = cheekWeight(x, y, z)
    samples.push({ i, p, n })
  }

  // A spatial neighborhood handles UV splits and the long triangles in
  // the scan. Sweep a 12 mm window over the original directions.
  samples.sort((a, b) => a.p.x - b.p.x)
  let start = 0
  for (const { i, p, n } of samples) {
    if (!mask[i]) continue
    while (samples[start].p.x < p.x - 12) start++
    sum.setScalar(0)
    for (let j = start; j < samples.length && samples[j].p.x <= p.x + 12; j++) {
      const sample = samples[j]
      const d2 = p.distanceToSquared(sample.p)
      if (d2 >= 144) continue
      sum.addScaledVector(sample.n, (1 - d2 / 144) ** 2)
    }
    if (!sum.lengthSq()) continue
    setNormal(i, sum.normalize().lerp(n, 1 - mask[i]).normalize())
  }
  geometry.setAttribute('cheekBlend', new BufferAttribute(mask, 1))
  normal.needsUpdate = true
  if (tangent) tangent.needsUpdate = true
}

export function prepareCheekShading(mesh) {
  if (!mesh || !['Head', 'BareHead'].includes(mesh.name) || mesh.geometry.hasAttribute('cheekBlend')) return
  smoothCheeks(mesh.geometry)
  const material = mesh.material
  // The same three changes for WebGPU. Keep the numbers in step with the shader below.
  const cheek = t => t.attribute('cheekBlend', 'float')
  addNodeEdit(material, {
    stage: 'map',
    color: (t, rgb) => t.mix(rgb, t.vec3(.47, .255, .20), cheek(t).mul(.62)),
    roughness: (t, value) => t.mix(value, .62, cheek(t).mul(.88)),
    normal: (t, mapped, surface) => t.mix(mapped, surface, cheek(t).mul(.92)).normalize(),
  })
  const original = material.onBeforeCompile, key = material.customProgramCacheKey()
  material.customProgramCacheKey = () => key + '-cheeks'
  material.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer)
    shader.vertexShader = 'attribute float cheekBlend; varying float vCheek;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvCheek = cheekBlend;')
    shader.fragmentShader = 'varying float vCheek;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', `
        #include <map_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.47, .255, .20), .62 * vCheek);
      `).replace('#include <roughnessmap_fragment>', `
        #include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, .62, .88 * vCheek);
      `).replace('#include <normal_fragment_maps>', `
        vec3 cheekNormal = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, cheekNormal, .92 * vCheek));
      `)
  }
}
