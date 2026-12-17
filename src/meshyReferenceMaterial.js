// Reproduce the v31 Blender skin cleanup graph on the reference only.
// The material samples the original maps. The two mask channels are stored
// in the GLB, independently of Forma's editable head and groom materials.
export function prepareMeshyReference(group) {
  group.traverse(node => {
    if (!node.isMesh || node.material.name !== 'Head_Meshy') return
    if (!node.geometry.getAttribute('_skin_cleanup')) throw Error('Missing Meshy skin mask.')
    const material = node.material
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
