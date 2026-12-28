import * as THREE from 'three'
import { addNodeEdit, setNodeVersion } from './nodeEdits.js'
import { createPhotoEnvironment } from './photoEnvironment.js'

// Directions are expressed in camera space to match the softboxes in
// worker/still.py. Colors are linear. Intensities are irradiance at the model.
const profiles = {
  studio: {
    key: [[-1.32, 1.30, 1.45], [1, .86, .76], 3.52],
    fill: [[1.28, .40, 1.16], [.72, .84, 1], .94],
    rim: [[.60, 1.05, -1.16], [.68, .82, 1], 3.38],
    sky: [.18, .20, .23], floor: [.13, .106, .09],
    shadow: .78, softness: 3,
  },
  daylight: {
    key: [[-.92, 1.8, 1.24], [1, .95, .84], 3.62],
    fill: [[1.25, .28, 1.45], [.80, .90, 1], 1.36],
    rim: [[.26, 1.45, -1.55], [.86, .94, 1], 3.14],
    sky: [.38, .47, .55], floor: [.22, .21, .19],
    shadow: .71, softness: 4,
  },
  dramatic: {
    key: [[-1.52, .92, .86], [1, .61, .38], 4.85],
    fill: [[.68, .08, 1.55], [.48, .68, 1], .73],
    rim: [[1.16, .65, -.79], [.26, .55, 1], 4.2],
    sky: [.105, .13, .19], floor: [.10, .078, .075],
    shadow: .90, softness: 2.6,
  },
  photo: {
    key: [[-1.5, 1.65, 1.15], [1, .90, .81], 3.55],
    fill: [[1.35, .32, 1.55], [.74, .84, 1], .82],
    rim: [[1.4, .4, -1.08], [.66, .81, 1], 2.1],
    // Include the softbox bounce here for custom hair shaders and fallback
    // GPUs. Standard materials get that contribution from the HDR map.
    sky: [.37, .378, .394], floor: [.16, .138, .124],
    shadow: .86, softness: 3.5,
  },
}
const lobes = ['key', 'fill', 'rim']

// Keep vectors and uniforms alive across preset changes and async groom loads.
export function lightUniforms() {
  const u = {
    skyLight: { value: new THREE.Color() },
    groundLight: { value: new THREE.Color() },
  }
  for (const id of lobes) {
    u[id + 'Direction'] = { value: new THREE.Vector3() }
    u[id + 'Light'] = { value: new THREE.Color() }
  }
  setUniforms(u, profiles.studio)
  return u
}

function setUniforms(u, profile) {
  for (const id of lobes) {
    const [position, rgb, strength] = profile[id]
    u[id + 'Direction'].value.fromArray(position).normalize()
    u[id + 'Light'].value.fromArray(rgb).multiplyScalar(strength / Math.PI)
  }
  u.skyLight.value.fromArray(profile.sky)
  u.groundLight.value.fromArray(profile.floor)
}

// Supplement the small corneal specular reflection with the angular extent
// of the two softboxes. It follows the view and the actual eye normal.
function cornea(material, uniforms) {
  material.roughness = .31
  // The same two reflections for WebGPU. Keep the numbers in step with the shader below.
  addNodeEdit(material, { stage: 'map', light(t, lit) {
    const ray = t.reflect(t.positionViewDirection.negate(), t.normalView)
    const keySpot = t.smoothstep(.965, .989, t.dot(ray, t.uniform(uniforms.keyDirection.value)))
    const fillSpot = t.smoothstep(.954, .99, t.dot(ray, t.uniform(uniforms.fillDirection.value)))
    return lit.add(t.uniform(uniforms.keyLight.value).mul(keySpot).mul(.58))
      .add(t.uniform(uniforms.fillLight.value).mul(fillSpot).mul(.28))
  } })
  material.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, uniforms)
    shader.fragmentShader = `
      uniform vec3 keyDirection, keyLight, fillDirection, fillLight;
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec3 ray = reflect(-normalize(vViewPosition), normal);
      float keySpot = smoothstep(.965, .989, dot(ray, keyDirection));
      float fillSpot = smoothstep(.954, .99, dot(ray, fillDirection));
      outgoingLight += .58 * keyLight * keySpot + .28 * fillLight * fillSpot;
      #include <opaque_fragment>
    `)
  }
}

function cloth(original) {
  const material = new THREE.MeshPhysicalMaterial()
  THREE.MeshStandardMaterial.prototype.copy.call(material, original)
  material.defines.PHYSICAL = ''
  material.sheen = .025
  material.sheenRoughness = .78
  material.sheenColor.setRGB(.52, .57, .6)
  return material
}

