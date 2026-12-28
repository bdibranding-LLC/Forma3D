import { Color, Vector4 } from 'three'
import { addNodeEdit } from './nodeEdits.js'

// Both v48 eye maps are centred and circular in UV space. Keep this transfer
// in sync with worker/iris_color.py. Work in scene-linear colour before the
// corneal lighting pass so the key and fill reflections stay independent.
const tints = new WeakMap()
const recolor = `
  #include <map_fragment>
  if (formaIrisTint.a > 0.0) {
    float radial = distance(vMapUv, vec2(.5));
    float lightness = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
    float irisMask = smoothstep(.061, .076, radial)
                   * (1. - smoothstep(.217, .239, radial))
                   * (1. - smoothstep(.32, .60, lightness));
    vec3 fibers = formaIrisTint.rgb * (lightness / .115);
    diffuseColor.rgb = mix(diffuseColor.rgb, fibers, .92 * irisMask);
  }
`

function bindIris(material) {
  const tint = { value: new Vector4(0, 0, 0, 0) }
  // The same tint for WebGPU. Keep the numbers in step with the shader above.
  addNodeEdit(material, { stage: 'map', color(t, rgb) {
    const value = t.uniform(tint.value)
    const radial = t.distance(t.uv(), t.vec2(.5))
    const lightness = t.dot(rgb, t.vec3(.2126, .7152, .0722))
    const mask = t.smoothstep(.061, .076, radial)
      .mul(t.float(1).sub(t.smoothstep(.217, .239, radial)))
      .mul(t.float(1).sub(t.smoothstep(.32, .60, lightness)))
    return t.mix(rgb, value.xyz.mul(lightness.div(.115)), mask.mul(.92).mul(value.w))
  } })
  const cornea = material.onBeforeCompile
  const key = material.customProgramCacheKey()
  material.onBeforeCompile = function(shader, renderer) {
    cornea.call(this, shader, renderer)
    shader.uniforms.formaIrisTint = tint
    shader.fragmentShader = 'uniform vec4 formaIrisTint;\n' +
      shader.fragmentShader.replace('#include <map_fragment>', recolor)
  }
  material.customProgramCacheKey = () => key + '|forma-iris-v1'
  material.needsUpdate = true
  tints.set(material, tint)
  return tint
}

export function applyIrisColor(group, hex) {
  if (hex != null && (typeof hex !== 'string' || !/^#[0-9a-f]{6}$/i.test(hex))) {
    throw new Error('Choose a valid eye color.')
  }
  const color = hex ? new Color(hex) : null
  if (color) {
    const y = color.r*.2126 + color.g*.7152 + color.b*.0722
    if (y > .28) color.multiplyScalar(.28 / y)
  }
  for (const name of ['Eye_L', 'Eye_R']) {
    const material = group.getObjectByName(name)?.material
    if (!(material?.isMeshStandardMaterial || material?.isMeshStandardNodeMaterial) || !material.map || material.name !== name) continue
    if (!color) {
      const tint = material.formaIrisTint ?? tints.get(material)
      if (tint) tint.value.w = 0
    } else {
      // A WebGPU eye (eyeNodes.js) carries its own tint value.
      const tint = material.formaIrisTint ?? tints.get(material) ?? bindIris(material)
      tint.value.set(color.r, color.g, color.b, 1)
    }
  }
}
