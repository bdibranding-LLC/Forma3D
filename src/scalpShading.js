import * as THREE from 'three'
import { addNodeEdit, copyNodeEdits } from './nodeEdits.js'

// The shortest cuts can contain 100,000+ fibers in Blender. A small 3D
// density field keeps their attachment area shaded between sampled strands.
// This is a viewer-only change. No skin vertices or source colors are edited.
export function scalpShading(head, dye, headToGroom) {
  const resolution = 64
  const mask = new Uint8Array(resolution ** 3)
  const field = new Float32Array(mask.length)
  const texture = new THREE.Data3DTexture(mask, resolution, resolution, resolution)
  texture.format = THREE.RedFormat
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  const original = head.material, shaded = original.clone()
  shaded.customProgramCacheKey = () => original.customProgramCacheKey()+'-scalp'
  // The same shading for WebGPU. Keep the numbers in step with the shader below.
  copyNodeEdits(original, shaded)
  addNodeEdit(shaded, {
    stage: 'color',
    color(t, rgb, shared) {
      const point = t.uniform(headToGroom).mul(t.vec4(t.attribute('scalpPosition', 'vec3'), 1)).xyz
        .sub(t.vec3(-.128, 1.536, -.128)).div(.256).toVarying()
      const fleck = t.dot(point.mul(480).floor(), t.vec3(3.71, 18.4, 56.8)).sin().mul(9186.4).fract()
      shared.density = t.smoothstep(.055, .98, t.texture3D(texture, point).r.add(fleck.sub(.5).mul(.32)))
      const rootTint = t.uniform(dye.rootTint.value).mul(fleck.mul(.76).add(.62))
      return t.mix(rgb, rootTint, shared.density.mul(fleck.mul(.15).add(.85)))
    },
    roughness: (t, value, shared) => t.mix(value, .96, shared.density),
  })
  shaded.onBeforeCompile = (shader,renderer) => {
    original.onBeforeCompile(shader,renderer)
    shader.uniforms.hairDensity = { value: texture }
    shader.uniforms.hairRootTint = dye.rootTint
    shader.uniforms.headToGroom = { value: headToGroom }
    shader.vertexShader = 'attribute vec3 scalpPosition;\nuniform mat4 headToGroom;\nvarying vec3 vScalp;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvScalp = ((headToGroom * vec4(scalpPosition, 1.)).xyz - vec3(-.128,1.536,-.128)) / .256;')
    shader.fragmentShader = 'uniform highp sampler3D hairDensity;\nuniform vec3 hairRootTint;\nvarying vec3 vScalp;\n' +
      shader.fragmentShader.replace('#include <color_fragment>', `
        #include <color_fragment>
        float fleck = fract(sin(dot(floor(vScalp * 480.), vec3(3.71, 18.4, 56.8))) * 9186.4);
        float density = smoothstep(.055, .98, texture(hairDensity, vScalp).r + .32 * (fleck - .5));
        vec3 rootTint = hairRootTint * (.62 + fleck * .76);
        diffuseColor.rgb = mix(diffuseColor.rgb, rootTint, density * (.85 + .15 * fleck));
      `).replace('#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .96, density);')
  }
  return {
    head,
    apply(roots, offsets, strands) {
      if (!roots) { head.material = original; return }
      field.fill(0)
      // Use the same uniform sample as the original undercoat, but move
      // each sampled root by its actual per-strand displacement.
      const stride = strands ? Math.ceil(strands / 10000) : 1
      for (let i = 0, j = 0; i < roots.length; i += 3 * stride, j += 4 * stride) {
        const x = (roots[i] + (offsets?.[j] ?? 0) + .128) * 250 - .5
        const y = (roots[i+1] + (offsets?.[j+1] ?? 0) - 1.536) * 250 - .5
        const z = (roots[i+2] + (offsets?.[j+2] ?? 0) + .128) * 250 - .5
        // Narrow falloff at the forehead. Restore the broader shadow near
        // the temples, where the short cuts have sparse combed-back roots.
        const temple = THREE.MathUtils.smoothstep(Math.abs(x-30.25), 8, 15)
        const radiusSquared = 3.15 + 4.55*temple
        for (let c = Math.max(0, Math.ceil(z-3)); c <= Math.min(63,z+3); c++) {
          for (let b = Math.max(0, Math.ceil(y-3)); b <= Math.min(63,y+3); b++) {
            const dyz = (c-z)**2 + (b-y)**2
            for (let a = Math.max(0, Math.ceil(x-3)); a <= Math.min(63,x+3); a++) {
              const w = 1 - ((a-x)**2 + dyz) / radiusSquared
              if (w > 0) field[a + 64*b + 4096*c] += w*w
            }
          }
        }
      }
      for (let i = 0; i < field.length; i++) mask[i] = Math.round(255 * (1 - Math.exp(-field[i] * 1.25)))
      texture.needsUpdate = true
      head.material = shaded
    },
    dispose() {
      head.material = original
      texture.dispose()
      shaded.dispose()
    },
  }
}
