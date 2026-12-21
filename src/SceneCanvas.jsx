import React,{useLayoutEffect,useRef} from 'react'
import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {TransformControls} from 'three/addons/controls/TransformControls.js'
import {createSceneAssembly} from './Scene.jsx'
import {usePreferences} from './preferences.jsx'
import {viewportRatio,frameGate} from './graphicsSettings.js'
import {createStudioLighting,snapshotCamera} from './studioLighting.js'
import {visibleInstances} from './sceneModel.js'
import {environmentAssembly} from './environmentPreview.js'
import {alignedPosition,dropPosition,geometryBounds,groundHeight,surfacePoint,surfacePosition} from './scenePlacement.js'
import {bottomY,constrainTransform,frameFace,frameScene,pickInstance,place,pointerRay,readPlacement,visibleBounds} from './scenePlacement.js'

// The grid follows the camera without moving the lines off their world
// coordinates. It never participates in fit, selection, lighting or export.
function groundGrid() {
  const material = new THREE.ShaderMaterial({
    transparent:true, depthWrite:false, side:THREE.DoubleSide,
    uniforms:{stepSize:{value:1}},
    vertexShader:`
      varying vec2 ground, offset;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.);
        ground = world.xz;
        offset = position.xz;
        gl_Position = projectionMatrix * viewMatrix * world;
      }`,
    fragmentShader:`
      varying vec2 ground, offset;
      uniform float stepSize;
      float lines(vec2 p) {
        vec2 width = max(fwidth(p), vec2(.000001));
        vec2 d = abs(fract(p-.5)-.5)/width;
        return (1.-min(1.,min(d.x,d.y))) * (1.-smoothstep(.3,1.,max(width.x,width.y)));
      }
      void main() {
        vec2 p = ground/stepSize;
        float grid = max(.20*lines(p), .44*lines(p/5.));
        vec2 axes = 1.-smoothstep(vec2(.25),vec2(1.4),abs(p)/max(fwidth(p),vec2(.000001)));
        vec3 color = mix(vec3(.72,.81,.93), vec3(1.,.52,.46),axes.y);
        color = mix(color,vec3(.41,.7,1.),axes.x);
        float alpha = max(grid,.7*max(axes.x,axes.y)) * (1.-smoothstep(.15,.94,length(offset)));
        gl_FragColor = vec4(color, alpha);
      }`,
  })
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2), material)
  grid.renderOrder = -1
  return grid
}

