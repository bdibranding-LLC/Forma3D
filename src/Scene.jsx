import {say} from './locale.js'
import {useText} from './preferences.jsx'
import { useLayoutEffect, useRef, useState } from 'react'
import { usePreferences } from './preferences.jsx'
import { assetURL } from './workspaceSession.js'
import { previewDiffusion } from './portraitDiffusion.js'
import { previewOptics } from './portraitOptics.js'
import { frameGate, viewportResolution } from './graphicsSettings.js'
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { cameraKeyHint, cameraKeys, pageText } from './cameraKeys.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js'
import { included, isFittedShoe, shoeOffset, garmentSlot, garmentOffset, isFittedGarment } from './model.js'
import { bindGarment, displayGarment } from './garmentPreview.js'
import {applyGarmentDesign,checkGarmentClipping} from './garmentDesign.js'
import { setFootwear } from './footwear.js'
import { bindOutfitMaterials, applyOutfitColors, applyOutfitVisibility, collectTopSurfaces } from './outfitMaterials.js'
import { buildNecklace, fitPendant, applyNecklaceFinish } from './necklaceMesh.js'
import { effectiveNecklace } from './wardrobe.js'
import { activePiercings,siteNames } from './piercings.js'
import { activeWristwear } from './wristwear.js'
import { createWristPreview, wristFrame, sleevePush } from './wristPreview.js'
import { activeRings } from './rings.js'
import { createRingPreview, ringFrame } from './ringPreview.js'
import { createPiercingPreview,piercingFrame,inspectPiercing } from './piercingPreview.js'
import { createHairDye, isHair } from './strandColor.js'
import { groomKey, loadGroom, loadBeard } from './denseGroom.js'
import { fitGroom } from './groomProportions.js'
import { computeOffsets, getHairline, isAdjusted } from './hairline.js'
import { fitHairline, hairlineProjector } from './hairlineCamera.js'
import { createStudioLighting, prepareLighting, snapshotCamera } from './studioLighting.js'
import { lightingFor } from './renderSettings.js'
import { bodyFile, displayPose } from './poses.js'
import { beardStyle, setBeardSurface, beardGuideCount } from './beardStyles.js'
import { facialHairColor, hasMustache } from './facialHair.js'
import { verifyHead, referencePath, supported } from './headLock.js'
import { lipMode, sculptFor } from './sculpt.js'
import { applySculpt } from './liveSculpt.js'
import { balanceNeck } from './neckBalance.js'
import { prepareCheekShading } from './cheekShading.js'
import { syncFaceHair } from './eyeGroom.js'
import { applySkinTone } from './skinTone.js'
import { fitLipSeal,fitLipFibers } from './lipSeal.js'
import { matchLowerLip } from './lowerLip.js'
import { fitCornerFibers } from './mouthCorners.js'
import { prepareMeshyReference } from './meshyReferenceMaterial.js'
import { frameHeight, faceFrame } from './compareMath.js'
import { walkPlayback } from './walkPlayback.js'
import { paintScan,scanDraft,watchScanDraft } from './scanPreview.js'
import { detailFocus,trackDetail } from './scanDetail.js'
import { rigOverlay } from './walkSkeleton.js'
import { bindMaterialIndices, createObjectPreview, objectDistance, objectResized, refitObjectCamera } from './objectPreview.js'
import { createSceneObjectPool, disposeModel } from './sceneObjects.js'
import { frameStats } from './frameStats.js'
import { createRenderer } from './gpuRenderer.js'
import { modelBytes } from './modelBytes.js'
import { sharedModel } from './sharedModel.js'
import ContextRecovery from './ContextRecovery.jsx'

export {disposeModel}
export const sceneObjectPool = () => createSceneObjectPool(loadModel, assetURL)

const STUDIO = 'brandon'
const ORIGINAL = 'meshy-original'
const gains = new Map([['Shirt', 1], ['ShirtTrim', .68], ['ShirtThread', 1.48]])
const radians = THREE.MathUtils.degToRad
const defaultFit = { position: [0, 0, 0], rotation: [0, 0, 0], scale: 1 }

// The library and main viewport share the same immutable reference surface.
let surfaceRequest
function loadScalp() {
  return surfaceRequest ??= fetch('/hair/scalp.json').then(async response => {
    if (!response.ok) throw new Error('Scalp unavailable')
    const s = await response.json()
    const { origin, azMin, azMax, polarMin, polarMax, stepsPerDegree: steps, radii } = s
    if (!Array.isArray(origin) || origin.length !== 3 || !origin.every(Number.isFinite) ||
      ![azMin, azMax, polarMin, polarMax, steps].every(Number.isFinite) ||
      azMin >= azMax || polarMin >= polarMax || steps <= 0 || !Array.isArray(radii) ||
      radii.length !== (1 + (azMax - azMin) * steps) * (1 + (polarMax - polarMin) * steps) ||
      !radii.every(r => Number.isFinite(r) && r > 0)) throw new Error('Invalid scalp')
    return s
  }).catch(error => {
    surfaceRequest = null
    throw error
  })
}

// Emergency lightweight fallback if the full-resolution file is unavailable.
function decodeHair(data, key) {
  const invalid = () => { throw new Error('The local hairstyle preview is damaged.') }
  if (data.byteLength < 36) invalid()
  const header = new DataView(data)
  const guides = header.getUint32(4, true), count = header.getUint32(8, true)
  if (header.getUint32(0) !== 0x46485231 || !guides || count < 2 * guides || count > 250000 ||
    data.byteLength !== 36 + 4 * guides + 7 * count) invalid()
  const [x, y, z, dx, dy, dz] = new Float32Array(data, 12, 6)
  const meta = new Uint8Array(data, 36, guides * 4)
  const coords = new Uint16Array(data, 36 + 4 * guides, count * 3)
  const widths = new Uint8Array(data, 36 + 4 * guides + 6 * count)
  const positions = new Float32Array(count * 6)
  const normals = new Float32Array(count * 6)
  const colors = new Uint8Array(count * 6)
  const Index = count * 2 <= 65536 ? Uint16Array : Uint32Array
  const indices = new Index((count - guides) * 6)
  const point = new THREE.Vector3(), tangent = new THREE.Vector3()
  const side = new THREE.Vector3(), lastSide = new THREE.Vector3()
  const radial = new THREE.Vector3(), normal = new THREE.Vector3()
  let p = 0, offset = 0
  for (let g = 0; g < guides * 4; g += 4) {
    const n = meta[g]
    if (n < 2 || p + n > count) invalid()
    for (let j = 0; j < n; ++j, ++p) {
      const a = p * 3, prev = j === 0 ? a : a - 3, next = j === n - 1 ? a : a + 3
      point.set(x + dx * coords[a], y + dy * coords[a+1], z + dz * coords[a+2])
      tangent.set(dx * (coords[next] - coords[prev]), dy * (coords[next+1] - coords[prev+1]),
        dz * (coords[next+2] - coords[prev+2]))
      if (tangent.lengthSq() < 1e-14) tangent.set(0, -1, 0)
      tangent.normalize()
      radial.set(point.x + .004, Math.max(point.y - 1.643, -.027), point.z + .006).normalize()
      side.crossVectors(tangent, radial)
      if (side.lengthSq() < 1e-6) {
        if (Math.abs(tangent.x) < .8) side.set(0, tangent.z, -tangent.y)
        else side.set(-tangent.z, 0, tangent.x)
      }
      side.normalize()
      if (j && side.dot(lastSide) < 0) side.negate()
      lastSide.copy(side)
      normal.crossVectors(side, tangent).normalize()
      const w = widths[p] * .000012
      const depth = .55 + .45 * Math.min(1, j * 4 / (n - 1))
      for (let k = 0; k < 2; ++k) {
        const at = p * 6 + k * 3, distance = k ? w : -w
        positions[at] = point.x + side.x * distance
        positions[at+1] = point.y + side.y * distance
        positions[at+2] = point.z + side.z * distance
        normal.toArray(normals, at)
        for (let c = 0; c < 3; ++c) colors[at+c] = Math.round(meta[g+c+1] * depth)
      }
      if (j < n - 1) {
        const v = p * 2
        indices[offset++] = v; indices[offset++] = v + 1; indices[offset++] = v + 2
        indices[offset++] = v + 1; indices[offset++] = v + 3; indices[offset++] = v + 2
      }
    }
  }
  if (p !== count || offset !== indices.length) invalid()
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
  geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3))
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3, true))
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .76,
  })
  const mesh = new THREE.Mesh(geometry, material)
  mesh.name = key
  // Keep the real root locations for a soft, hairstyle-specific undercoat.
  const roots = new Float32Array(guides * 3)
  for (let i = 0, v = 0; i < guides; i++) {
    for (let c = 0; c < 3; c++) roots[3*i+c] = (positions[v+c] + positions[v+c+3]) * .5
    v += meta[i*4] * 6
  }
  mesh.userData.roots = roots
  return mesh
}

