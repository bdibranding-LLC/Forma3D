import React,{useLayoutEffect,useRef,useState} from 'react'
import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {cameraKeyHint,cameraKeys,pageText} from './cameraKeys.js'
import {TransformControls} from 'three/addons/controls/TransformControls.js'
import {createSceneAssembly,sceneObjectPool} from './Scene.jsx'
import {createRenderer} from './gpuRenderer.js'
import {nodeSwap} from './nodeSwap.js'
import {setNodeVersion} from './nodeEdits.js'
import {usePreferences} from './preferences.jsx'
import {viewportResolution} from './graphicsSettings.js'
import {poseGate,sceneFrames} from './sceneFrames.js'
import {frameStats} from './frameStats.js'
import ContextRecovery from './ContextRecovery.jsx'
import {sceneBatches} from './sceneBatches.js'
import {createStudioLighting,snapshotCamera} from './studioLighting.js'
import {cameraBox,recallCamera} from './sceneCameras.js'
import {visibleInstances} from './sceneModel.js'
import {takeTime} from './takeTiming.js'
import {createChoreography} from './sceneChoreography.js'
import {sceneDynamics} from './sceneDynamics.js'
import {playerControl} from './playerControl.js'
import {atmosphere} from './atmosphere.js'
import {cameraCuts} from './director.js'
import {directCamera,lensFov,lensSample,filmPose} from './directorCamera.js'
import {filmFinish} from './filmFinish.js'
import {isScanPortrait} from './scanPortrait.js'
import {scanGroundShadow} from './walkPlayback.js'
import {scanLoop} from './scanPerformance.js'
import {paintScan,scanDraft,watchScanDraft} from './scanPreview.js'
import {scanFocus} from './scanFocus.js'
import {surfaceWeather} from './weatherSurfaces.js'
import {environmentAssembly} from './environmentPreview.js'
import {alignedPosition,dropPosition,geometryBounds,groundHeight,previewSceneMove,surfacePoint,surfacePosition} from './scenePlacement.js'
import {bottomY,constrainTransform,frameFace,frameScan,frameScene,pickInstance,place,placementBounds,pointerRay,readPlacement} from './scenePlacement.js'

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
  // The same grid for WebGPU. Keep the numbers in step with the shader above.
  setNodeVersion(material, {build({t, MeshBasicNodeMaterial, shown}) {
    const node = new MeshBasicNodeMaterial({transparent:true, depthWrite:false, side:THREE.DoubleSide, toneMapped:false, fog:false})
    const tiny = t.vec2(.000001)
    const lines = p => {
      const width = t.max(t.fwidth(p), tiny)
      const d = t.fract(p.sub(.5)).sub(.5).abs().div(width)
      return t.float(1).sub(t.min(1, t.min(d.x, d.y))).mul(t.float(1).sub(t.smoothstep(.3, 1, t.max(width.x, width.y))))
    }
    const p = t.varying(t.positionWorld.xz).div(t.reference('value', 'float', material.uniforms.stepSize))
    const offset = t.varying(t.positionLocal.xz)
    const grid = t.max(lines(p).mul(.20), lines(p.div(5)).mul(.44))
    const axes = t.float(1).sub(t.smoothstep(t.vec2(.25), t.vec2(1.4), p.abs().div(t.max(t.fwidth(p), tiny))))
    const color = t.mix(t.mix(t.vec3(.72,.81,.93), t.vec3(1,.52,.46), axes.y), t.vec3(.41,.7,1), axes.x)
    const alpha = t.max(grid, t.max(axes.x, axes.y).mul(.7)).mul(t.float(1).sub(t.smoothstep(.15, .94, offset.length())))
    // The WebGL shader writes display colours directly.
    node.colorNode = t.vec4(shown(t.sRGBTransferEOTF(color)), alpha)
    return node
  }})
  const grid = new THREE.Mesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2), material)
  grid.renderOrder = -1
  return grid
}

