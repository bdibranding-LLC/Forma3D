import { addNodeEdit } from './nodeEdits.js'

// Reproduce the v31 Blender skin cleanup graph on the reference only.
// The material samples the original maps. The two mask channels are stored
// in the GLB, independently of Forma's editable head and groom materials.
export function prepareMeshyReference(group) {
  group.traverse(node => {
    if (!node.isMesh || node.material.name !== 'Head_Meshy') return
    if (!node.geometry.getAttribute('_skin_cleanup')) throw Error('Missing Meshy skin mask.')
    const material = node.material
    // The same cleanup for WebGPU. Keep the numbers in step with the shader below.
    addNodeEdit(material, {
      stage: 'map',
      color(t, src, shared) {
        const mask = t.attribute('_skin_cleanup', 'vec2')
        const warmth = src.r.sub(src.g).sub(.01).div(.055).clamp(0, 1)
        shared.tint = mask.x.mul(warmth).mul(src.r.sub(.18).div(.16).clamp(0, 1))
          .mul(src.g.sub(.09).div(.08).clamp(0, 1))
        const value = t.max(src.r, t.max(src.g, src.b))
        const skin = t.mix(src, t.vec3(value), mask.y.mul(.37))
        return t.mix(skin, t.vec3(.60382748, .30498734, .19120172), shared.tint)
      },
      normal: (t, mapped, surface, shared) => t.mix(mapped, surface, shared.tint.mul(.15)).normalize(),
    })
    material.onBeforeCompile = shader => {
      shader.vertexShader = `
        attribute vec2 _skin_cleanup;
        varying vec2 vSkinMask;
      ` + shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vSkinMask = _skin_cleanup;
      `)
      shader.fragmentShader = 'varying vec2 vSkinMask;\n' + shader.fragmentShader
        .replace('#include <map_fragment>', `
          #include <map_fragment>
          vec3 src = diffuseColor.rgb;
          float warmth = clamp((src.r - src.g - .01) / .055, 0., 1.);
          float tint = vSkinMask.r * warmth * clamp((src.r - .18) / .16, 0., 1.)
            * clamp((src.g - .09) / .08, 0., 1.);
          // HSV saturation 0.63 with the original hue and value.
          float value = max(src.r, max(src.g, src.b));
          vec3 skin = mix(src, vec3(value), .37 * vSkinMask.g);
          diffuseColor.rgb = mix(skin, vec3(.60382748, .30498734, .19120172), tint);
        `)
        .replace('#include <normal_fragment_maps>', `
          vec3 beforeMap = normal;
          #include <normal_fragment_maps>
          normal = normalize(mix(normal, beforeMap, .15 * tint));
        `)
    }
    material.needsUpdate = true
  })
}
