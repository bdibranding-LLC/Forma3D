// Gathers what a problem report needs. Nothing here is sent anywhere: the
// user copies the text. It holds no project names, file names or folders.
const KEEP = 10
const errors = []

// Folder and file names can appear in an error message. Keep the wording.
export function withoutPaths(text) {
  return String(text ?? '')
    .replace(/[A-Za-z]:\\[^\s"'<>|]+/g, '[path]')
    .replace(/(^|[\s"'(])\/(?:Users|home|mnt|Volumes)\/[^\s"')]+/g, '$1[path]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[id]')
    .slice(0, 300)
}

export function noteError(error, source = 'error', now = Date.now()) {
  const message = withoutPaths(error?.message ?? error)
  if (!message) return
  const last = errors.at(-1)
  if (last?.message === message && last.source === source) { last.count++; last.at = now; return }
  errors.push({at: now, source, message, count: 1})
  if (errors.length > KEEP) errors.shift()
}
export const recentErrors = () => errors.map(entry => ({...entry}))
export const clearErrors = () => { errors.length = 0 }

export function watchErrors(target = globalThis) {
  const failed = event => noteError(event.error ?? event.message, 'script')
  const rejected = event => { if (event.reason?.name !== 'AbortError') noteError(event.reason, 'promise') }
  target.addEventListener('error', failed)
  target.addEventListener('unhandledrejection', rejected)
  return () => {
    target.removeEventListener('error', failed)
    target.removeEventListener('unhandledrejection', rejected)
  }
}

// A throwaway context, released at once so it does not count against the
// browser's limit on live 3D views.
export function graphicsInfo(create = () => document.createElement('canvas')) {
  try {
    const gl = create().getContext('webgl2')
    if (!gl) return {renderer: 'WebGL 2 is unavailable'}
    const names = gl.getExtension('WEBGL_debug_renderer_info')
    const info = {renderer: String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE)}
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return info
  } catch { return {renderer: 'WebGL 2 is unavailable'} }
}

const one = value => Math.round(value * 10) / 10
const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]

export function problemReport({version, build, agent, screen, graphics, preferences = {}, health, frames, rebuilds = [], project, errors = [], now = new Date()}) {
  const lines = ['Forma3D ' + version + (build ? ' (' + build + ')' : ''), 'Date: ' + now.toISOString().slice(0, 16).replace('T', ' ') + ' UTC']
  if (agent) lines.push('Browser: ' + agent)
  if (screen) lines.push('Window: ' + screen.width + '×' + screen.height + ' at ' + Math.round(screen.ratio * 100) / 100 + '×')
  if (graphics) lines.push('Graphics: ' + graphics.renderer + (graphics.maxTexture ? ', textures up to ' + graphics.maxTexture : ''))
  const p = preferences
  lines.push('Settings: detail ' + p.quality + ', frame limit ' + (p.fps || 'off') + ', shadows ' + (p.shadows ? 'on' : 'off') +
    ', anti-aliasing ' + (p.antialias ? 'on' : 'off') + ', save delay ' + p.saveDelay + ' ms, local-only ' + (p.localOnly ? 'on' : 'off') +
    ', language ' + p.language)
  if (health) lines.push('Blender: ' + (health.blender ? 'found' : 'not found') + '. Installed libraries: ' +
    (Object.entries(health.assets ?? {}).filter(([, present]) => present).map(([name]) => name).join(', ') || 'none'))
  if (project) lines.push('Open project: ' + (project.mode || 'character') + (project.mode ? '' : ', stage ' + project.stage) +
    ', ' + (project.files?.length ?? 0) + ' files' + (project.instances ? ', ' + project.instances.length + ' scene items' : ''))
  if (frames?.width) {
    lines.push('3D view: ' + frames.width + '×' + frames.height + ' (' + frames.ratio.toFixed(2) + '×), ' + frames.calls + ' draw calls, ' +
      frames.triangles.toLocaleString('en-US') + ' triangles, ' + frames.geometries + ' geometries, ' + frames.textures + ' textures')
    lines.push(frames.frames > 2 && frames.fps
      ? 'Recent frames: ' + Math.round(frames.fps) + ' FPS, ' + one(frames.work.median) + ' ms work per frame, slowest gap ' + one(frames.interval.max) + ' ms, over ' + frames.frames + ' frames'
      : 'Recent frames: the view has not been moving')
  } else lines.push('3D view: no frame has been drawn')
  if (rebuilds.length) lines.push('Body preview rebuilds: ' + rebuilds.length + ', ' + one(median(rebuilds)) + ' ms each')
  lines.push(errors.length ? 'Recent errors:' : 'Recent errors: none')
  for (const entry of errors) lines.push('  ' + new Date(entry.at).toISOString().slice(11, 19) + ' ' + entry.source + ': ' + entry.message + (entry.count > 1 ? ' (×' + entry.count + ')' : ''))
  return lines.join('\n')
}