// The shortest cuts can contain 100,000+ fibers in Blender. A small 3D
// density field keeps their attachment area shaded between sampled strands.
// This is a viewer-only change. No skin vertices or source colors are edited.
function scalpShading(head, dye, headToGroom) {
  const resolution = 64
  const mask = new Uint8Array(resolution ** 3)
  const field = new Float32Array(mask.length)
  const texture = new THREE.Data3DTexture(mask, resolution, resolution, resolution)
  texture.format = THREE.RedFormat
  texture.minFilter = texture.magFilter = THREE.LinearFilter
  const original = head.material, shaded = original.clone()
  shaded.customProgramCacheKey = () => original.customProgramCacheKey()+'-scalp'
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

export async function loadModel(key, signal, pose, lip='previous', onParser) {
  const relaxedLips=lip!=='previous',matched=lip==='matched'
  if (isHair(key)) {
    const response = await fetch('/hair/models/' + key.slice(5) + '.hair', { signal })
    if (!response.ok) throw new Error('The selected hairstyle could not be opened.')
    return decodeHair(await response.arrayBuffer(), key)
  }
  const url = key === ORIGINAL ? referencePath : key === STUDIO ? bodyFile(pose,relaxedLips,matched) : assetURL(key)
  const unopened = 'The mesh file could not be opened.'
  let root
  if (key.endsWith('.obj')) {
    const response = await fetch(url, { signal })
    if (!response.ok) throw new Error(unopened)
    root = new OBJLoader().parse(await response.text())
    root.traverse(node => {
      if (node.isMesh) {
        for (const material of [node.material].flat()) {
          material.side = THREE.DoubleSide
          if (!material.vertexColors) material.color.set(0xb3becb)
        }
      }
    })
  } else {
    const manager = new THREE.LoadingManager()
    manager.setURLModifier(uri => {
      if (!/^(blob:|data:)/i.test(uri)) throw new Error('Embed all textures and buffers inside the GLB.')
      return uri
    })
    // Shared with every other view that is loading the same file. Read only.
    const bytes = await modelBytes(url, { signal }).catch(error => {
      throw error.status ? new Error(unopened) : error
    })
    if (key === STUDIO || key === ORIGINAL) await verifyHead(bytes,key === ORIGINAL?'original':pose,relaxedLips,matched)
    signal.throwIfAborted()
    const parse = async () => {
      const result = await new GLTFLoader(manager).parseAsync(bytes, '')
      bindMaterialIndices(result.parser)
      return result
    }
    // The studio body is the same large file for every character in a scene.
    const model = key === STUDIO ? await sharedModel(bytes, parse) : await parse()
    signal.throwIfAborted()
    onParser?.(model.parser)
    root = model.scene
    previewDiffusion(root)
    previewOptics(root)
    root.animations = model.animations
    if (key === STUDIO) {
      const bare = model.scenes.find(scene => scene.name === 'BareLip')
      if (!bare?.getObjectByName('BareHead') || !bare.getObjectByName('BareMouth')) {
        for (const scene of model.scenes) disposeModel(scene)
        throw Error('This head preview is out of date. Refresh Forma3D to load both beard surfaces.')
      }
      root.add(bare)
    }
  }
  if (!root?.getObjectByProperty('isMesh', true)) {
    if (root) disposeModel(root)
    throw new Error('The file has no mesh to display.')
  }
  const group = new THREE.Group()
  group.add(root)
  if (key === STUDIO) {
    const meta = root.userData
    if (meta.pose !== pose || meta.hairMatrix?.length !== 16 || !meta.hairMatrix.every(Number.isFinite)) {
      disposeModel(root)
      throw Error('The body pose is out of date. Refresh Forma3D to reload the model.')
    }
    fitLipSeal(group)
    matchLowerLip(group,lip)
    group.userData.attachment = new THREE.Matrix4().fromArray(meta.hairMatrix)
    // Keep the density texture registered to the undeformed skin. As the
    // scalp changes, its shadow follows without resampling the root cloud.
    for (const name of ['Head', 'BareHead']) {
      const head = group.getObjectByName(name)
      balanceNeck(head)
      prepareCheekShading(head)
      head.geometry.setAttribute('scalpPosition', head.geometry.attributes.position.clone())
    }
  }
  group.traverse(node => {
    if (node.isLight) node.visible = false
  })
  return group
}

function applySettings(group, part, { project, wire }, object) {
  if (part) {
    applyOutfitColors(group, part.outfitColors)
    applyOutfitVisibility(group, part.hiddenLayers)
  }
  if (object) {
    object.update(part)
  } else if (isFittedGarment(project,part)) {
    displayGarment(group,displayPose(project),garmentOffset(part),part.hiddenLayers,sleevePush(project))
  } else if (part) {
    const placement = isFittedShoe(project,part) ? defaultFit : part
    group.position.fromArray(placement.position ?? defaultFit.position)
    group.rotation.set(...(placement.rotation ?? defaultFit.rotation).map(radians), 'XYZ')
    group.scale.setScalar(placement.scale ?? 1)
  }
  if (part&&['Top','Trousers'].includes(part.kind)){
    applyGarmentDesign(group,part)
    group.traverse(node=>{
      if(node.isMesh){
        node.userData.clothPart=part.kind
        node.userData.clothFabric=part.design?.fabric
      }
    })
  }
  group.traverse(node => {
    if (!part && /^Hair_\d+$/.test(node.name))
      node.visible = group.userData.fallback === project.hair && node.name === 'Hair_' + project.hair
    if (!node.isMesh) return
    for (const material of [node.material].flat()) {
      material.wireframe = Boolean(wire)
      if (!part && gains.has(material.name)) {
        material.userData.originalColor ??= material.color.clone()
        if (project.shirt) material.color.set(project.shirt).multiplyScalar(gains.get(material.name))
        else material.color.copy(material.userData.originalColor)
      }
    }
  })
}

// A scene instance borrows the editor's lighting and camera. It owns just
// the model hierarchy, asynchronous loaders and appearance state.
export function createSceneAssembly(assembly) {
  const noop = () => {}
  return createViewer(null, assembly.report, noop, noop, noop, assembly.necklace, null, assembly.piercing, {assembly})
}

function createViewer(container, report, setLoading, onHairlineReady, setFitting, necklaceNotice, handle, piercingNotice, {quality,antialias,shadows,fps,assembly,gpuRenderer}) {
  // The object view can be handed a WebGPU renderer that is already started.
  const renderer = assembly ? null : gpuRenderer ?? new THREE.WebGLRenderer({ alpha: true, antialias })
  const resolution = renderer && viewportResolution(renderer,quality,draw)
  resolution?.apply()
  const ready = frameGate(fps)
  // Each instance needs independent loading flags. Its jewelry controls are
  // never bound to the editor's shared canvas.
  const canvas = assembly ? document.createElement('div') : renderer.domElement
  Object.assign(canvas.style, { display: 'block', width: '100%', height: '100%', cursor: 'grab' })
  const orbitHint = pageText()('3D model. Drag to orbit, scroll to zoom, right-drag to pan.') + cameraKeyHint()
  canvas.setAttribute('aria-label', orbitHint)
  container?.append(canvas)
  const scene = assembly ? null : new THREE.Scene()
  const camera = assembly?.camera ?? new THREE.PerspectiveCamera(28, 1, .001, 100)
  const controls = assembly ? null : new OrbitControls(camera, canvas)
  if (controls) {
    controls.rotateSpeed = .72
    controls.zoomSpeed = .75
    controls.addEventListener('start', () => { canvas.style.cursor = 'grabbing' })
    controls.addEventListener('end', () => { canvas.style.cursor = 'grab' })
  }
  const releaseKeys = controls ? cameraKeys(canvas, camera, controls) : null
  const models = new THREE.Group()
  scene?.add(models, camera)
  const studio = assembly?.studio ?? createStudioLighting(scene, renderer, shadows)
  const piercings=createPiercingPreview({canvas,camera,models,studio,disposeModel,draw,notice:piercingNotice})
  const wrists=createWristPreview({canvas,models,studio,disposeModel})
  const rings=createRingPreview({canvas,models,studio,disposeModel})

  const entries = new Map()
  if(!assembly)canvas.garmentForExport=key=>loaded()?entries.get(key)?.group??null:null
  if(!assembly)canvas.checkGarmentClipping=key=>{
    const selected=entries.get(key)?.group
    if(!selected||!loaded())return null
    const others=[]
    for(const [id,entry] of entries){
      if(id!==key&&entry.group&&(id===STUDIO||['Body','Top','Trousers'].includes(entry.part?.kind)))others.push(entry.group)
    }
    return checkGarmentClipping(selected,others)
  }
  const dye = createHairDye()
  const beardDye = createHairDye()
  let state, lastFit, frame, scalp, disposed = false, dragTimer
  let pickStart
  function beginPick(event) {
    pickStart = state?.materialControl && event.button === 0 && event.isPrimary ? event : null
  }
  function endPick(event) {
    const start = pickStart
    pickStart = null
    if (!start || !state?.materialControl || start.pointerId !== event.pointerId ||
      Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) > 4) return
    const rect = canvas.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera({x:2 * (event.clientX - rect.left) / rect.width - 1,
      y:1 - 2 * (event.clientY - rect.top) / rect.height}, camera)
    const hit = ray.intersectObject(models, true).find(hit => hit.object.isMesh && hit.object.visible)
    if (!hit) return
    for (const [key, entry] of entries) {
      const index = entry.object?.pick(hit.object, hit.face?.materialIndex)
      if (index != null) return state.materialControl.onPick(key, index)
    }
  }
  if (!assembly) {
    canvas.addEventListener('pointerdown', beginPick)
    canvas.addEventListener('pointerup', endPick)
  }
  let spinStart
  const currentHair = () => state && entries.get(groomKey(state.project))?.group
  function attachGroom() {
    const groom=currentHair()
    if (state.project.source !== STUDIO) {
      if (groom) {
        groom.visible = groom.matrixAutoUpdate = true
        if (fitGroom(groom, null, null)) studio.invalidate()
      }
      return
    }
    const body = entries.get(STUDIO)?.group
    const anchor = body?.userData.attachment
    if (groom) {
      groom.visible = !!anchor
      if (!anchor) return
      groom.matrixAutoUpdate = false
      groom.matrix.copy(anchor)
      groom.matrixWorldNeedsUpdate = true
    }
    const hair = groom || (body?.userData.fallback && body.getObjectByName('Hair_' + body.userData.fallback))
    if (hair && fitGroom(hair, groom ? anchor : null, sculptFor(state.project))) {
      refreshGuide = true
      studio.invalidate()
    }
  }
  let manualOrbit=false
  controls?.addEventListener('start',()=>{manualOrbit=true})
  let surface, loadingSurface = false, surfaceError = false
  let refreshScalp = false, refreshGuide = false
  function prepareHair(data) {
    const params = getHairline(state.project)
    const { height, left, right, peak } = params
    const active = isAdjusted(params)
    if (data.setHairline && (active || state.view === 'Hairline') &&
      !surface && !loadingSurface && !surfaceError) {
      loadingSurface = true
      loadScalp().then(result => {
        surface = result
        loadingSurface = false
        draw()
      }, () => {
        loadingSurface = false
        surfaceError = true
        if (!disposed && currentHair() && (state.view === 'Hairline' || isAdjusted(getHairline(state.project))))
          report('Hairline unavailable. Could not load the scalp surface.')
      })
    }
    // Coalesce slider and pointer events into the next frame. Ordinary camera
    // changes, color edits and redraws leave the geometry and texture alone.
    const key = surface && active ? [height, left, right, peak].join(',') : ''
    if (data.setHairline && key !== (data.lineKey || '')) {
      data.offsets = data.setHairline(key ? computeOffsets : null, params, surface)
      data.lineKey = key
      refreshScalp = true
      studio.invalidate()
    }
    if (refreshScalp) {
      const head = entries.get(STUDIO)?.head
      if (head && !scalp) scalp = scalpShading(head, dye, entries.get(STUDIO).group.userData.attachment.clone().invert())
      scalp?.apply(data.roots, data.offsets, data.strands)
      refreshScalp = false
    }
  }
  function prepareAppearance() {
    const groom=currentHair()
    if (groom) prepareHair(groom.userData)
    syncNecklace()
    const entry=entries.get(STUDIO)
    piercings.sync(state,entry,groom)
    wrists.sync(state,entry)
    rings.sync(state,entry)
    return {entry, groom}
  }
  let dirty = true
  const stopDraft = !assembly && watchScanDraft(() => {
    renderer.shadowMap.needsUpdate = shadows
    draw()
  })
  function draw() {
    if (frame || disposed) return
    if (assembly) {
      dirty = true
      return assembly.draw()
    }
    frame = requestAnimationFrame(function paint(now) {
      if (disposed) return
      // A WebGPU view starts a moment before its first project data arrives.
      if (!state) { frame = null; return }
      if (!ready(now)) {
        frame = requestAnimationFrame(paint)
        return
      }
      frame = null
      frameStats.begin(renderer)
      if (state.spinPreview) {
        let active = false
        const elapsed = now - (spinStart ??= now)
        for (const entry of entries.values()) {
          if (entry.object?.animate(elapsed)) active = true
        }
        if (active) {
          studio.invalidate()
          draw()
        } else spinStart = null
      }
      resolution.apply(spinStart != null)
      const {entry, groom} = prepareAppearance()
      const closeUp = state?.project.source === STUDIO && ['Portrait','Hairline','Chest','Piercing','Wrist','Ring'].includes(state.view)
      studio.track(camera, models, closeUp || state?.comparison ? controls.target : null)
      const draft = scanDraft(false)
      const preview = draft && entries.get(draft.key)
      paintScan(draft,preview?.group,preview?.walk?.time,() => {
        if (state.onWalkReady) trackDetail(state.view,models,camera,controls)
        inspectPiercing(state.piercingControl,entry,entries,groom,()=>renderer.render(scene,camera))
      })
      for (const model of entries.values()) {
        if (model.walk && state.rigMode) {
          model.overlay ??= rigOverlay(model.group, container)
          model.overlay.paint(camera, state.rigMode === 'upper')
        } else if (model.overlay) {
          model.overlay.dispose()
          delete model.overlay
        }
      }
      if (handle.current) {
        const el=handle.current, mount=necklace?.userData.mount
        const front=camera.getWorldDirection(new THREE.Vector3()).z < -.75
        el.hidden=!mount || !front || canvas.dataset.necklace!=='ready'
        if (!el.hidden) {
          const point=mount.clone().project(camera)
          const across=mount.clone().add(new THREE.Vector3(.001,0,0)).project(camera)
          const px=(across.x-point.x)*container.clientWidth/2
          el.dataset.px=px
          el.style.left=(1+point.x)*50+'%'
          el.style.top=((1-point.y)*container.clientHeight/2+px*state.necklace.size+32)+'px'
        }
      }
      if (state?.comparison && !pendant?.loading && entries.size && [...entries.values()].every(e=>e.group||e.fallback||e.failed))
        state.comparison.onReady?.(true)
      if (groom?.userData.strands && (state.project.source!==STUDIO||entries.get(STUDIO)?.group)) {
        canvas.dataset.quality = 'full'
        canvas.dataset.strands = String(groom.userData.strands)
        if (refreshGuide && surface && state.view === 'Hairline') {
          refreshGuide = false
          onHairlineReady({ roots: groom.userData.roots, surface,
            projectPoint: hairlineProjector(camera, groom.matrixWorld,
              state.project.source === STUDIO ? sculptFor(state.project) : null) })
        }
      }
      frameStats.end(renderer)
    })
  }
  function settled() {
    clearTimeout(dragTimer)
    currentHair()?.userData.drag?.(false)
    draw()
  }
  controls?.addEventListener('change', () => {
    if (canvas.style.cursor==='grabbing') resolution.interact()
    if (canvas.style.cursor==='grabbing' && currentHair()?.userData.drag) {
      currentHair().userData.drag(true)
      clearTimeout(dragTimer)
      dragTimer=setTimeout(settled,110)
    }
    draw()
  })
  controls?.addEventListener('end', settled)

  // A shared frame keeps both panes registered even when hair, clothes or
  // the dimensions of the complete source meshes are different.
  function compareCamera() {
    const { frame: base, orbit } = state.comparison
    const {target,distance} = base ?? faceFrame
    const height = frameHeight(base ?? faceFrame,camera.aspect)
    const yaw=radians(orbit.yaw), pitch=radians(orbit.pitch)
    const forward=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch))
    const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw))
    const up=new THREE.Vector3().crossVectors(forward,right)
    controls.target.fromArray(target).addScaledVector(right,-orbit.x*height/orbit.zoom).addScaledVector(up,orbit.y*height/orbit.zoom)
    camera.position.copy(controls.target).addScaledVector(forward,distance)
    camera.lookAt(controls.target)
    camera.zoom = 2*distance*Math.tan(radians(camera.fov/2))*orbit.zoom/height
    camera.near = distance*.00045
    camera.far = distance*60
    camera.updateProjectionMatrix()
    draw()
  }
  function fit(reason) {
    if (!state || !models.children.length) return
    if (assembly) return draw()
    if (state.comparison?.frame) return compareCamera()
    const bounds = new THREE.Box3()
    models.updateMatrixWorld(true)
    if (state.view === 'Hairline') {
      lastFit = fitHairline(camera, controls.target, currentHair())
      refreshGuide = true
      draw()
      return
    }
    camera.up.set(0, 1, 0)
    models.traverseVisible(node => {
      if (!node.isMesh || ![node.material].flat().some(m=>m.visible)) return
      const owner = node.isSkinnedMesh || node.isInstancedMesh ? node : node.geometry
      if (!owner.boundingBox) owner.computeBoundingBox()
      bounds.union(owner.boundingBox.clone().applyMatrix4(node.matrixWorld))
    })
    if (state.spinPreview) {
      for (const entry of entries.values()) {
        const sweep = entry.object?.spinBounds()
        if (sweep) bounds.union(sweep)
      }
    }
    if (bounds.isEmpty()) return
    if (state.comparison) {
      const size=bounds.getSize(new THREE.Vector3())
      const span=Math.max(size.x,size.y,size.z,.0001)
      if ([...entries.values()].every(e=>e.group||e.failed||e.fallback))
        state.comparison.onBounds?.({target:bounds.getCenter(new THREE.Vector3()).toArray(),width:1.22*span,height:1.22*span,distance:3.3*span})
      return compareCamera()
    }
    const { view, project } = state
    if (reason === 'scale' && lastFit) {
      if (camera.zoom !== 1) state.onZoomChange?.(100)
      return finishFit(refitObjectCamera(camera, controls.target, bounds))
    }
    const portrait = view === 'Portrait' && project.source === STUDIO
    const groomBounds=portrait ? currentHair()?.children[0]?.geometry?.boundingBox?.clone().applyMatrix4(currentHair().matrixWorld) : null
    const top=Math.max(1.825,(groomBounds?.max.y??0)+.05)
    const bottom=Math.min(1.285,(groomBounds?.min.y??2)-.065)
    const span=Math.max(.39,2*Math.max(Math.abs(groomBounds?.min.x??0),Math.abs(groomBounds?.max.x??0))+.05)
    const center = portrait ? new THREE.Vector3(0,(top+bottom)/2,.028) : bounds.getCenter(new THREE.Vector3())
    if (project.source === STUDIO && (view === 'Front' || view === 'Alignment')) center.x = 0
    const size = portrait ? new THREE.Vector3(span,top-bottom,.12) : bounds.getSize(new THREE.Vector3())
    if (view === 'Face' && state.onWalkReady) {
      // Use the scanned head band and keep room for both glances. The
      // motion mixer is still live while switching camera distances.
      center.y = bounds.max.y - .108 * size.y
      center.z += .047 * size.y
      size.set(.355,.355,.19).multiplyScalar((bounds.max.y - bounds.min.y) / 1.75)
    }
    if (state.rigMode === 'upper') {
      center.y = bounds.min.y + size.y * .72
      size.y *= .55
    }
    const feet = project.source === STUDIO && view === 'Feet'
    const head = project.source===STUDIO && view==='Head'
    const chest = project.source===STUDIO && view==='Chest'
    if (chest) {
      // Orbit close to the necklace surface so a profile view shows the gap.
      center.set(0,1.39,.115)
      size.set(.395,.46,.143)
    }
    if(head){
      // Orbit through the skull so either ear stays in frame in profile.
      // Preserve the original front camera Z (.012 + .216/2 = .09 + .06/2).
      center.set(0,1.621,.012)
      size.set(.217,.328,.216)
    }
    if (feet) {
      center.set(0,.135,.093)
      size.set(.54,.34,.35)
    }
    const angle = radians(({ Portrait: 23, Feet: 23, Profile: 90, Back: 180, 'Three-quarter': 37, Walk: -55, Fit: 15 })[view] || 0)
    const focus=state.onWalkReady?detailFocus(view,models,camera.aspect):
      view==='Ring'?ringFrame(state.ringControl?.piece,state.project,camera.aspect):
      view==='Wrist'?wristFrame(state.wristControl?.piece,state.project,camera.aspect):
      view==='Piercing'&&piercingFrame(state.piercingControl?.piece,entries.get(STUDIO),camera.aspect)
    if(focus)center.copy(focus.target)
    const elevated = project.mode === 'object' && (view === 'Fit' || view === 'Three-quarter')
    const direction = focus?.direction||new THREE.Vector3(Math.sin(angle), feet || elevated ? .31 : view==='Walk' ? .06 : 0, Math.cos(angle)).normalize()
    const tangent = Math.tan(radians(camera.fov / 2))
    const width = Math.abs(size.x * direction.z) + Math.abs(size.z * direction.x)
    const depth = Math.abs(size.z * direction.z) + Math.abs(size.x * direction.x)
    const distance = focus ? focus.span*.5/tangent :
      elevated ? objectDistance(size, direction, camera.aspect, tangent) :
      Math.max(size.y, width / camera.aspect, .0001) * (portrait || feet || head || chest ? .5 : .615) / tangent + depth / 2
    if (reason === 'viewport' && lastFit && view !== 'Alignment') {
      camera.position.sub(controls.target).multiplyScalar(distance / lastFit).add(controls.target)
    } else {
      controls.target.copy(center)
      camera.position.copy(center).addScaledVector(direction, distance)
    }
    finishFit(distance)
  }
  function finishFit(distance) {
    const { view } = state
    lastFit = distance
    controls.minDistance = distance * .006
    controls.maxDistance = distance * 25
    camera.near = distance * (['Face','Mouth','LeftHand','RightHand'].includes(view)?.014:view==='Wrist'||view==='Ring'?.004:.00045)
    camera.far = distance * 60
    camera.updateProjectionMatrix()
    controls.update()
    draw()
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container
    if (!width || !height) return
    renderer.setSize(width, height, false)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
    fit('viewport')
    draw()
  }
  const observer = assembly ? null : new ResizeObserver(resize)
  observer?.observe(container)
  if (!assembly) resize()

  // Either file may finish loading first. Replace the boots only after the
  // pair is ready, and repeat this step when the body swaps to another pose.
  function syncFootwear() {
    let wearing = false
    for (const entry of entries.values()) {
      if (!entry.group || !entry.part || entry.shoeState === entry.part) {
        if (entry.wearing) wearing = true
        continue
      }
      const shoe = isFittedShoe(state.project,entry.part)
      if (!shoe && !entry.shoeState) continue
      entry.shoeState = entry.part
      entry.wearing = false
      try {
        setFootwear(entry.group, shoe ? shoeOffset(entry.part) : null)
        entry.group.visible = true
        entry.wearing = shoe
        if (shoe) wearing = true
      } catch (error) {
        entry.group.visible = false
        report(entry.part.name + ' — ' + say(error.message))
      }
    }
    const body = entries.get(STUDIO)?.group
    if (body) for (const name of ['Shoe_L','Shoe_R']) {
      const boot = body.getObjectByName(name)
      if (boot) boot.visible = !wearing
    }
    if (wearing) canvas.dataset.footwear = 'fitted'
    else delete canvas.dataset.footwear
  }

  function fittedSlot(part) {
    return isFittedGarment(state.project,part) ? garmentSlot(state.project,part) : null
  }

  function syncClothes() {
    const body=entries.get(STUDIO)?.group
    const ready=new Set()
    let waiting=false
    for (const entry of entries.values()) {
      if (!entry.slot) continue
      if (entry.group) ready.add(entry.slot)
      else if (!entry.failed) waiting=true
    }
    // Hide the complete stock garment, including trim and waistband. Keep
    // the original visible while loading and if the fit cannot be completed.
    for (const [slot,names] of [['top',['Shirt']],['trousers',['Trousers','Waistband']]]) {
      for (const name of names) {
        const original=body?.getObjectByName(name)
        if (original) original.visible=!ready.has(slot)
      }
      if (ready.has(slot)) canvas.dataset[slot]='fitted'
      else delete canvas.dataset[slot]
    }
    setFitting(waiting)
  }

  // The imported charm stays alive while chain geometry is replaced. Its
  // wrapper is detached first so resource cleanup never frees a shared map.
  let necklace, pendant, necklaceKey
  function clearNecklace() {
    necklaceKey = null
    delete canvas.dataset.necklace
    if (!necklace) return
    pendant?.group?.removeFromParent()
    models.remove(necklace)
    disposeModel(necklace)
    necklace = null
    studio.invalidate()
  }
  function clearPendant() {
    pendant?.controller.abort()
    if (pendant?.group) {
      pendant.group.removeFromParent()
      disposeModel(pendant.group)
    }
    pendant = null
  }
  function loadPendant(key) {
    const controller = new AbortController()
    const request = pendant = {key, controller, loading:true}
    loadModel(key,controller.signal).then(group => {
      if (controller.signal.aborted) return disposeModel(group)
      request.group = group
    }).catch(error => {
      request.error = 'Pendant — ' + say(error.message)
    }).finally(() => {
      request.loading = false
      if (!controller.signal.aborted) draw()
    })
  }
  function syncNecklace() {
    const settings = state?.necklace
    if (!settings) {
      if (necklaceKey || pendant) {
        clearNecklace()
        clearPendant()
        necklaceNotice('')
      }
      return
    }
    const key = settings.pendant && settings.shape === 'import' ? settings.pendantKey : null
    if (pendant && pendant.key !== key) {
      clearNecklace()
      clearPendant()
    }
    if (key && !pendant) loadPendant(key)
    const body = entries.get(STUDIO)
    const top = [...entries.values()].find(e => e.slot === 'top')
    if (!body?.group || (top && !top.group && !top.failed)) {
      clearNecklace()
      necklaceNotice('')
      return
    }
    // Pose swaps replace the body. Sculpting can change its neck in place.
    // Orbit, jewelry finishes and unrelated edits reuse the existing mesh.
    const head = body.head
    const {metal,bezel,stone,roughness,...shape} = settings
    const stamp = JSON.stringify([shape, head.id, head.geometry.attributes.position.version,
      state.wire, pendant?.group?.id, pendant?.error, top?.group?.id, top?.part.hiddenLayers,
      top && garmentOffset(top.part)])
    if (necklaceKey === stamp) {
      if (necklace && necklace.userData.settings !== settings) applyNecklaceFinish(necklace,settings)
      return
    }
    clearNecklace()
    necklaceKey = stamp
    const surfaces = {skin:[], shirt:[], jacket:[]}
    for (const [node,layer] of [[head,'skin'],[body.group.getObjectByName('Torso'),'skin'],
      [body.group.getObjectByName('Shirt'),'shirt']]) {
      node?.updateWorldMatrix(true, true)
      node?.traverseVisible(mesh => { if (mesh.isMesh) surfaces[layer].push(mesh) })
    }
    if (top?.group) collectTopSurfaces(top.group, surfaces)
    try {
      necklace = buildNecklace(settings,surfaces)
      if (pendant?.group) fitPendant(necklace,pendant.group)
      prepareLighting(necklace,false,studio.uniforms)
      necklace.traverse(node => {
        if (node.isMesh) for (const m of [node.material].flat()) m.wireframe = Boolean(state.wire)
      })
      models.add(necklace)
      studio.invalidate()
      canvas.dataset.necklace = pendant?.loading ? 'loading' : pendant?.error ? 'error' : 'ready'
      necklaceNotice(pendant?.loading ? 'Loading pendant…' : pendant?.error || necklace.userData.warning || '')
    } catch (error) {
      clearNecklace()
      necklaceKey = stamp
      canvas.dataset.necklace = 'error'
      necklaceNotice('Necklace — ' + say(error.message))
    }
  }

  function syncFace(entry) {
    if(!entry?.group)return
    const s=sculptFor(state.project)
    const tinted=applySkinTone(entry.group,s.skinTone)
    const moved=applySculpt(entry,state.project)
    const hair=syncFaceHair(entry,s,state.project,state.wire)
    if(tinted||moved||hair)studio.invalidate()
  }
  // Keep the last complete beard until the next layer is ready. It shares
  // the skull transform, but has its own lifetime, independent of scalp hair.
  function applyBeardLook(entry,style) {
    const color=facialHairColor(state.project), mustache=hasMustache(state.project)
    const thickness=sculptFor(state.project).mustacheThickness
    const key=JSON.stringify([style,color,mustache,thickness])
    if(entry.groomLook===key)return
    const layer=entry.fibers
    if(layer){
      const count=beardGuideCount(style,layer.userData.strands,mustache)
      for(const mesh of layer.children){
        const u=mesh.material.uniforms
        u.visibleGuides.value=count
        u.lipStart.value=style==='mustache'?0:beardGuideCount(style,layer.userData.strands,false)
        u.lipWidthScale.value=.45+.01*thickness
      }
    }
    beardDye.set(color)
    const head=setBeardSurface(entry.group,style,mustache,color)
    if(entry.head!==head){
      scalp?.dispose()
      scalp=null
      refreshScalp=true
      entry.head=head
    }
    entry.groomLook=key
    studio.invalidate()
  }
  function syncBeard() {
    const entry=entries.get(STUDIO)
    if (!entry?.group) return
    const body=entry.group, style=beardStyle(state.project)
    if (entry.beard===style) {
      if(canvas.dataset.beard===style)applyBeardLook(entry,style)
      return
    }
    entry.beardLoad?.abort()
    entry.beard=style
    const request=entry.beardLoad=new AbortController()
    canvas.dataset.beard='loading'
    const layer=style==='shaved'?Promise.resolve(null):loadBeard(style,request.signal,studio.uniforms,lipMode(state.project)==='matched',beardDye)
    layer.then(fibers=>{
      if (request.signal.aborted) {
        if (fibers) disposeModel(fibers)
        return
      }
      if (entry.fibers) {
        body.remove(entry.fibers)
        disposeModel(entry.fibers)
      }
      if (fibers) {
        fibers.matrixAutoUpdate=false
        fibers.matrix.copy(body.userData.attachment)
        if(style==='full')fitLipFibers(fibers,body.userData.attachment)
        fitCornerFibers(fibers,body.userData.attachment,style,lipMode(state.project)==='matched')
        prepareLighting(fibers,false,studio.uniforms)
        body.add(fibers)
      }
      entry.fibers=fibers
      applySculpt(entry,state.project)
      entry.groomLook=null
      applyBeardLook(entry,style)
      applySettings(body,null,state)
      canvas.dataset.beard=style
      studio.invalidate()
      draw()
    }).catch(()=>{
      if (request.signal.aborted) return
      canvas.dataset.beard='unavailable'
      report('Beard detail unavailable. Refresh to load the selected style.')
    })
  }

  function add(key, part) {
    const controller = new AbortController()
    // Only object props keep their geometry immutable. Garment fitting,
    // sculpting and groom tools need their own writable source attributes.
    const pooled = state.project.mode === 'object' && state.project.source === 'import' && part?.kind === 'Prop'
      ? assembly?.objects?.(key,controller.signal) : null
    const entry = { part, controller, slot:fittedSlot(part), release:pooled?.release ?? disposeModel }
    entries.set(key, entry)
    if (isHair(key)) entry.delay = setTimeout(() => setLoading(true), 130)
    const pose=displayPose(state.project),lip=lipMode(state.project)
    const pending = isHair(key) ? loadGroom(key,controller.signal,dye,studio.uniforms,pose).catch(error=>{
      controller.signal.throwIfAborted()
      canvas.dataset.quality='fallback'
      report(say(error.message)+' Showing a reduced preview without hairline adjustments.')
      if (key.startsWith('hair:studio-')) {
        entry.fallback=state.project.hair
        const base=entries.get(STUDIO)?.group
        if(base){
          base.userData.fallback=entry.fallback
          applySettings(base,null,state)
          attachGroom()
          studio.invalidate()
          draw()
        }
        return null
      }
      return loadModel(key,controller.signal)
    }) : (pooled?.ready ?? loadModel(key,controller.signal,pose,lip)).then(async group=>{
      try {
        bindOutfitMaterials(group,entry.part)
        if (!entry.slot) return group
        return await bindGarment(group,entry.slot,controller.signal)
      } catch(error) {
        entry.release(group)
        throw error
      }
    })
    pending.then(group => {
      if (!group) return
      if (controller.signal.aborted) return entry.release(group)
      entry.group = group
      if (key === STUDIO) {
        const p=state.project
        beardDye.set(facialHairColor(p))
        entry.head=setBeardSurface(group,beardStyle(p),hasMustache(p),facialHairColor(p))
      }
      prepareLighting(group, key === STUDIO || key === ORIGINAL, studio.uniforms, key === STUDIO ? beardDye : null)
      if (key === ORIGINAL) {
        prepareMeshyReference(group)
        canvas.dataset.reference='verified'
      }
      studio.invalidate()
      if (key === STUDIO) group.userData.fallback=entries.get(groomKey(state.project))?.fallback
      if (key === STUDIO || isHair(key)) group.traverse(node => dye.attach(key, node))
      if (state.project.mode === 'object' && entry.part?.kind === 'Prop') {
        entry.object = createObjectPreview(group)
        state.materialControl?.onSlots(key, entry.object.slots)
      }
      applySettings(group, entry.part, state, entry.object)
      if (state.onWalkReady && entry.part?.walkCycle) {
        const walk = entry.walk = walkPlayback(group.children[0], shadows && scene, entry.part.bodySettings?.height)
        entry.footShadows = true
        state.onWalkReady({
          duration: walk.duration,
          seek(time) {
            if (controller.signal.aborted || !walk.seek(time)) return
            resolution.interact()
            renderer.shadowMap.needsUpdate = shadows
            draw()
          },
        })
      }
      models.add(group)
      syncFootwear()
      syncClothes()
      if (key === STUDIO) {
        canvas.dataset.pose=pose
        canvas.dataset.lips=lip
        syncFace(entry)
        if (!assembly) studio.setStudio(group)
        syncBeard()
      }
      if (key === STUDIO || isHair(key)) attachGroom()
      if (key === STUDIO || isHair(key)) refreshScalp = true
      if (isHair(key) && state.view !== 'Hairline' && lastFit && entries.size > 1 &&
        (manualOrbit || state.view!=='Portrait')) draw()
      else fit()
    }).catch(error => {
      if (controller.signal.aborted) return
      entry.failed=true
      syncClothes()
      const label = isHair(key) ? 'Hair' : entry.part?.name || 'Brandon'
      const detail = /DRACO|meshopt/i.test(error.message) ? 'This GLB was added compressed by an earlier version. Import the file again and Forma3D will convert it.' : say(error.message)
      report(label + ' — ' + detail)
      if (assembly) draw()
    }).finally(() => {
      if (isHair(key) && !controller.signal.aborted) {
        clearTimeout(entry.delay)
        setLoading(false)
      }
    })
  }

  function remove(entry) {
    entry.controller.abort()
    entry.object?.dispose()
    entry.walk?.dispose()
    entry.overlay?.dispose()
    entry.beardLoad?.abort()
    if (entry.beardLoad) delete canvas.dataset.beard
    clearTimeout(entry.delay)
    if (entry.delay && !disposed) setLoading(false)
    if (entry.group) {
      if (entry.group === entries.get(STUDIO)?.group) {
        if (!assembly) studio.setStudio(null)
        scalp?.dispose()
        scalp = null
      }
      if (isHair(entry.group.name)) scalp?.apply(null)
      models.remove(entry.group)
      studio.invalidate()
      entry.release(entry.group)
    }
  }

  function update(next) {
    const previous = state
    const visible = included(next.project)
    const spinPreview = !!next.spinPreview && !next.comparison && next.project.mode === 'object' &&
      visible.some(part => part.objectEdits?.spin)
    const spinChanged = previous?.spinPreview !== spinPreview
    if (spinChanged) spinStart = null
    state = {...next, necklace:effectiveNecklace(next.project),piercings:activePiercings(next.project),
      wristwear:activeWristwear(next.project),rings:activeRings(next.project),spinPreview}
    if (!assembly) studio.configure(state.lighting ?? lightingFor(state.project))
    const editing = state.view === 'Hairline'
    const guide = state.view === 'Alignment'
    if (previous && entries.has(STUDIO) && (displayPose(previous.project) !== displayPose(state.project)
      || lipMode(previous.project) !== lipMode(state.project))) {
      // The poses share the same skull and shoulder anchors. Reuse the decoded
      // strands and switch only the body, keeping the groom hidden until fitted.
      remove(entries.get(STUDIO))
      entries.delete(STUDIO)
      delete canvas.dataset.pose
      delete canvas.dataset.lips
      attachGroom()
      if (currentHair()) canvas.dataset.quality='loading'
      lastFit=0
    }
    if (!assembly && previous?.view !== state.view) {
      controls.enabled = !(editing || guide || state.comparison)
      canvas.style.cursor = controls.enabled ? 'grab' : 'default'
      canvas.setAttribute('aria-label', editing ? pageText()('Hairline adjustment. Locked front view.') : guide ? pageText()('Front view with body centerline') : orbitHint)
    }
    if (previous?.project.hairColor !== state.project.hairColor) dye.set(state.project.hairColor)
    const parts = new Map(visible.map(part => [part.key, part]))
    if (state.project.source === STUDIO && supported(state.project)) parts.set(STUDIO, null)
    if (state.comparison?.original) parts.set(ORIGINAL,null)
    const hair = groomKey(state.project)
    const hairChanged = groomKey(previous?.project || {}) !== hair
    if (previous?.view === 'Hairline' && (!editing || hairChanged)) onHairlineReady(null)
    if (surfaceError && (hairChanged || previous?.view !== state.view)) {
      report('')
      surfaceError = false
    }
    if (hairChanged) {
      canvas.dataset.quality=hair?'loading':'none'
      delete canvas.dataset.strands
      const base=entries.get(STUDIO)?.group
      if (base) delete base.userData.fallback
    }
    if (isHair(hair)) parts.set(hair, state.project.source === STUDIO ? null : state.project.hairFit || defaultFit)
    const changed = [...parts.keys()].some(key => !isHair(key) && !entries.has(key)) ||
      [...entries.keys()].some(key => !isHair(key) && !parts.has(key))
    if (changed || previous?.project.hair !== state.project.hair) report('')
    for (const [key, entry] of entries) {
      if (!parts.has(key) || entry.slot!==fittedSlot(parts.get(key))) {
        remove(entry)
        entries.delete(key)
      }
    }
    let resized = false
    for (const [key, part] of parts) {
      const entry = entries.get(key)
      if (!entry) add(key, part)
      else if (entry.part !== part || previous.wire !== state.wire || (entry.object && spinChanged) ||
        (entry.slot && (displayPose(previous.project)!==displayPose(state.project) ||
          previous.project.wristwear!==state.project.wristwear)) ||
        previous.project.hair !== state.project.hair || previous.project.shirt !== state.project.shirt) {
        if (entry.part !== part || previous.wire !== state.wire || hairChanged || spinChanged) studio.invalidate()
        if (entry.object && objectResized(entry.part, part)) resized = true
        entry.part = part
        if (entry.group) applySettings(entry.group, part, state, entry.object)
      }
    }
    const selection = state.materialControl?.selection
    if (selection !== previous?.materialControl?.selection) {
      const prior = previous?.materialControl?.selection
      if (prior && prior.key !== selection?.key) entries.get(prior.key)?.object?.flash(null, draw)
      if (selection) entries.get(selection.key)?.object?.flash(selection.index, draw)
    }
    syncFootwear()
    syncClothes()
    syncBeard()
    syncFace(entries.get(STUDIO))
    attachGroom()
    if (!supported(state.project)) report('This character uses a different head revision. Restore the matching Forma3D assets.')
    if (assembly) return draw()
    if (state.comparison && state.comparison.frame) return compareCamera()
    camera.zoom = editing ? 1 : (state.zoom || 100) / 100
    camera.updateProjectionMatrix()
    const target=state.piercingControl?.piece, prior=previous?.piercingControl?.piece
    if (changed || previous?.view !== state.view || previous?.resetKey !== state.resetKey || previous?.rigMode !== state.rigMode ||
      (state.view==='Piercing' && (target?.site!==prior?.site || target?.side!==prior?.side)) ||
      (state.view==='Wrist' && (state.wristControl?.frame!==previous?.wristControl?.frame ||
        state.wristControl?.piece.side!==previous?.wristControl?.piece.side)) ||
      (state.view==='Ring' && (state.ringControl?.frame!==previous?.ringControl?.frame ||
        state.ringControl?.piece.side!==previous?.ringControl?.piece.side ||
        state.ringControl?.piece.finger!==previous?.ringControl?.piece.finger)) ||
      (editing && JSON.stringify(previous?.project.hairFit) !== JSON.stringify(state.project.hairFit)) ||
      previous?.project.id !== state.project.id) {
      manualOrbit=false
      fit()
    } else if (resized) fit('scale')
    else if (!manualOrbit && (spinChanged || (!hair && previous?.project.hair !== state.project.hair))) fit()
    draw()
  }

  function loaded() {
    if (canvas.dataset.beard==='loading') return null
    if (state.necklace && canvas.dataset.necklace !== 'ready') return null
    if (state.piercings.length && canvas.dataset.piercings !== 'ready') return null
    if (state.wristwear.length && canvas.dataset.wristwear !== 'ready') return null
    if (state.rings.length && canvas.dataset.rings !== 'ready') return null
    if (disposed || !entries.size || !models.children.length ||
      [...entries.values()].some(entry => !entry.group && !entry.fallback)) return null
    if (isAdjusted(getHairline(state.project)) && !surface) return null
    return true
  }
  function readCamera() {
    if (!lastFit || !loaded()) return null
    return snapshotCamera(camera, controls.target, container.clientWidth, container.clientHeight)
  }
  function dispose() {
    if (stopDraft) stopDraft()
    disposed = true
    canvas.removeEventListener('pointerdown', beginPick)
    canvas.removeEventListener('pointerup', endPick)
    resolution?.dispose()
    clearTimeout(dragTimer)
    observer?.disconnect()
    cancelAnimationFrame(frame)
    releaseKeys?.()
    controls?.dispose()
    piercings.dispose()
    wrists.dispose()
    rings.dispose()
    clearNecklace()
    clearPendant()
    for (const entry of entries.values()) remove(entry)
    entries.clear()
    delete canvas.checkGarmentClipping
    delete canvas.garmentForExport
    if (!assembly) studio.dispose()
    renderer?.dispose()
    renderer?.forceContextLoss?.()
    canvas.remove()
  }
  if (assembly) {
    function prepare() {
      if (!dirty) return
      dirty = false
      // Necklace and piercing fits sample world vertices in the original
      // character's coordinates, independent of the instance placement.
      models.matrixWorldAutoUpdate = false
      models.matrixWorld.identity()
      models.updateMatrixWorld(true)
      try { prepareAppearance() }
      finally {
        models.matrixWorldAutoUpdate = true
        models.updateWorldMatrix(true, true, true)
      }
    }
    function animate(elapsed) {
      let changed = false
      for (const entry of entries.values()) {
        if (entry.object?.animate(elapsed ?? 0)) changed = true
        if (!entry.group || !(entry.part?.walkCycle || entry.part?.videoMotion) || entry.walkError) continue
        if (elapsed == null) {
          if (entry.walk) changed = true
          entry.walk?.dispose()
          entry.walk = null
          continue
        }
        try {
          entry.walk ??= walkPlayback(entry.group.children[0], null)
          if (entry.walk.sample(elapsed / 1000, entry.part.videoMotion)) changed = true
        } catch (error) {
          entry.walkError = true
          report(say(error.message))
        }
      }
      return changed
    }
    function inspect(render) {
      return inspectPiercing(null, entries.get(STUDIO), entries, currentHair(), render)
    }
    function expandMotionBounds(bounds) {
      for (const entry of entries.values()) {
        const sweep = entry.object?.spinBounds()
        if (sweep) bounds.union(sweep)
      }
    }
    return {models, update, prepare, animate, inspect, loaded, expandMotionBounds, dispose}
  }
  // Resolution, the frame cap and shadows change in place. Antialiasing is
  // fixed when the renderer is created.
  function setGraphics({quality,fps,shadows:next=shadows}) {
    resolution?.setQuality(quality)
    ready.limit(fps)
    if (next !== shadows && !assembly) {
      shadows = next
      studio.setShadows(next)
      for (const entry of entries.values()) if (entry.footShadows) entry.walk?.castOn(next && scene)
    }
    draw()
  }
  return { update, dispose, readCamera, setGraphics, getModels:()=>loaded()?models:null }
}

