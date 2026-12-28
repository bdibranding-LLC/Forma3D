// One recorder for the character viewer and the scene editor. Both draw only
// when something changes, so rates come from frames drawn back to back and
// a pause in drawing is not counted as a slow frame.
const GAP = 250

function percentile(sorted, share) {
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))] : 0
}
function spread(values) {
  const sorted = [...values].sort((a, b) => a - b)
  return {median: percentile(sorted, .5), p95: percentile(sorted, .95), max: sorted.at(-1) ?? 0}
}

export function createFrameStats(now = () => performance.now(), size = 600) {
  let frames = [], started = null, wait = false, scene = null, total = 0, timings = [], drawn = null
  const pixel = new Uint8Array(4)
  function begin(renderer) {
    started = now()
    // Count every pass of the frame, not only the last one.
    renderer.info.autoReset = false
    renderer.info.reset()
  }
  function end(renderer) {
    if (started == null) return
    if (wait && !renderer.isWebGPURenderer) {
      // Reading a pixel returns only after the graphics card has finished,
      // so the measured work covers drawing as well as scripting.
      const gl = renderer.getContext()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    }
    drawn = renderer
    const {render, memory} = renderer.info
    // WebGPU counts passes in calls and draws in drawCalls.
    scene = {calls: render.drawCalls ?? render.calls, triangles: render.triangles, geometries: memory.geometries, textures: memory.textures,
      ratio: renderer.getPixelRatio(), width: renderer.domElement.width, height: renderer.domElement.height}
    frames.push({at: started, work: now() - started})
    if (frames.length > size) frames = frames.slice(-size)
    total++
    started = null
  }
  function summary(since = -Infinity) {
    const recent = frames.filter(frame => frame.at >= since), intervals = []
    for (let i = 1; i < recent.length; i++) {
      const interval = recent[i].at - recent[i - 1].at
      if (interval < GAP) intervals.push(interval)
    }
    const interval = spread(intervals)
    return {frames: recent.length, total, fps: interval.median ? 1000 / interval.median : 0, interval,
      work: spread(recent.map(frame => frame.work)), waits: wait, ...scene}
  }
  // Work that is not a frame of the main view, such as rebuilding a body preview.
  function time(name, work) {
    const from = now()
    try { return work() }
    finally {
      timings.push({name, ms: now() - from})
      if (timings.length > size) timings = timings.slice(-size)
    }
  }
  const timed = name => timings.filter(entry => entry.name === name).map(entry => entry.ms)
  function reset() {
    frames = []
    timings = []
    total = 0
  }
  // Resolves once the graphics card has finished every frame sent so far.
  // The benchmark uses it to time a run of frames under either renderer.
  async function drained() {
    if (!drawn) return
    if (drawn.isWebGPURenderer) await drawn.backend.device.queue.onSubmittedWorkDone()
    else {
      const gl = drawn.getContext()
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel)
    }
  }
  return {begin, end, summary, reset, time, timed, drained, waitForGraphics(value) { wait = !!value }}
}

export const frameStats = createFrameStats()
// tools/benchmark.mjs and the browser console read the same numbers as the overlay.
if (typeof window !== 'undefined') window.forma3dPerformance = frameStats