// Only tune Forma's known studio materials. Names from user GLBs are not
// reliable identifiers, and imported materials must retain their own maps.
// `nodes` is the eyeNodes.js module when the view is drawn with WebGPU.
export function prepareLighting(root, studio, uniforms, beardDye=null, nodes=null) {
  const clothBySource = new Map(), eyes = new Map()
  function setup(material) {
    if (!material?.isMeshStandardMaterial || !studio) return material
    if (/^Eye_[LR]$/.test(material.name)) {
      if (!nodes) cornea(material, uniforms)
      else {
        if (!eyes.has(material)) eyes.set(material, nodes.eyeMaterial(material, uniforms))
        return eyes.get(material)
      }
    }
    // The preview's single shadow map can't resolve the occlusion between
    // individual cheek and chin fibers that Cycles sees.
    if (material.name === 'BeardUndercoat') material.color.setRGB(.46, .42, .4)
    if (material.name === 'Beard') {
      // Match the exported material's soft shoulder on pale scan patches.
      // Preserve hue, the underlying facial occlusion and the darker whiskers.
      addNodeEdit(material, { stage: 'color', color: (t, rgb) =>
        rgb.div(t.max(1, t.dot(rgb, t.vec3(.2126,.7152,.0722)).mul(1.25).add(.825))) })
      material.onBeforeCompile = shader => {
        shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          float luma = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
          diffuseColor.rgb /= max(1., .825 + 1.25*luma);
        `)
      }
    }
    if (beardDye && (material.name === 'Beard' || material.name === 'BeardUndercoat')) {
      const previous=material.onBeforeCompile
      const key=material.customProgramCacheKey()
      addNodeEdit(material,{stage:'dye',color(t,rgb){
        const dyed=t.uniform(beardDye.hairDye.value).mul(t.max(t.dot(rgb,t.vec3(.2126,.7152,.0722)),.0001).div(.13).pow(.4).clamp(.4,1.7))
        return t.mix(rgb,dyed,t.reference('value','bool',beardDye.hasHairDye).toFloat())
      }})
      material.onBeforeCompile=function(shader,renderer){
        previous.call(this,shader,renderer)
        shader.uniforms.hasFacialDye=beardDye.hasHairDye
        shader.uniforms.facialDye=beardDye.hairDye
        shader.fragmentShader='uniform bool hasFacialDye;\nuniform vec3 facialDye;\n'+
          shader.fragmentShader.replace('#include <alphamap_fragment>', `
            #include <alphamap_fragment>
            if(hasFacialDye){
              float yHair=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
              diffuseColor.rgb=facialDye*clamp(pow(max(yHair,.0001)/.13,.4),.4,1.7);
            }
          `)
      }
      material.customProgramCacheKey=()=>key+'-facial-dye'
    }
    if (/^(Head|Arms|Eyelids|Torso)$/.test(material.name) && !material.roughnessMap)
      material.roughness = .56
    if (/^(Shirt|ShirtTrim|ShirtThread|Trousers)$/.test(material.name) && !material.isMeshPhysicalMaterial) {
      if (!clothBySource.has(material)) clothBySource.set(material, cloth(material))
      return clothBySource.get(material)
    }
    return material
  }
  root.traverse(node => {
    if (!node.isMesh) return
    node.material = Array.isArray(node.material) ? node.material.map(setup) : setup(node.material)
    node.castShadow = [node.material].flat().some(m => !m.transparent || m.alphaTest > 0 || m.opacity >= .95)
    node.receiveShadow = !node.material?.isShaderMaterial
  })
  for (const original of [...clothBySource.keys(), ...eyes.keys()]) original.dispose()
}

// Transparent shadow receiver anchored to the studio shoes. No horizon or
// extra mesh enters the model bounds, selection or camera calculations.
function contactPlane() {
  const feet = [new THREE.Vector2(), new THREE.Vector2()]
  const material = new THREE.ShadowMaterial({ opacity: .34, depthWrite: false })
  material.onBeforeCompile = shader => {
    shader.uniforms.soles = { value: feet }
    shader.vertexShader = 'varying vec2 ground;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\nground = vec2(position.x, -position.y);')
    shader.fragmentShader = `
      varying vec2 ground;
      uniform vec2 soles[2];
    ` + shader.fragmentShader.replace('#include <tonemapping_fragment>', `
      // Indirect light is occluded most strongly directly below each sole.
      float contact = 0.;
      for (int i=0;i<2;i++) {
        vec2 delta = (ground - soles[i]) / vec2(.095, .155);
        contact += exp(-dot(delta,delta));
      }
      gl_FragColor.a = max(gl_FragColor.a, .86 * contact)
        * (1.-smoothstep(.35, 1., length(ground)));
      #include <tonemapping_fragment>
    `)
  }
  // The same floor for WebGPU. Keep the numbers in step with the shader above.
  setNodeVersion(material, { build({ t, ShadowNodeMaterial }) {
    const node = new ShadowNodeMaterial()
    node.copy(material)
    const ground = t.varying(t.vec2(t.positionGeometry.x, t.positionGeometry.y.negate()))
    const soles = t.uniformArray(feet)
    let contact = t.float(0)
    for (let i = 0; i < 2; i++) {
      const delta = ground.sub(soles.element(i)).div(t.vec2(.095, .155))
      contact = contact.add(t.exp(t.dot(delta, delta).negate()))
    }
    const alpha = t.max(t.output.a, contact.mul(.86)).mul(t.float(1).sub(t.smoothstep(.35, 1, ground.length())))
    node.outputNode = t.vec4(t.output.rgb, alpha)
    return node
  } })
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material)
  plane.rotation.x = -Math.PI / 2
  plane.visible = false
  plane.receiveShadow = true
  function position(root) {
    plane.visible = false
    if (!root) return
    const shoes = [root.getObjectByName('Shoe_L'), root.getObjectByName('Shoe_R')]
    if (!shoes.every(Boolean)) return
    const boxes = shoes.map(shoe => new THREE.Box3().setFromObject(shoe))
    const bounds = boxes[0].clone().union(boxes[1])
    bounds.getCenter(plane.position)
    plane.position.y = bounds.min.y - .001
    boxes.forEach((box, i) => {
      const center = box.getCenter(new THREE.Vector3()).sub(plane.position)
      feet[i].set(center.x, center.z)
    })
    plane.visible = true
  }
  return { plane, position, dispose() { plane.geometry.dispose(); material.dispose() } }
}

export function createStudioLighting(scene, renderer, shadows = true) {
  const uniforms = lightUniforms()
  const lamps = lobes.map(() => new THREE.DirectionalLight())
  const [key] = lamps
  const ambient = new THREE.HemisphereLight()
  const floor = contactPlane()
  scene.add(ambient, floor.plane)
  for (const light of lamps) scene.add(light, light.target)
  key.castShadow = shadows
  const shadow = key.shadow
  // Filtering moments ahead of the lighting pass avoids a dither pattern
  // across the thin shirt. Low-end GPUs can use hardware depth comparisons.
  // WebGPU always has float targets. It redraws a shadow map when the light
  // asks, so the renderer-wide request used with WebGL is passed on to it.
  const gpu = renderer.isWebGPURenderer === true
  const moments = gpu || renderer.extensions.has('EXT_color_buffer_float')
  shadow.mapSize.setScalar(Math.min(moments ? 1024 : 1536, gpu ? 4096 : renderer.capabilities.maxTextureSize))
  if (gpu) {
    shadow.autoUpdate = false
    Object.defineProperty(renderer.shadowMap, 'needsUpdate', {configurable: true, get: () => shadow.needsUpdate,
      set(value) { if (value) shadow.needsUpdate = true }})
  }
  shadow.blurSamples = 7
  shadow.bias = moments ? -.00028 : -.0006
  renderer.shadowMap.enabled = shadows
  renderer.shadowMap.type = moments ? THREE.VSMShadowMap : THREE.PCFShadowMap
  renderer.shadowMap.autoUpdate = false
  renderer.toneMapping = THREE.AgXToneMapping
  const orientation = new THREE.Quaternion()
  const bounds = new THREE.Box3()
  const sphere = new THREE.Sphere()
  let profile, dirty = true
  let placements
  const initialMap = scene.environment, initialIntensity = scene.environmentIntensity
  const initialRotation = scene.environmentRotation.clone()
  let photoMap

  function restoreEnvironment() {
    if (!photoMap || scene.environment !== photoMap) return
    scene.environment = initialMap
    scene.environmentIntensity = initialIntensity
    scene.environmentRotation.copy(initialRotation)
  }

  function configure(settings) {
    const ev = Number.isFinite(settings?.exposure) ? settings.exposure : 0
    renderer.toneMappingExposure = Math.pow(2, THREE.MathUtils.clamp(ev, -2, 2))
    const next = Object.hasOwn(profiles, settings?.preset) ? profiles[settings.preset] : profiles.studio
    if (profile === next) return
    profile = next
    setUniforms(uniforms, profile)
    ambient.color.copy(uniforms.skyLight.value)
    ambient.groundColor.copy(uniforms.groundLight.value)
    ambient.intensity = Math.PI
    if (profile === profiles.photo) {
      if (photoMap === undefined) photoMap = createPhotoEnvironment(renderer)
      if (photoMap) {
        scene.environment = photoMap
        scene.environmentIntensity = .70
        ambient.color.setRGB(.058, .068, .082)
        ambient.groundColor.setRGB(.09, .075, .064)
      }
    } else restoreEnvironment()
    lobes.forEach((id, i) => {
      const [, rgb, intensity] = profile[id]
      lamps[i].color.fromArray(rgb)
      lamps[i].intensity = intensity
    })
    dirty = true
  }

  // The scene editor gives each assembly a handle scoped to its placement.
  // Async loads, edits and pose changes then invalidate only that hierarchy.
  // Always merge the live roots so removed or hidden items leave no bounds.
  function placement(root, onInvalidate) {
    placements ??= new WeakMap()
    dirty = true
    return {uniforms, invalidate() {
      dirty = true
      onInvalidate?.()
      const cached = placements.get(root)
      if (cached) cached.dirty = true
    }}
  }
  function measure(models) {
    if (!placements) {
      models.updateMatrixWorld(true)
      bounds.setFromObject(models)
      return
    }
    bounds.makeEmpty()
    models.updateWorldMatrix(true, false)
    for (const root of models.children) {
      let cached = placements.get(root)
      if (!cached) {
        cached = {box:new THREE.Box3(), dirty:true}
        placements.set(root, cached)
      }
      if (cached.dirty) {
        // Update skin bind inverses before Box3 reads world matrices.
        root.updateMatrixWorld(true)
        cached.box.setFromObject(root)
        cached.dirty = false
      }
      bounds.union(cached.box)
    }
  }

  // Concentrate the same shadow budget on the visible part of the model
  // for portraits. Keep the full light depth so long hair can cast shadows.
  const center = new THREE.Vector3()
  let extent = 0
  function track(camera, models, focus = null) {
    if (dirty) {
      measure(models)
      if (bounds.isEmpty()) return
      bounds.getBoundingSphere(sphere)
      sphere.radius = Math.max(.0001, sphere.radius * 1.045)
    }
    const halfHeight = !focus ? Infinity : camera.isOrthographicCamera ?
      (camera.top - camera.bottom) / (2 * camera.zoom) :
      camera.position.distanceTo(focus) * Math.tan(THREE.MathUtils.degToRad(camera.getEffectiveFOV() / 2))
    const r = Math.min(sphere.radius, Math.max(.24, halfHeight * 1.25 + .085))
    const target = r < sphere.radius ? focus : sphere.center
    const resized = Math.abs(extent - r) > 1e-6
    if (!dirty && !resized && center.equals(target) && orientation.equals(camera.quaternion)) return
    center.copy(target)
    if (dirty || resized) {
      extent = r
      const magnification = Math.min(2.5, sphere.radius / r)
      shadow.radius = (moments ? profile.softness : 1) * Math.sqrt(magnification)
      shadow.intensity = profile.shadow / Math.sqrt(magnification)
      Object.assign(shadow.camera, { left: -r, right: r, top: r, bottom: -r,
        near: .5 * sphere.radius, far: 3.5 * sphere.radius })
      shadow.camera.updateProjectionMatrix()
      // Depth precision still spans the whole model, even on a tight crop.
      shadow.normalBias = sphere.radius * (moments ? .0013 : .004) / (profile === profiles.photo ? magnification : 1)
      shadow.bias = (moments ? -.00028 : -.0006) * magnification
      dirty = false
    }
    orientation.copy(camera.quaternion)
    if (photoMap && scene.environment === photoMap) scene.environmentRotation.setFromQuaternion(orientation)
    lobes.forEach((id, i) => {
      lamps[i].target.position.copy(center)
      lamps[i].position.copy(uniforms[id + 'Direction'].value)
        .applyQuaternion(orientation).multiplyScalar(2*sphere.radius).add(center)
    })
    renderer.shadowMap.needsUpdate = shadows
  }

  configure()
  let studioRoot = null
  return { uniforms, configure, track, placement,
    setStudio(root) {
      studioRoot = root
      if (shadows) floor.position(root)
    },
    // The key light changes with the renderer switch, which makes every lit
    // material pick the change up on its next draw. The weather sun reads
    // the renderer switch. Nothing reloads.
    setShadows(value) {
      if (value === shadows) return
      shadows = value
      renderer.shadowMap.enabled = value
      key.castShadow = value
      floor.position(value ? studioRoot : null)
      if (!value) shadow.dispose()
      dirty = true
    },
    invalidate() {
      dirty = true
      if (placements) placements = new WeakMap()
    }, dispose() {
      restoreEnvironment()
      photoMap?.dispose()
      scene.remove(ambient, floor.plane)
      for (const light of lamps) scene.remove(light, light.target)
      shadow.dispose()
      floor.dispose()
    } }
}

export function snapshotCamera(camera, target, width, height) {
  if (!width || !height || !camera?.isPerspectiveCamera) return null
  return { position: camera.position.toArray(), quaternion: camera.quaternion.toArray(),
    target: target.toArray(), width, height, fov: camera.getEffectiveFOV() }
}