export default function Scene(props) {
  return <ContextRecovery><SceneView {...props}/></ContextRecovery>
}
function SceneView({ project, view, zoom, onZoomChange, wire, resetKey, onIssue, onHairlineReady, lighting, onCameraReady, modelRef, comparison, pendantControl, piercingControl, wristControl, ringControl, onWalkReady, rigMode, spinPreview, materialControl }) {
 const t=useText()
  const {quality, antialias, shadows, fps, webgpu} = usePreferences()
  // Only object projects use WebGPU: they have no custom shaders to port.
  const gpu = !!webgpu && project.mode === 'object'
  const [started, start] = useState(0)
  const handle = useRef(null)
  const host = useRef(null)
  const [loading, setLoading] = useState(false)
  const [fitting, setFitting] = useState(false)
  const [necklaceNotice, setNecklaceNotice] = useState('')
  const [piercingNotice,setPiercingNotice]=useState('')
  const viewer = useRef(null)
  const issue = useRef(onIssue)
  const hairlineReady = useRef(onHairlineReady)
  useLayoutEffect(() => { issue.current = onIssue }, [onIssue])
  useLayoutEffect(() => { hairlineReady.current = onHairlineReady }, [onHairlineReady])
  useLayoutEffect(() => {
    let closed = false
    function open(gpuRenderer) {
      try {
        viewer.current = createViewer(host.current, message => issue.current?.(message), setLoading,
          info => hairlineReady.current?.(info), setFitting, setNecklaceNotice, handle, setPiercingNotice,
          {quality, antialias, shadows, fps, gpuRenderer})
        host.current.dataset.renderer = gpuRenderer ? 'webgpu' : 'webgl'
      } catch (error) {
        issue.current?.('3D preview needs WebGL 2. Enable hardware acceleration or use a different browser.')
      }
    }
    if (gpu) {
      // Starting WebGPU takes a moment. The other effects run again once the
      // viewer exists. A WebGL result is released and made the usual way.
      createRenderer({webgpu: true, alpha: true, antialias}).then(({renderer, kind}) => {
        if (closed || kind !== 'webgpu') {
          renderer.dispose()
          renderer.forceContextLoss?.()
        }
        if (closed) return
        open(kind === 'webgpu' ? renderer : undefined)
        start(n => n + 1)
      })
    } else open()
    return () => {
      closed = true
      viewer.current?.dispose()
      viewer.current = null
    }
  }, [antialias, gpu])
  useLayoutEffect(() => {
    viewer.current?.setGraphics({quality, fps, shadows})
  }, [quality, fps, antialias, shadows, gpu, started])
  useLayoutEffect(() => {
    if (!viewer.current || !onCameraReady) return
    onCameraReady(viewer.current.readCamera)
    return () => onCameraReady(null)
  }, [onCameraReady, antialias, gpu, started])
  useLayoutEffect(() => {
    if (!modelRef || !viewer.current) return
    modelRef.current = viewer.current.getModels
    return () => { modelRef.current = null }
  }, [modelRef, antialias, gpu, started])
  useLayoutEffect(() => {
    viewer.current?.update({ project, view, zoom, onZoomChange, wire, resetKey, lighting, comparison, piercingControl, wristControl, ringControl, onWalkReady, rigMode, spinPreview, materialControl })
  }, [project, view, zoom, onZoomChange, wire, resetKey, lighting, comparison, !!pendantControl, piercingControl, wristControl, ringControl, onWalkReady, rigMode, spinPreview, materialControl, antialias, gpu, started])
  const status=piercingNotice || (piercingControl?.picking?
    'Tap the '+siteNames[piercingControl.piece.site].toLowerCase()+' to place · Drag to orbit':necklaceNotice)
  return <>
    <div ref={host} className="sceneMount" style={{ width: '100%', height: '100%', overflow: 'hidden' }} />
    {pendantControl?.(handle)}
    {status && !comparison && <span role="status" style={{position:'absolute',top:'5rem',left:'50%',
      transform:'translateX(-50%)',width:'max-content',maxWidth:'90%',fontSize:13,padding:'7px 12px',
      borderRadius:7,color:piercingControl?.picking&&!piercingNotice?'#e0d4ff':'#ffdb9d',background:'#19191ee6',pointerEvents:'none'}}>{status}</span>}
    {(loading || fitting) && <span role="status" style={{ position: 'absolute', left: '50%', top: '20%',
      transform: 'translateX(-50%)', padding: '8px 12px', color: '#eee', fontSize: 13,
      borderRadius: 7, background: '#19191ee6', pointerEvents: 'none' }}>{fitting?t('Fitting clothing…'):t('Loading full hair…')}</span>}
  </>
}
