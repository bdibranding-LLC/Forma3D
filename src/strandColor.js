import { Color } from 'three'
import { addNodeEdit } from './nodeEdits.js'

export const isHair = key => /^hair:(?:[a-f0-9]{16}|studio-[1-4])$/.test(key)

// One set of uniforms per viewer. Loaded meshes and late arrivals share them.
// The source vertex colors remain intact, including their root-to-tip falloff.
export function createHairDye() {
  const hasHairDye = { value: false }
  const hairDye = { value: new Color() }
  const originalRoot = new Color(.035, .017, .009)
  const rootTint = { value: originalRoot.clone() }
  return {
    rootTint,
    hasHairDye,
    hairDye,
    set(hex) {
      hasHairDye.value = typeof hex === 'string' && /^#[a-f0-9]{6}$/i.test(hex)
      if (hasHairDye.value) {
        hairDye.value.set(hex) // CSS sRGB to the viewer's linear working space
        rootTint.value.copy(hairDye.value).multiplyScalar(.54)
      } else {
        rootTint.value.copy(originalRoot)
      }
    },
    attach(key, mesh) {
      if (!mesh.isMesh) return
      // Match the trusted loader key as well as the mesh name. An imported GLB
      // can name a mesh Hair_1 or Head and must keep its own materials.
      const catalog = isHair(key) && mesh.name === key
      const studio = key === 'brandon' && /^Hair_[1-4]$/.test(mesh.name)
      if (!catalog && !studio) return
      // Median original luminance measured in each ribbon export. The short
      // quick pick has an intentionally much darker starting pigment.
      const fiberBase = { value: catalog ? .038 : mesh.name === 'Hair_4' ? .013 : .033 }
      // The same dye for WebGPU. Keep the numbers in step with the shader below.
      addNodeEdit(mesh.material, { stage: 'color', color(t, rgb) {
        const variation = t.dot(rgb, t.vec3(.2126,.7152,.0722)).div(fiberBase.value).pow(.60).clamp(.32, 2.1)
        const dyed = t.uniform(hairDye.value).mul(variation).clamp(0, 1)
        return t.mix(rgb, dyed, t.reference('value', 'bool', hasHairDye).toFloat())
      } })
      mesh.material.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, { hasHairDye, hairDye, fiberBase })
        shader.fragmentShader = `
          uniform bool hasHairDye;
          uniform vec3 hairDye;
          uniform float fiberBase;
        ` + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          if (hasHairDye) {
            float fiberLuma = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
            float variation = clamp(pow(fiberLuma / fiberBase, .60), .32, 2.1);
            diffuseColor.rgb = clamp(hairDye * variation, 0., 1.);
          }
        `)
      }
    },
  }
}
