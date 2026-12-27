// The guided first project: Scout, the sample robot, and four short steps.
// Progress is kept in this browser, apart from the project, so the saved
// workspace is the same whether or not the guide was used.
const KEY = 'forma3d-guide'
export const guideSteps = ['look', 'turn', 'version', 'export']
const blank = { project: null, done: [], closed: false }

export function readGuide(store = globalThis.localStorage) {
  try {
    const value = JSON.parse(store.getItem(KEY))
    if (!value || typeof value !== 'object') return blank
    return {
      project: typeof value.project === 'string' ? value.project : null,
      done: Array.isArray(value.done) ? guideSteps.filter(step => value.done.includes(step)) : [],
      closed: value.closed === true,
    }
  } catch { return blank }
}
export function writeGuide(state, store = globalThis.localStorage) {
  try { store.setItem(KEY, JSON.stringify(state)) } catch {}
  return state
}

// What the editor shows the user has done so far.
export function observed(project, { versions = [], modal = null, dragged = false } = {}) {
  const seen = []
  if (dragged) seen.push('look')
  if (project?.files?.some(file => file.enabled && file.rotation?.some(angle => angle))) seen.push('turn')
  if (versions.some(version => version.kind === 'named')) seen.push('version')
  if (modal === 'export') seen.push('export')
  return seen
}
// A finished step stays finished, even if the user undoes it.
export function advance(state, seen) {
  const done = guideSteps.filter(step => state.done.includes(step) || seen.includes(step))
  return done.length === state.done.length ? state : { ...state, done }
}
export const guiding = (state, project) => !!project && state.project === project.id && !state.closed
export const sampleName = projects => {
  const names = new Set(projects.map(project => project.name.toLowerCase()))
  let name = 'Scout', n = 2
  while (names.has(name.toLowerCase())) name = 'Scout ' + n++
  return name
}