// `gpu` is {renderer, nodeMaterial, filmFinish, scanFocus, displayFog, displayColor} when the view is
// drawn with WebGPU: a started renderer and the WebGPU versions of the effects.
function createEditor(host, {quality,antialias,shadows,fps,gpu}, callbacks) {
  const renderer = gpu?.renderer ?? new THREE.WebGLRenderer({alpha:true, antialias})
  // With WebGPU, materials that carry shader edits are drawn as their node versions.
  const swap = gpu ? nodeSwap(gpu.nodeMaterial) : null
  // WebGPU fog is mixed the way WebGL mixes it, so both renderers look alike.
  const fogNode = gpu?.displayFog?.(renderer)
  function drawScene() {
    if (!swap) return renderer.render(scene, camera)
    if (fogNode) scene.fogNode = fogNode(scene.fog)
    swap.draw(scene, () => renderer.render(scene, camera))
  }
  const frames = sceneFrames(fps,(now,changed)=>{frameStats.begin(renderer);return advance(now,changed)},
    playing=>{try{paint(playing)}finally{frameStats.end(renderer)}})
  // look() redraws for a camera move. draw() also poses the actors again.
  const pose = poseGate(), look = frames.draw
  const draw = () => {pose.invalidate();look()}
  const stopDraft = watchScanDraft(draw)
  const resolution = viewportResolution(renderer,quality,look)
  resolution.apply()
  const canvas = renderer.domElement
  Object.assign(canvas.style,{display:'block',width:'100%',height:'100%',cursor:'grab'})
  canvas.setAttribute('aria-label',pageText()('3D scene. Select an item, drag to orbit or scroll to zoom.')+cameraKeyHint())
  host.append(canvas)
  const scene = new THREE.Scene(), models = new THREE.Group()
  const camera = new THREE.PerspectiveCamera(35, 1, .001, 500)
  const grid = groundGrid()
  const box = new THREE.Box3Helper(new THREE.Box3(), 0xdbc4ff)
  const otherBoxes = []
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
  const finish = (gpu?.filmFinish ?? filmFinish)(renderer)
  const surfaces = surfaceWeather()
  // The gizmo gets first refusal on pointer down, before OrbitControls.
  const gizmo = new TransformControls(camera,canvas)
  gizmo.setSize(.82)
  const orbit = new OrbitControls(camera,canvas)
  const weather = atmosphere(scene,draw,renderer,orbit.target)
  orbit.rotateSpeed = .72
  orbit.zoomSpeed = .8
  scene.add(models, camera, grid, box, preview, ruler, gizmo.getHelper())
  const entries = new Map()
  const objects = sceneObjectPool()
  const batches = sceneBatches(scene, renderer.capabilities?.maxAttributes ?? 16)
  let state, disposed = false, start, moving, press, loaded, issue, seconds = 0
  let autoFit = true, fitPending = true, focusId = null
  let motionProblem = '', cuts = [], rendering = false, deferred
  const actions = createChoreography({draw,report:message=>{motionProblem=message;draw()}})
  const dynamics = sceneDynamics()
  let driver,live,portraitFocus,tracking

  function publish() {
    const all = [...entries.values()]
    const complete = !!all.length && actions.ready() && all.every(e => e.assembly.loaded())
    if (complete !== loaded) {
      loaded = complete
      callbacks.current.onReady?.(loaded)
    }
    const error = all.find(e => e.problem || e.necklace || e.piercing)
    const message = error ? error.item.name + ' — ' + (error.problem || error.necklace || error.piercing) : motionProblem
    if (issue !== message) {
      issue = message
      callbacks.current.onIssue?.(issue)
    }
  }
  function add(item) {
    const root = new THREE.Group()
    const bounds = placementBounds(root)
    const lighting = studio.placement(root,bounds.invalidate)
    const entry = {item, root, lighting, bounds}
    const notice = field => message => {
      if (entry[field] !== message) {
        entry[field] = message
        draw()
      }
    }
    function redraw(){
      // A new model or pivot edit needs the current pose even while paused.
      entry.elapsed = undefined
      bounds.invalidate()
      if (entry.item.project.mode === 'object') batches.invalidate()
      if (state.project.active === item.id) footprint = null
      if (autoFit && (!focusId || item.id === focusId)) fitPending = true
      draw()
    }
    entry.assembly = item.project.mode==='environment' ? environmentAssembly(lighting,redraw) :
      createSceneAssembly({camera,studio:lighting,objects,draw:redraw,report:notice('problem'),necklace:notice('necklace'),piercing:notice('piercing')})
    root.add(entry.assembly.models)
    models.add(root)
    entries.set(item.id, entry)
    return entry
  }
  function remove(id) {
    const entry = entries.get(id)
    entry.contact?.dispose()
    dynamics.reset(entry)
    if (entry.root === gizmo.object) gizmo.detach()
    if (entry.item.project.mode === 'object') batches.invalidate()
    entry.assembly.dispose()
    models.remove(entry.root)
    entries.delete(id)
    entry.lighting.invalidate()
  }
  function fit() {
    const subject = entries.get(state.project.active)
    tracking=null
    if(state.follow&&subject?.assembly.loaded()){
      const c=state.project.atmosphere?.cinema
      const fov=c?.enabled&&c.lens?lensFov(c.lens):camera.fov
      tracking=frameScan(camera,orbit,subject.root,state.view==='Face close-up',fov)
      if(tracking){fitPending=false;return}
    }
    if (state.view==='Face close-up' && subject && frameFace(camera,orbit,subject.root)) {
      fitPending = false
      return
    }
    const focused = entries.get(focusId)
    const bounds = new THREE.Box3()
    for (const entry of entries.values()) {
      if (!focused || entry === focused) bounds.union(entry.bounds.read().bounds)
    }
    // A take can raise both hands well beyond the first frame's bounds.
    // Leave the camera fixed during playback, with space for the reach.
    if (state.duration) {
      for (const entry of entries.values()) {
        if (!entry.item.motion || (focused && entry !== focused)) continue
        const actor = entry.bounds.read().bounds.clone()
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
  function advance(now, changed) {
    if (!state || rendering) return false
    if(driver){
      live=driver.advance(now)
      pose.invalidate()
      seconds=live.time
      samplePose(seconds,seconds*1000,changed)
      callbacks.current.onDriveTime?.(seconds)
      changed()
      return seconds<180
    }
    const buffering = state.duration && start == null && (actions.pending() || [...entries.values()].some(
      entry=>!entry.problem && !entry.assembly.loaded()))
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
    if (pose.due(seconds, elapsed)) samplePose(seconds, elapsed, changed)
    if ((state.directed||state.project.atmosphere?.enabled||state.project.atmosphere?.cinema?.enabled) && state.playing) changed()
    // All actors can be holding poses between staggered takes. The playhead
    // and audio must keep advancing until the next take or the scene loop.
    return state.playing && !buffering
  }
  function samplePose(time,elapsed,changed) {
    const modify = entry => {movedPlacement(entry);changed()}
    actions.restore(modify)
    for (const entry of entries.values()) {
      const {assembly} = entry
      assembly.prepare()
      const take = entry.item.motion
      const local = take && elapsed != null ? takeTime(take,time) * 1000 : elapsed
      if (entry.elapsed !== local) {
        entry.elapsed = local
        if (assembly.animate(local)) {
          entry.lighting.invalidate()
          changed()
        }
      }
    }
    if (driver){
      const entry=driver.entry,original=entry.item
      entry.item={...original,performance:{...original.performance,drive:driver.take(),path:[],ground:false}}
      try{actions.apply(entries,time,modify)}finally{entry.item=original}
    }else if (!moving) actions.apply(entries,time,modify)
    dynamics.apply(entries,time,state.project.director?.dynamics,modify)
  }
  // On automatic quality, hair is drawn with fewer, wider strands for as
  // long as the picture is at its lower moving resolution.
  let thinned = false
  function thin(on) {
    if (on === thinned) return
    thinned = on
    for (const entry of entries.values()) entry.root?.traverse(node => node.userData.drag?.(on,true))
  }
  function paint(playing) {
    if (!state || rendering) return
    thin(resolution.apply(playing))
    if (fitPending) fit()
    let pose
    if (driver)driver.follow(camera,orbit.target)
    else if (state.directed) pose=directCamera(camera,orbit.target,state.project.cameraViews,cuts,entries,seconds)
    else if (tracking&&state.follow){
      const point=tracking.point(),delta=point.clone().sub(tracking.anchor)
      tracking.anchor.copy(point)
      camera.position.add(delta)
      orbit.target.add(delta)
      camera.updateMatrixWorld()
    }
    if(state.scanActor)scanDepth()
    const active = driver || state.directed || (state.duration && state.playing) ? null : entries.get(state.project.active)
    if (active) box.box.copy(active.bounds.read().bounds)
    box.visible = !!active && !box.box.isEmpty() && state.view!=='Face close-up' && !state.follow
    // Individual outlines keep unselected objects between members distinct.
    const extra = active && state.view!=='Face close-up' ? state.selection?.slice(1) : null
    for (const helper of otherBoxes) helper.visible = false
    extra?.forEach((id,i)=>{
      const entry = entries.get(id)
      if (!entry) return
      if (!otherBoxes[i]) {
        const helper = new THREE.Box3Helper(new THREE.Box3(),0x7bd7f5)
        Object.assign(helper.material,{transparent:true,opacity:.75,depthWrite:false,toneMapped:false})
        scene.add(helper)
        otherBoxes.push(helper)
      }
      const helper = otherBoxes[i]
      helper.box.copy(entry.bounds.read().bounds)
      helper.visible = !helper.box.isEmpty()
    })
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
    const c=state.project.atmosphere?.cinema
    if(c?.enabled&&!driver?.scan){
      const base=camera.clone()
      try{filmPose(camera,c,seconds);renderScene(seconds,pose)}finally{camera.copy(base,false)}
    }else renderScene()
    publish()
  }
  // A portrait needs to resolve the fraction of a millimetre separating
  // the moving lid from the iris. Do this before any aperture jitter.
  function scanDepth(){
    const near=Math.min(.045,camera.position.distanceTo(orbit.target)*.014)
    if(camera.near<near){
      camera.near=near
      camera.updateProjectionMatrix()
    }
  }
  function renderScene(time=seconds,pose){
    if(shadows)for(const entry of entries.values()){
      const {root,item}=entry
      const onTrail=state.scanPortrait&&state.scanFloor&&entry.assembly.loaded()&&
       Math.abs(root.position.y)<.001&&!root.rotation.x&&!root.rotation.z&&item.project.files?.some(f=>f.enabled&&scanLoop(f))
      if(onTrail){
        entry.contact??=scanGroundShadow(root,scene)
        entry.contact?.update()
      }else if(entry.contact){
        entry.contact.dispose()
        entry.contact=null
      }
    }
    studio.track(camera,models)
    weather.sample(state.project.atmosphere,time,camera)
    surfaces.update(models,state.project.atmosphere,time)
    const draft = !rendering && !driver && scanDraft(true)
    const preview = draft && entries.get(draft.itemId)
    const subject = preview?.item?.project.files?.some(f=>f.key===draft.key) ? preview.root : null
    let render = () => paintScan(draft,subject,time,drawScene,preview?.item?.performance?.drive)
    for (const {item,assembly} of entries.values()) {
      if (item.project.source !== 'brandon') continue
      const inner = render
      render = () => assembly.inspect(inner)
    }
    // Small, distant props are drawn from lighter copies, except in a final render.
    // Size is judged as it appears on the display, not in the supersampled buffer.
    const detail = rendering ? null : {camera, height: canvas.clientHeight * Math.min(window.devicePixelRatio || 1, 1.5)}
    const ev=renderer.toneMappingExposure,c=state.project.atmosphere?.cinema
    if(c?.enabled)renderer.toneMappingExposure=ev*2**c.ev
    try{
      if(!rendering && state.scanPortrait && c?.enabled && pose?.aperture>0){
        portraitFocus??=(gpu?.scanFocus ?? scanFocus)(renderer)
        portraitFocus.render(camera,pose,()=>batches.render(entries,render,detail))
      }else batches.render(entries,render,detail)
      finish.apply(c,time)
    }
    finally{renderer.toneMappingExposure=ev}
  }

  function movedPlacement(entry) {
    if (!entry) return
    entry.lighting.invalidate()
    batches.move(entry)
  }
  function invalidateDrag() {
    if (moving?.group) {
      for (const id of moving.group) movedPlacement(entries.get(id))
    } else movedPlacement(moving?.entry)
  }
  function cancelDrag() {
    press = null
    if (!gizmo.dragging) return
    if (moving?.group) previewSceneMove(moving.scene,moving.group,entries,null)
    invalidateDrag()
    moving = null
    gizmo.reset()
    gizmo.pointerUp(null)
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
    actions.restore(movedPlacement)
    const group = state.selection?.length>1 && state.tool==='translate' ? state.selection : null
    moving = {entry:entries.get(state.project.active), scene:state.project, group, changed:false}
  })
  gizmo.addEventListener('objectChange',() => {
    if (!moving) return
    resolution.interact()
    moving.changed = true
    if (moving.group) {
      const target = readPlacement(moving.entry.root).position
      const patch = previewSceneMove(moving.scene,moving.group,entries,target,state.snapping.position)
      moving.target = patch ? target : null
    } else constrainTransform(moving.entry.root, gizmo.axis, moving.entry.item)
    invalidateDrag()
    draw()
  })
  gizmo.addEventListener('mouseUp',() => {
    if (moving?.changed) {
      const {root,item} = moving.entry
      if (moving.group) callbacks.current.onGroupMove(moving.target)
      else callbacks.current.onTransform(item.id,readPlacement(root))
    }
    moving = null
    draw()
  })
  function clearPreview() {
    hover = null
    if (!preview.visible) return
    preview.visible = false
    draw()
  }
  const cursor = () => {canvas.style.cursor = state?.surface ? 'crosshair' : 'grab'}
  orbit.addEventListener('change',() => {
    if (canvas.style.cursor==='grabbing' && !restoring) resolution.interact()
    if (state?.shot && !state.directed && !restoring) callbacks.current.onCameraMove?.()
    clearPreview()
    // fit() already applies its orbit change in the current paint.
    if (!fitPending && !restoring) look()
  })
  orbit.addEventListener('start',() => {canvas.style.cursor = 'grabbing'})
  orbit.addEventListener('end',cursor)
  canvas.addEventListener('wheel',() => {autoFit = false},{passive:true})
  const releaseKeys = cameraKeys(canvas,camera,orbit,() => {autoFit = false})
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
    press = !driver && !state?.directed && (!gizmo.dragging || e.shiftKey) && e.isPrimary && e.button === 0 ? e : null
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
    const shift = press.shiftKey || e.shiftKey
    press = null
    if (state.surface) {
      const position = previewSurface(e)
      if (position) callbacks.current.onTransform(state.project.active,{position})
      return
    }
    callbacks.current.onSelect?.(pickInstance(rayAt(e.clientX,e.clientY),entries),shift)
  })

  function requestFit(id = null) {
    focusId = id
    autoFit = fitPending = true
    draw()
  }
  let restoring = false
  function update(next) {
    if (rendering) {deferred=next;return}
    const previous = state
    actions.restore(movedPlacement)
    if(previous?.project.director?.dynamics!==next.project.director?.dynamics)dynamics.clear()
    cuts = cameraCuts(next.project)
    next.directed = next.view==='Director' && !!cuts.length
    next.follow = ['Follow body','Face close-up'].includes(next.view)&&next.project.instances.some(i=>
      i.enabled&&i.id===next.project.active&&i.project.files?.some(f=>f.enabled&&scanLoop(f)))
    if(!next.follow)tracking=null
    next.scanPortrait = next.directed && !next.wire && isScanPortrait(next.project)
    next.scanActor = next.project.instances.some(i=>i.enabled&&i.project.files?.some(f=>f.enabled&&scanLoop(f)))
    next.scanFloor = next.scanPortrait&&next.project.instances.some(i=>i.enabled&&i.project.environment?.canopy&&
      !i.position.some(Boolean)&&!i.rotation.some(Boolean)&&i.scale===1)
    if(!next.scanPortrait && portraitFocus){portraitFocus.dispose();portraitFocus=null}
    if (next.directed) next.surface=false
    state = next
    if (!state.playing || previous?.cursor !== state.cursor || previous?.duration !== state.duration) start = null
    grid.visible = state.grid && !state.directed && !state.follow
    orbit.enabled = !state.directed && !moving
    weather.clear()
    studio.configure(state.lighting)
    const visible = visibleInstances(next.project)
    const ids = new Set(visible.map(item => item.id))
    if (moving && (moving.entry.item.id !== next.project.active || next.tool !== previous.tool || next.surface || next.playing ||
        (moving.group && (moving.scene!==next.project || moving.group!==next.selection)) ||
        !ids.has(moving.entry.item.id))) cancelDrag()
    const empty = !entries.size
    const changed = entries.size !== ids.size || visible.some(item => !entries.has(item.id))
    for (const id of entries.keys()) if (!ids.has(id)) remove(id)
    for (const item of visible) {
      const current = entries.get(item.id)
      const entry = current ?? add(item)
      if (current && !!entry.item.attachment !== !!item.attachment) batches.invalidate()
      if (!current || entry.item !== item && moving?.entry !== entry) {
        place(entry.root, item)
        movedPlacement(entry)
      }
      if (!current || entry.item.project !== item.project || previous?.wire !== next.wire) {
        entry.contact?.dispose()
        entry.contact=null
        dynamics.reset(entry)
        entry.assembly.update({project:item.project,wire:next.wire})
      }
      entry.item = item
    }
    if (next.shot) {
      if (next.shot !== previous?.shot || previous?.resetKey !== next.resetKey || previous?.directed !== next.directed) {
        autoFit = fitPending = false
        focusId = null
        restoring = true
        recallCamera(next.shot,camera,orbit)
        restoring = false
        resize()
      }
    } else if (previous?.shot || previous?.view !== next.view || previous?.resetKey !== next.resetKey ||
        ((next.view==='Face close-up'||next.follow) && previous?.project.active!==next.project.active) ||
        (next.follow&&previous?.project.instances.find(i=>i.id===next.project.active)?.project!==
          next.project.instances.find(i=>i.id===next.project.active)?.project) ||
        (changed && (autoFit || empty || !entries.size))) {
      if (previous?.shot) {
        camera.fov = 35
        resize()
      }
      requestFit()
    }
    else if (autoFit && (previous?.duration !== next.duration || (!next.duration && previous?.playing !== next.playing))) requestFit(focusId)
    const active = entries.get(next.project.active)
    if(driver&&(!next.driving||driver.entry!==active)){
      driver.dispose()
      driver=null
      camera.fov=35
      requestFit()
    }
    if(next.driving&&active){
      driver??=playerControl(active,entries)
      orbit.enabled=grid.visible=autoFit=fitPending=false
      camera.near=.015
      camera.far=2000
      camera.fov=46
      camera.updateProjectionMatrix()
    }
    if (previous?.surface !== next.surface) cursor()
    if (next.surface || previous?.surface) {
      clearPreview()
      footprint = null
    }
    gizmo.setTranslationSnap(next.snapping?.position || null)
    gizmo.setRotationSnap(next.snapping?.rotation ? THREE.MathUtils.degToRad(next.snapping.rotation) : null)
    if (!active || driver || next.directed || next.follow || next.surface || next.tool === 'orbit' || (next.duration && next.playing)) gizmo.detach()
    else {
      if (gizmo.object !== active.root) gizmo.attach(active.root)
      gizmo.setMode(next.tool)
    }
    if (changed) publish()
    draw()
  }

  function resize() {
    if (rendering) return
    const {clientWidth:w,clientHeight:h} = host
    if (!w || !h) return
    const {width,height,aspect} = cameraBox(state?.shot,w,h)
    if (!width || !height) return
    canvas.style.width = state?.shot ? width+'px' : '100%'
    canvas.style.height = state?.shot ? height+'px' : '100%'
    renderer.setSize(width,height,false)
    camera.aspect = aspect
    camera.updateProjectionMatrix()
    if (autoFit) fitPending = true
    draw()
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()
  function dispose() {
    disposed = true
    stopDraft()
    driver?.dispose()
    weather.dispose()
    actions.dispose()
    dynamics.clear()
    resolution.dispose()
    frames.dispose()
    observer.disconnect()
    window.removeEventListener('keydown', escape, true)
    batches.dispose()
    for (const id of entries.keys()) remove(id)
    gizmo.dispose()
    releaseKeys()
    orbit.dispose()
    studio.dispose()
    box.dispose()
    for (const helper of otherBoxes) helper.dispose()
    preview.dispose()
    ruler.geometry.dispose()
    ruler.material.dispose()
    ends.material.dispose()
    grid.geometry.dispose()
    grid.material.dispose()
    surfaces.clear()
    portraitFocus?.dispose()
    finish.dispose()
    swap?.dispose()
    renderer.dispose()
    renderer.forceContextLoss?.()
    canvas.remove()
  }
  function readCamera() {
    if (!loaded || disposed || moving || fitPending || rendering) return null
    const snapshot = snapshotCamera(camera, orbit.target, state.shot?.width ?? host.clientWidth, state.shot?.height ?? host.clientHeight)
    if (snapshot && state.duration) {
      // A seek can arrive between paints. Never submit the prior pose with a new playhead.
      if (!state.playing && seconds !== Math.min(state.cursor,state.duration)) return null
      snapshot.playback = {supported:callbacks.current.canRenderFrame && !issue,
        playing:state.playing,seconds:state.playing ? null : seconds}
    }
    return snapshot
  }
  function beginMovie(options) {
    if (!loaded || disposed || moving || fitPending || issue || rendering || !actions.ready())
      throw Error(issue || 'Wait for the scene and its animations to finish loading.')
    const {width,height,directed,background}=options
    weather.clear()
    const view={...snapshotCamera(camera,orbit.target,width,height),wire:state.wire,lighting:state.lighting,antialias,shadows,hdr:weather.token()}
    const original=camera.clone(),target=orbit.target.clone(),prior=scene.background
    const overlays=[grid,box,preview,ruler,gizmo.getHelper(),...otherBoxes]
    const visibility=overlays.map(o=>o.visible)
    function close(){
      if(disposed||!rendering)return
      actions.restore(movedPlacement)
      dynamics.clear()
      for(const entry of entries.values())entry.elapsed=undefined
      overlays.forEach((o,i)=>{o.visible=visibility[i]})
      camera.copy(original,false)
      orbit.target.copy(target)
      weather.clear()
      scene.background=prior
      scene.backgroundNode=null
      orbit.enabled=!state.directed
      rendering=false
      thin(resolution.apply(false))
      resize()
      if(deferred){const next=deferred;deferred=null;update(next)}
      draw()
    }
    rendering=true
    // A movie always carries every strand, even when started mid-orbit.
    thin(false)
    orbit.enabled=false
    try{
      dynamics.clear()
      overlays.forEach(o=>{o.visible=false})
      scene.background=new THREE.Color(background)
      // WebGPU would tone map the chosen colour; WebGL shows it as picked.
      if(gpu?.displayColor)scene.backgroundNode=gpu.displayColor(renderer,scene.background)
      renderer.setPixelRatio(1)
      renderer.setSize(width,height,false)
      camera.aspect=width/height
      camera.updateProjectionMatrix()
      return {view,close,sample(time,index,count,reused){
        if(disposed||renderer.getContext().isContextLost?.())throw Error('The 3D scene closed or the graphics device was lost.')
        samplePose(time,time*1000,()=>{})
        if(!actions.ready())throw Error(motionProblem||'A motion clip is still loading.')
        if(reused)return
        if(!directed&&(tracking||state.project.atmosphere?.cinema?.enabled)){
          camera.copy(original,false)
          camera.aspect=width/height
          if(tracking){
            const delta=tracking.point().sub(tracking.anchor)
            camera.position.add(delta)
            orbit.target.copy(target).add(delta)
            camera.updateProjectionMatrix()
            camera.updateMatrixWorld()
          }
        }
        const pose=directed?directCamera(camera,orbit.target,state.project.cameraViews,cuts,entries,time):null
        if(state.scanActor)scanDepth()
        filmPose(camera,state.project.atmosphere?.cinema,time)
        lensSample(camera,pose,index,count)
        renderScene(time)
        return canvas
      }}
    }catch(error){close();throw error}
  }
  const controls = {
    beginMovie,
    hdri:weather.link,
    recording:()=>driver?.take(),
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
      actions.restore(movedPlacement)
      draw()
      const placement = readPlacement(entry.root)
      const target=entry.item.project.mode==='environment'?0:groundHeight(placement.position,entries)
      const y = placement.position[1] - bottomY(entry.root) + target
      if (!Number.isFinite(y) || Math.abs(y)>10000) return
      placement.position[1] = Number(y.toFixed(7))
      callbacks.current.onTransform(id,placement)
    }
  }
  // Resolution, the frame cap and shadows change in place, keeping every
  // loaded model.
  function setGraphics({quality,fps,shadows:next=shadows}) {
    resolution.setQuality(quality)
    frames.limit(fps)
    if(next!==shadows){
      shadows=next
      studio.setShadows(next)
      if(!next)for(const entry of entries.values()){
        entry.contact?.dispose()
        entry.contact=null
      }
    }
    draw()
  }
  return {update,readCamera,controls,setGraphics,dispose}
}

