import {useText} from './preferences.jsx'
import React, { useLayoutEffect, useRef } from 'react'
import * as T from 'three'
import { usePreferences } from './preferences.jsx'
import { viewportRatio } from './graphicsSettings.js'
import { createRenderer, gpuCharacters } from './gpuRenderer.js'
import { setNodeVersion } from './nodeEdits.js'
import { nodeSwap } from './nodeSwap.js'

let catalog
function loadSamples() {
  if (!catalog) catalog = Promise.all(['json', 'bin'].map(async type => {
    const response = await fetch('/studio/motions.' + type)
    if (!response.ok) throw new Error('Could not load motion samples.')
    return type === 'json' ? response.json() : new Int16Array(await response.arrayBuffer())
  })).then(([meta, data]) => {
    const stride = meta.joints.length * 3
    let cursor = 0
    const starts = meta.frames.map(count => { const start = cursor; cursor += count * stride; return start })
    if (cursor !== data.length) throw new Error('Incomplete motion data.')
    return { ...meta, stride, starts, data }
  }).catch(error => { catalog = null; throw error })
  return catalog
}

// The source action includes every frame, starting at zero. Interpolate between
// adjacent samples for smooth playback even when the display refreshes at 60 Hz.
function readPose(meta, move, time, pose) {
  const index = move - 1
  const exact = T.MathUtils.clamp(time * meta.fps, 0, meta.frames[index] - 1)
  const frame = Math.floor(exact), blend = exact - frame
  const from = meta.starts[index] + frame * meta.stride
  const to = frame + 1 < meta.frames[index] ? from + meta.stride : from
  const {data, units} = meta
  for (let i = 0; i < meta.joints.length; i++) {
    const v = pose[meta.joints[i]]
    for (let a = 0; a < 3; a++) {
      const offset = 3 * i + a
      v.setComponent(a, T.MathUtils.lerp(data[from + offset], data[to + offset], blend) / units)
    }
  }
}

