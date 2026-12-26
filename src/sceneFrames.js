import {frameGate} from './graphicsSettings.js'

// The playhead and audio still tick through gaps between performances.
// Only a changed pose or a visual edit needs to submit a frame to WebGL.
export function sceneFrames(fps, advance, render, request = requestAnimationFrame, cancel = cancelAnimationFrame) {
  const ready = frameGate(fps)
  let frame = null, dirty = false, disposed = false
  function queue() {
    if (!disposed && frame == null) frame = request(tick)
  }
  function changed() { dirty = true }
  function draw() {
    changed()
    queue()
  }
  function tick(now) {
    frame = null
    if (disposed) return
    if (!ready(now)) return queue()
    const playing = advance(now, changed)
    if (playing) queue()
    if (!dirty || disposed) return
    dirty = false
    render(playing)
  }
  function dispose() {
    disposed = true
    if (frame != null) cancel(frame)
  }
  return {draw, dispose, limit: fps => ready.limit(fps)}
}