export default function SceneCanvas(props) {
  return <ContextRecovery><SceneCanvasView {...props}/></ContextRecovery>
}
function SceneCanvasView(props) {
  const {shot,selection,driving} = props
  const {quality,antialias,shadows,fps,webgpu} = usePreferences()
  const gpu = !!webgpu
  const [started, start] = useState(0)
  const {project,lighting,wire,grid,playing,cursor=0,duration=0,tool,view,resetKey,controlsRef,onCameraReady,snapping,surface} = props
  const host = useRef(null), editor = useRef(null), callbacks = useRef(props)
  useLayoutEffect(() => {callbacks.current = props})
  useLayoutEffect(() => {
    let closed = false
    function open(gpu) {
      try {
        editor.current = createEditor(host.current, {quality,antialias,shadows,fps,gpu}, callbacks)
        host.current.dataset.renderer = gpu ? 'webgpu' : 'webgl'
      } catch {
        callbacks.current.onReady?.(false)
        callbacks.current.onIssue?.('3D preview needs WebGL 2. Enable hardware acceleration or use a different browser.')
      }
    }
    if (gpu) {
      // Starting WebGPU takes a moment. The other effects run again once the
      // editor exists. A WebGL result is released and made the usual way.
      Promise.all([createRenderer({webgpu:true, alpha:true, antialias}),
        import('./nodeMaterials.js').catch(() => null), import('./screenNodes.js').catch(() => null)]).then(([{renderer,kind},nodes,screen]) => {
        const ready = kind === 'webgpu' && nodes && screen
        if (closed || !ready) {
          renderer.dispose()
          renderer.forceContextLoss?.()
        }
        if (closed) return
        open(ready ? {renderer, nodeMaterial:nodes.nodeMaterial, filmFinish:screen.filmFinish, scanFocus:screen.scanFocus, displayFog:screen.displayFog, displayColor:screen.displayColor} : undefined)
        start(n => n + 1)
      })
    } else open()
    return () => {closed = true; editor.current?.dispose(); editor.current = null}
  }, [antialias, gpu])
  useLayoutEffect(() => {
    editor.current?.setGraphics({quality,fps,shadows})
  }, [quality,fps,antialias,shadows,gpu,started])
  useLayoutEffect(() => {
    if (!editor.current) return
    if (controlsRef) controlsRef.current = editor.current.controls
    onCameraReady?.(editor.current.readCamera)
    return () => {
      if (controlsRef) controlsRef.current = null
      onCameraReady?.(null)
    }
  }, [controlsRef,onCameraReady,antialias,gpu,started])
  useLayoutEffect(() => {
    editor.current?.update({project,lighting,wire,grid,playing,cursor,duration,tool,view,shot,resetKey,snapping,surface,selection,driving})
  }, [project,lighting,wire,grid,playing,cursor,duration,tool,view,shot,resetKey,snapping,surface,selection,driving,antialias,gpu,started])
  return <div ref={host} className={'sceneMount'+(shot?' framedCamera':'')} style={{width:'100%',height:'100%',overflow:'hidden'}}/>
}