function createMannequin(scene) {
  const body = new T.Group()
  scene.add(body)
  const finish = color => new T.MeshStandardMaterial({color, roughness: .43, metalness: .08})
  const porcelain = finish(0xe7e6f4), violet = finish(0xad95fd), joint = finish(0x665591)
  const sphere = new T.SphereGeometry(1, 24, 16)
  // Profiles are lathed about the local Y axis, from proximal joint to distal joint.
  const shell = profile => new T.LatheGeometry(profile.map(([y, x]) => new T.Vector2(x, y)), 28)
  const upper = shell([[-.49,0],[-.47,.64],[-.41,.93],[-.25,1],[.12,.89],[.37,.76],[.45,.55],[.46,0]])
  const lower = shell([[-.48,0],[-.44,.73],[-.32,.97],[-.16,1],[.28,.70],[.44,.51],[.46,0]])
  const chest = shell([[-.5,0],[-.49,.54],[-.43,.63],[-.13,.79],[.14,.95],[.31,1],[.41,.92],[.50,.34],[.50,0]])
  const skull = shell([[-.55,0],[-.50,.48],[-.36,.74],[-.12,.92],[.15,.99],[.29,.95],[.42,.78],[.51,.52],[.55,0]])
  const pieces = []
  const axis = new T.Vector3(0, 1, 0)
  const direction = new T.Vector3(), right = new T.Vector3(), forward = new T.Vector3(), basis = new T.Matrix4()
  function part(geometry, material, anchor, target, radius, depth = radius, widthAxis) {
    const mesh = new T.Mesh(geometry, material)
    body.add(mesh)
    pieces.push(p => {
      mesh.position.copy(p[anchor])
      if (!target) {
        mesh.scale.set(radius, radius, depth)
        return
      }
      mesh.position.lerp(p[target], .5)
      direction.subVectors(p[target], p[anchor])
      mesh.scale.set(radius, direction.length(), depth)
      direction.normalize()
      if (widthAxis) {
        if (widthAxis === 'head') {
          forward.subVectors(p.facing, p['spine.6'])
          right.crossVectors(direction, forward).normalize()
        } else {
          right.subVectors(p[widthAxis + 'L'], p[widthAxis + 'R']).normalize()
        }
        forward.crossVectors(right, direction).normalize()
        right.crossVectors(direction, forward).normalize()
        mesh.quaternion.setFromRotationMatrix(basis.makeBasis(right, direction, forward))
      } else mesh.quaternion.setFromUnitVectors(axis, direction)
    })
    return mesh
  }

  part(chest, violet, 'spine.0', 'spine.1', .148, .095, 'hip')
  part(upper, joint, 'hips', 'spine.3', .103, .08, 'hip')
  part(chest, porcelain, 'spine.2', 'spine.5', .185, .108, 'shoulder')
  part(upper, joint, 'spine.5', 'spine.6', .058)
  const head = part(skull, porcelain, 'jaw', 'crown', .087, .099, 'head')
  const visor = new T.Mesh(sphere, joint)
  visor.position.set(0, .055, .682)
  visor.scale.set(.85, .126, .36)
  head.add(visor)
  for (const side of ['L', 'R']) {
    const limb = (a, b, profile, color, radius) => part(profile, color, a + side, b + side, radius)
    for (const [name, radius] of [['shoulder',.061],['elbow',.042],['wrist',.029],['hip',.06],['knee',.05],['ankle',.036]]) {
      part(sphere, joint, name + side, null, radius)
    }
    limb('shoulder','elbow',upper, violet,.057)
    limb('elbow','wrist',lower, porcelain,.047)
    limb('wrist','fingers',upper, violet,.036)
    limb('hip','knee',upper, porcelain,.075)
    limb('knee','ankle',lower, violet,.06)
    limb('heel','toe',upper, porcelain,.05)
  }

  return p => {
    p.hips.lerpVectors(p.hipL, p.hipR, .5)
    p.jaw.lerpVectors(p['spine.6'], p.crown, -.24)
    for (const side of ['L','R']) {
      p['fingers' + side].lerpVectors(p['wrist' + side], p['palm' + side], 1.37)
      p['heel' + side].lerpVectors(p['ankle' + side], p['foot' + side], -.31)
      p['heel' + side].y -= .03
    }
    body.position.set(-p.hips.x, 0, -p.hips.z)
    for (const update of pieces) update(p)
    return body
  }
}

// In software-only browsers project the same sampled 3D segments into a 2D canvas.
function drawFallback(ctx, camera, body, extent) {
  const {width, height} = ctx.canvas
  const scale = height / extent
  ctx.clearRect(0, 0, width, height)
  const project = v => {
    v.project(camera)
    return [(v.x + 1) * width / 2, (1 - v.y) * height / 2, v.z]
  }
  const {x, z} = body.position
  ctx.strokeStyle = 'rgba(162,186,228,.12)'
  ctx.lineWidth = 1
  ctx.beginPath()
  for (let j = -10; j <= 10; j++) {
    const a = j * .25 + x % .25, b = j * .25 + z % .25
    ctx.moveTo(...project(new T.Vector3(a, 0, -2.5)))
    ctx.lineTo(...project(new T.Vector3(a, 0, 2.5)))
    ctx.moveTo(...project(new T.Vector3(-2.5, 0, b)))
    ctx.lineTo(...project(new T.Vector3(2.5, 0, b)))
  }
  ctx.stroke()
  body.updateMatrixWorld(true)
  const draw = body.children.map(mesh => {
    const offset = mesh.geometry.type === 'SphereGeometry' ? 0 : .5
    const a = project(mesh.localToWorld(new T.Vector3(0,-offset,0)))
    const b = project(mesh.localToWorld(new T.Vector3(0, offset,0)))
    const radius = scale * mesh.scale.x
    const base = mesh.material.color
    return {a,b,radius,base,z:a[2]+b[2]}
  })
  for (const {a,b,radius,base} of draw.sort((l,r) => r.z - l.z)) {
    const [x,y] = a, dx = b[0]-x, dy = b[1]-y
    ctx.save()
    ctx.translate(x + dx/2,y + dy/2)
    ctx.rotate(Math.atan2(dy,dx))
    const paint = ctx.createLinearGradient(0,-radius,0,radius)
    paint.addColorStop(0,base.clone().multiplyScalar(.46).getStyle())
    paint.addColorStop(.65,base.getStyle())
    paint.addColorStop(1,base.clone().multiplyScalar(.72).getStyle())
    ctx.fillStyle = paint
    ctx.beginPath()
    ctx.ellipse(0,0,Math.max(Math.hypot(dx,dy)/2,radius),radius,0,0,Math.PI*2)
    ctx.fill()
    ctx.restore()
  }
}

