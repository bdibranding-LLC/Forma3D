// The browser can drop a WebGL context after a driver reset, a sleep or a
// run of heavy tabs. The view is rebuilt on a fresh canvas when the context
// returns. If it does not return, the user is offered the rebuild.
export function watchContext(element, {lost, restored, stalled, wait = 4000, timer = setTimeout, clear = clearTimeout}) {
  let waiting = null
  function onLost(event) {
    // Without this the browser never restores the context.
    event.preventDefault()
    clear(waiting)
    waiting = timer(() => { waiting = null; stalled() }, wait)
    lost()
  }
  function onRestored() {
    clear(waiting)
    waiting = null
    restored()
  }
  // Capture, so the views need no code of their own and a canvas that was
  // already removed from the page, as on close, is ignored.
  const capture = {capture: true}
  element.addEventListener('webglcontextlost', onLost, capture)
  element.addEventListener('webglcontextrestored', onRestored, capture)
  return () => {
    clear(waiting)
    element.removeEventListener('webglcontextlost', onLost, capture)
    element.removeEventListener('webglcontextrestored', onRestored, capture)
  }
}

// Details a user can paste into a report. No project content.
export function errorReport(error, {version = '', stack = '', agent = '', where = ''} = {}) {
  const lines = text => String(text ?? '').split('\n').map(line => line.trim()).filter(Boolean)
  const trace = lines(error?.stack).filter(line => line !== String(error)).slice(0, 8)
  const parts = lines(stack).slice(0, 6)
  return ['Forma3D ' + version, 'Error: ' + (error?.message || String(error)),
    where && 'Location: ' + where, agent && 'Browser: ' + agent,
    trace.length && 'Stack:\n' + trace.map(line => '  ' + line).join('\n'),
    parts.length && 'Interface:\n' + parts.map(line => '  ' + line).join('\n')].filter(Boolean).join('\n')
}