function createEditor(host, {quality,antialias,shadows,fps}, callbacks) {
  const renderer = new THREE.WebGLRenderer({alpha:true, antialias})
  renderer.setPixelRatio(viewportRatio(quality, window.devicePixelRatio))
  const canvas = renderer.domElement
  Object.assign(canvas.style,{display:'block',width:'100%',height:'100%',cursor:'grab'})
  canvas.setAttribute('aria-label','3D scene. Select an item, drag to orbit or scroll to zoom.')
  host.append(canvas)
  const scene = new THREE.Scene(), models = new THREE.Group()
  const camera = new THREE.PerspectiveCamera(35, 1, .001, 500)
  const grid = groundGrid()
  const box = new THREE.Box3Helper(new THREE.Box3(), 0xdbc4ff)
  Object.assign(box.material,{transparent:true, opacity:.6, depthWrite:false, toneMapped:false})
  const preview = new THREE.Box3Helper(new THREE.Box3(), 0x61ffd0)
  Object.assign(preview.material,{transparent:true, depthTest:false, depthWrite:false, toneMapped:false})
  preview.visible = false
  preview.renderOrder = 10
  const rulerStyle = {color:0xffdf80,transparent:true,depthTest:false,depthWrite:false,toneMapped:false}
  const ruler = new THREE.Line(new THREE.BufferGeometry(),new THREE.LineBasicMaterial(rulerStyle))
  const ends = new THREE.Points(ruler.geometry,new THREE.PointsMaterial({...rulerStyle,size:6,sizeAttenuation:false}))
  ruler.add(ends)
  ruler.frustumCulled = ends.frustumCulled = false
  ruler.renderOrder = ends.renderOrder = 9
  ruler.visible = false
  let footprint, hover, measureId
  const studio = createStudioLighting(scene,renderer,shadows)
  // The gizmo gets first refusal on pointer down, before OrbitControls.
  const gizmo = new TransformControls(camera,canvas)
  gizmo.setSize(.82)
  const orbit = new OrbitControls(camera,canvas)
  orbit.rotateSpeed = .72
  orbit.zoomSpeed = .8
  scene.add(models, camera, grid, box, preview, ruler, gizmo.getHelper())
  const entries = new Map(), ready = frameGate(fps)
  let state, frame, disposed = false, start, moving, press, loaded, issue, seconds = 0
  let autoFit = true, fitPending = true, focusId = null, movingLastFrame = false

  function draw() {
    if (disposed || frame) return
    frame = requestAnimationFrame(paint)
  }
  function publish() {
    const all = [...entries.values()]
    const complete = !!all.length && all.every(e => e.assembly.loaded())
    if (complete !== loaded) {
      loaded = complete
      callbacks.current.onReady?.(loaded)
    }
    const error = all.find(e => e.problem || e.necklace || e.piercing)
    const message = error ? error.item.name + ' — ' + (error.problem || error.necklace || error.piercing) : ''
    if (issue !== message) {
      issue = message
      callbacks.current.onIssue?.(issue)
    }
  }
  function add(item) {
    const root = new THREE.Group()
    const entry = {item, root}
    const notice = field => message => {
      if (entry[field] !== message) {
        entry[field] = message
        draw()
      }
    }
    function redraw(){
      if (autoFit && (!focusId || item.id === focusId)) fitPending = true
      draw()
    }
    entry.assembly = item.project.mode==='environment' ? environmentAssembly(studio,redraw) :
      createSceneAssembly({camera,studio,draw:redraw,report:notice('problem'),necklace:notice('necklace'),piercing:notice('piercing')})
    root.add(entry.assembly.models)
    models.add(root)
    entries.set(item.id, entry)
    return entry
  }
  function remove(id) {
    const entry = entries.get(id)
    if (entry.root === gizmo.object) gizmo.detach()
    entry.assembly.dispose()
    models.remove(entry.root)
    entries.delete(id)
    studio.invalidate()
  }
  function fit() {
    const subject = entries.get(state.project.active)
    if (state.view==='Face close-up' && subject && frameFace(camera,orbit,subject.root)) {
      fitPending = false
      return
    }
    const focused = entries.get(focusId)
    const bounds = visibleBounds(focused?.root ?? models)
    // A take can raise both hands well beyond the first frame's bounds.
    // Leave the camera fixed during playback, with space for the reach.
    if (state.duration) {
      for (const entry of entries.values()) {
        if (!entry.item.motion || (focused && entry !== focused)) continue
        const actor = visibleBounds(entry.root)
        if (!actor.isEmpty()) {
          const height = actor.max.y - actor.min.y
          actor.max.y += height * .19
          actor.expandByVector(new THREE.Vector3(.13 * height,0,.1 * height))
          bounds.union(actor)
        }
      }
    }
    if (state.playing || state.duration) {
      for (const entry of entries.values()) {
        if (!focused || entry === focused) entry.assembly.expandMotionBounds(bounds)
      }
    }
    frameScene(camera,orbit,bounds,state.view)
    fitPending = false
  }
  function paint(now) {
    frame = null
    if (disposed || !state) return
    if (!ready(now)) return draw()
    const buffering = state.duration && start == null && [...entries.values()].some(
      entry=>entry.item.motion && !entry.problem && !entry.assembly.loaded())
    if (state.playing && !buffering) {
      const offset = state.duration ? state.cursor : 0
      seconds = offset + (now - (start ??= now)) / 1000
      if (state.duration) seconds %= state.duration
    } else seconds = Math.min(state.cursor, state.duration)
    if (state.duration) {
      const voice = callbacks.current.onTime?.(seconds,state.playing&&!buffering)
      if (Number.isFinite(voice) && start != null) {
        // Carry the audio correction into the next frame. Once the sound
        // ends the remaining scene continues on the animation clock.
        start += (seconds-voice)*1000
        seconds = voice
      }
    }
    const elapsed = state.playing || state.duration ? seconds * 1000 : null
    let movingNow = false
    let render = () => renderer.render(scene, camera)
    for (const entry of entries.values()) {
      const {assembly} = entry
      assembly.prepare()
      if ((elapsed != null || movingLastFrame) && assembly.animate(elapsed)) movingNow = true
      if (entry.item.project.source === 'brandon') {
        const inner = render
        render = () => assembly.inspect(inner)
      }
    }
    if (movingNow || movingLastFrame) studio.invalidate()
    movingLastFrame = movingNow
    if (state.playing && movingNow && !buffering) draw()
    if (fitPending) fit()
    const active = state.duration && state.playing ? null : entries.get(state.project.active)
    if (active) box.box.copy(visibleBounds(active.root))
    box.visible = !!active && !box.box.isEmpty() && state.view!=='Face close-up'
    const reference = entries.get(measureId)
    ruler.visible = !!(active && reference && !state.surface && !state.playing)
    if (ruler.visible) ruler.geometry.setFromPoints([active.root.position,reference.root.position])
    // Raycast at most once per rendered frame during hover on dense meshes.
    if (hover && state.surface) previewSurface(hover)
    hover = null
    if (grid.visible) {
      const distance = camera.position.distanceTo(orbit.target)
      grid.position.set(orbit.target.x, 0, orbit.target.z)
      grid.scale.setScalar(3 * distance)
      grid.material.uniforms.stepSize.value = state.snapping?.position || 10 ** Math.floor(Math.log10(distance / 6))
    }
    studio.track(camera,models)
    render()
    publish()
  }

  function cancelDrag() {
    press = null
    if (!gizmo.dragging) return
    moving = null
    gizmo.reset()
    gizmo.pointerUp(null)
    studio.invalidate()
    draw()
  }
  function escape(e) {
    if (e.key === 'Escape' && moving) {
      e.preventDefault()
      cancelDrag()
    }
  }
  window.addEventListener('keydown', escape, true)
  canvas.addEventListener('pointercancel',cancelDrag)
  gizmo.addEventListener('change',draw)
  gizmo.addEventListener('dragging-changed',({value}) => { orbit.enabled = !value })
  gizmo.addEventListener('mouseDown',() => {
    moving = {entry:entries.get(state.project.active), changed:false}
  })
  gizmo.addEventListener('objectChange',() => {
    if (!moving) return
    moving.changed = true
    constrainTransform(moving.entry.root, gizmo.axis, moving.entry.item)
    studio.invalidate()
    draw()
  })
  gizmo.addEventListener('mouseUp',() => {
    if (moving?.changed) {
      const {root,item} = moving.entry
      callbacks.current.onTransform(item.id,readPlacement(root))
    }
    moving = null
  })
  function clearPreview() {
    hover = null
    if (!preview.visible) return
    preview.visible = false
    draw()
  }
  const cursor = () => {canvas.style.cursor = state?.surface ? 'crosshair' : 'grab'}
  orbit.addEventListener('change',() => {clearPreview();draw()})
  orbit.addEventListener('start',() => {canvas.style.cursor = 'grabbing'})
  orbit.addEventListener('end',cursor)
  canvas.addEventListener('wheel',() => {autoFit = false},{passive:true})
  const rayAt = (x,y) => pointerRay(camera,canvas.getBoundingClientRect(),x,y)
  function previewSurface(e) {
    const entry = entries.get(state.project.active)
    if (!entry?.assembly.loaded()) return null
    const hit = surfacePoint(rayAt(e.clientX,e.clientY),entries,entry.item.id)
    footprint ??= geometryBounds(entry.root)
    const position = surfacePosition(entry.root,footprint,hit)
    if (!position) {
      clearPreview()
      return null
    }
    preview.box.copy(footprint).translate(new THREE.Vector3(...position).sub(entry.root.position))
    preview.visible = true
    return position
  }
  canvas.addEventListener('pointerleave',clearPreview)
  canvas.addEventListener('pointerdown',e => {
    press = !gizmo.dragging && e.isPrimary && e.button === 0 ? e : null
  })
  canvas.addEventListener('pointermove',e => {
    if (state?.surface && !e.buttons) {
      hover = e
      draw()
    }
    if (e.buttons && (!press || Math.hypot(e.clientX-press.clientX,e.clientY-press.clientY)>4)) {
      press = null
      autoFit = false
    }
  })
  canvas.addEventListener('pointerup', e => {
    if (press?.pointerId !== e.pointerId) return
    press = null
    if (state.surface) {
      const position = previewSurface(e)
      if (position) callbacks.current.onTransform(state.project.active,{position})
      return
    }
    callbacks.current.onSelect?.(pickInstance(rayAt(e.clientX,e.clientY),entries))
  })

  function requestFit(id = null) {
    focusId = id
    autoFit = fitPending = true
    draw()
  }
  function update(next) {
    const previous = state
    state = next
    if (!state.playing || previous?.cursor !== state.cursor || previous?.duration !== state.duration) start = null
    grid.visible = state.grid
    studio.configure(state.lighting)
    const visible = visibleInstances(next.project)
    const ids = new Set(visible.map(item => item.id))
    if (moving && (moving.entry.item.id !== next.project.active || next.tool !== previous.tool || next.surface ||
        !ids.has(moving.entry.item.id))) cancelDrag()
    const empty = !entries.size
    const changed = entries.size !== ids.size || visible.some(item => !entries.has(item.id))
    for (const id of entries.keys()) if (!ids.has(id)) remove(id)
    for (const item of visible) {
      const current = entries.get(item.id)
      const entry = current ?? add(item)
      if (!current || entry.item !== item && moving?.entry !== entry) {
        place(entry.root, item)
        studio.invalidate()
      }
      if (!current || entry.item.project !== item.project || previous?.wire !== next.wire)
        entry.assembly.update({project:item.project,wire:next.wire})
      entry.item = item
    }
    if (previous?.view !== next.view || previous?.resetKey !== next.resetKey ||
        (next.view==='Face close-up' && previous?.project.active!==next.project.active) ||
        (changed && (autoFit || empty || !entries.size))) requestFit()
    else if (autoFit && (previous?.duration !== next.duration || (!next.duration && previous?.playing !== next.playing))) requestFit(focusId)
    const active = entries.get(next.project.active)
    if (previous?.surface !== next.surface) cursor()
    if (next.surface || previous?.surface) {
      clearPreview()
      footprint = null
    }
    gizmo.setTranslationSnap(next.snapping?.position || null)
    gizmo.setRotationSnap(next.snapping?.rotation ? THREE.MathUtils.degToRad(next.snapping.rotation) : null)
    if (!active || next.surface || next.tool === 'orbit' || (next.duration && next.playing)) gizmo.detach()
    else {
      if (gizmo.object !== active.root) gizmo.attach(active.root)
      gizmo.setMode(next.tool)
    }
    if (changed) publish()
    draw()
  }

  function resize() {
    const {clientWidth:width,clientHeight:height} = host
    if (!width || !height) return
    renderer.setSize(width,height,false)
    camera.aspect = width/height
    camera.updateProjectionMatrix()
    if (autoFit) fitPending = true
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  function dispose() {
    disposed = true
    cancelAnimationFrame(frame)
    observer.disconnect()
    window.removeEventListener('keydown', escape, true)
    for (const id of entries.keys()) remove(id)
    gizmo.dispose()
    orbit.dispose()
    studio.dispose()
    box.dispose()
    preview.dispose()
    ruler.geometry.dispose()
    ruler.material.dispose()
    ends.material.dispose()
    grid.geometry.dispose()
    grid.material.dispose()
    renderer.dispose()
    renderer.forceContextLoss()
    canvas.remove()
  }
  function readCamera() {
    if (!loaded || disposed || moving || fitPending) return null
    return snapshotCamera(camera, orbit.target, host.clientWidth, host.clientHeight)
  }
  const controls = {
    focus:requestFit,
    time:()=>seconds,
    measure(id) {
      measureId = id
      draw()
    },
    getModels(id) {
      const entry = entries.get(id)
      return entry?.assembly.loaded() ? entry.assembly.models : null
    },
    dropPoint:(x,y,flat=false) => dropPosition(rayAt(x,y),entries,flat,state.snapping?.position),
    align(id,reference,axis,edge) {
      const entry = entries.get(id), target = entries.get(reference)
      if (!entry?.assembly.loaded() || !target?.assembly.loaded()) return false
      const position = alignedPosition(entry.root,target.root,axis,edge)
      if (!position) return false
      callbacks.current.onTransform(id,{position})
      return true
    },
    ground(id) {
      const entry = entries.get(id)
      if (!entry?.assembly.loaded()) return
      const placement = readPlacement(entry.root)
      const target=entry.item.project.mode==='environment'?0:groundHeight(placement.position,entries)
      const y = placement.position[1] - bottomY(entry.root) + target
      if (!Number.isFinite(y) || Math.abs(y)>10000) return
      placement.position[1] = Number(y.toFixed(7))
      callbacks.current.onTransform(id,placement)
    }
  }
  return {update,readCamera,controls,dispose}
}

export default function SceneCanvas(props) {
  const {quality,antialias,shadows,fps} = usePreferences()
  const {project,lighting,wire,grid,playing,cursor=0,duration=0,tool,view,resetKey,controlsRef,onCameraReady,snapping,surface} = props
  const host = useRef(null), editor = useRef(null), callbacks = useRef(props)
  useLayoutEffect(() => {callbacks.current = props})
  useLayoutEffect(() => {
    try {
      editor.current = createEditor(host.current, {quality,antialias,shadows,fps}, callbacks)
    } catch {
      callbacks.current.onReady?.(false)
      callbacks.current.onIssue?.('3D preview needs WebGL 2. Enable hardware acceleration or use a different browser.')
      return
    }
    return () => {editor.current.dispose(); editor.current = null}
  }, [quality,antialias,shadows,fps])
  useLayoutEffect(() => {
    if (!editor.current) return
    if (controlsRef) controlsRef.current = editor.current.controls
    onCameraReady?.(editor.current.readCamera)
    return () => {
      if (controlsRef) controlsRef.current = null
      onCameraReady?.(null)
    }
  }, [controlsRef,onCameraReady,quality,antialias,shadows,fps])
  useLayoutEffect(() => {
    editor.current?.update({project,lighting,wire,grid,playing,cursor,duration,tool,view,resetKey,snapping,surface})
  }, [project,lighting,wire,grid,playing,cursor,duration,tool,view,resetKey,snapping,surface,quality,antialias,shadows,fps])
  return <div ref={host} className="sceneMount" style={{width:'100%',height:'100%',overflow:'hidden'}}/>
}