// With `gpu` the view is drawn with WebGPU. Starting it takes a moment, and
// nothing is drawn until it is ready.
function createView(canvas, {antialias, quality, shadows, gpu}) {
  let renderer = null, ctx = null, swap = null, waiting = !!gpu
  if (!gpu) {
    const gl = canvas.getContext('webgl2', {alpha:true, antialias, premultipliedAlpha:true})
    renderer = gl ? new T.WebGLRenderer({canvas, context:gl, alpha:true, antialias}) : null
    ctx = !renderer && canvas.getContext('2d')
  }
  const camera = new T.OrthographicCamera(-1,1,1,-1,.01,40)
  camera.position.set(3.45, 1.98, 4.45)
  camera.lookAt(0,.86,0)
  camera.updateMatrixWorld()
  const scene = new T.Scene()
  scene.add(new T.HemisphereLight(0xf5f8ff,0x8577ba,1.66))
  for (const [color, power, x, y, z] of [[0xfff9f5,2.13,-3,4,5],[0xd1c0ff,3.6,2,2,-3],[0xaccbff,.7,4,1,2]]) {
    const light = new T.DirectionalLight(color, power)
    light.position.set(x,y,z)
    scene.add(light)
  }
  const grid = new T.GridHelper(6,24,0xadc7eb,0xadc7eb)
  grid.material.transparent = true
  grid.material.opacity = .135
  grid.material.depthWrite = false
  grid.material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec2 floorPoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n floorPoint = (modelMatrix * vec4(position,1.)).xz;')
    shader.fragmentShader = 'varying vec2 floorPoint;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      'diffuseColor.a *= 1. - smoothstep(.9,2.7,length(floorPoint));\n #include <opaque_fragment>')
  }
  // The same fade for WebGPU.
  setNodeVersion(grid.material, {build({t, LineBasicNodeMaterial, shown}) {
    const node = new LineBasicNodeMaterial()
    node.copy(grid.material)
    node.opacityNode = t.materialOpacity.mul(t.float(1).sub(t.smoothstep(.9, 2.7, t.varying(t.positionWorld.xz).length())))
    node.outputNode = t.vec4(shown(t.output.rgb), t.output.a)
    return node
  }})
  scene.add(grid)
  const shade = new T.Mesh(
    new T.PlaneGeometry(1.25,.9),
    new T.ShaderMaterial({
      transparent:true, depthWrite:false,
      vertexShader:'varying vec2 p; void main(){p=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:'varying vec2 p; void main(){gl_FragColor=vec4(.025,.035,.08,.36*exp(-17.*dot(p,p)));}',
    })
  )
  // The same soft shadow for WebGPU. The WebGL shader writes display colours directly.
  setNodeVersion(shade.material, {build({t, MeshBasicNodeMaterial, shown}) {
    const node = new MeshBasicNodeMaterial({transparent:true, depthWrite:false, fog:false})
    const p = t.varying(t.uv().sub(.5))
    node.colorNode = t.vec4(shown(t.sRGBTransferEOTF(t.vec3(.025,.035,.08))), t.exp(t.dot(p,p).mul(-17)).mul(.36))
    return node
  }})
  shade.rotation.x = -Math.PI / 2
  shade.position.y = -.01
  shade.visible = shadows
  scene.add(shade)
  const setPose = createMannequin(scene)
  const pose = {}
  let meta, current = 2, seconds = 0, extent, closed = false, playing = false
  function draw() {
    if (waiting || !meta || !extent || !meta.frames[current - 1]) return
    readPose(meta,current,seconds,pose)
    const body = setPose(pose)
    grid.position.set(body.position.x % .25, -.015, body.position.z % .25)
    if (swap) swap.draw(scene, () => renderer.render(scene,camera))
    else if (renderer) renderer.render(scene,camera)
    else drawFallback(ctx,camera,body,extent)
  }
  function resize() {
    const {clientWidth:w,clientHeight:h} = canvas
    if (!w || !h) return
    const ratio = viewportRatio(quality,window.devicePixelRatio,playing)
    if (renderer) {
      if (renderer.getPixelRatio() !== ratio) renderer.setPixelRatio(ratio)
      renderer.setSize(w,h,false)
    } else {
      canvas.width = w * ratio
      canvas.height = h * ratio
    }
    extent = Math.max(h < 480 ? 2.96 : 2.58, 1.72*h/w)
    camera.right = extent * w/h/2
    camera.left = -camera.right
    camera.top = extent/2
    camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(canvas)
  if (gpu) Promise.all([createRenderer({webgpu:true, canvas, alpha:true, antialias}), import('./nodeMaterials.js')]).then(([made, nodes]) => {
    if (closed) return made.renderer.dispose()
    renderer = made.renderer
    if (made.kind === 'webgpu') swap = nodeSwap(nodes.nodeMaterial)
    canvas.dataset.renderer = made.kind
  }).catch(() => { ctx = canvas.getContext('2d') }).finally(() => {
    waiting = false
    if (!closed) resize()
  })
  return {
    load(data) {
      if (closed) return
      meta = data
      for (const name of [...data.joints,'hips','jaw','heelL','heelR','fingersL','fingersR']) pose[name] = new T.Vector3()
      draw()
    },
    update(move,time,play) {
      current = move
      seconds = time
      if (play !== playing && quality === 'auto') {
        playing = play
        return resize()
      }
      draw()
    },
    dispose() {
      closed = true
      observer.disconnect()
      const resources = new Set()
      scene.traverse(node => {
        if (node.geometry) resources.add(node.geometry)
        if (node.material) resources.add(node.material)
      })
      for (const item of resources) item.dispose()
      swap?.dispose()
      renderer?.dispose()
    },
  }
}

export default function Motion({move = 2, time = 0, playing = false, onError}) {
 const t=useText()
  const {antialias, quality, shadows, webgpu} = usePreferences()
  const gpu = !!webgpu && gpuCharacters()
  const canvas = useRef(null), viewer = useRef(null), report = useRef(onError), text = useRef(t)
  useLayoutEffect(() => { report.current = onError; text.current = t }, [onError, t])
  useLayoutEffect(() => {
    const view = viewer.current = createView(canvas.current, {antialias,quality,shadows,gpu})
    loadSamples().then(view.load).catch(error => {
      if (viewer.current === view) report.current?.(text.current(error.message))
    })
    return () => { view.dispose(); viewer.current = null }
  }, [antialias, quality, shadows, gpu])
  useLayoutEffect(() => { viewer.current?.update(move,time,playing) }, [move,time,playing,antialias,quality,shadows,gpu])
  return <canvas key={antialias+'|'+gpu} ref={canvas} aria-label={t('Brandon motion preview on a joint mannequin')}
    style={{display:'block',width:'100%',height:'100%'}} />
}
