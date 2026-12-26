// Large models are read once per page and kept in browser storage, because
// browsers do not keep files this large in their ordinary cache. A stored copy
// is used only after the local server confirms that the file is unchanged.
const LARGE = 8 * 1024 ** 2, STORE = 'forma3d-models-v1', KEEP = 8
const loading = new Map()

function failure(status) {
  return Object.assign(Error('The file could not be read.'), {status})
}

async function download(url, headers, signal, storage, request) {
  let store = null, kept = null
  try {
    store = await storage?.open(STORE)
    kept = await store?.match(url)
  } catch { store = null }
  const tag = kept?.headers.get('ETag')
  const options = {signal, mode: 'same-origin', redirect: 'error'}
  let response = await request(url, {...options, headers: tag ? {...headers, 'If-None-Match': tag} : headers})
  if (response.status === 304 && kept) {
    try { return await kept.arrayBuffer() }
    catch { response = await request(url, {...options, headers, cache: 'reload'}) }
  }
  if (!response.ok) throw failure(response.status)
  const bytes = await response.arrayBuffer(), next = response.headers.get('ETag')
  if (store) {
    // Storage can be full or unavailable. The model still opens.
    const save = next && bytes.byteLength >= LARGE
      ? store.put(url, new Response(bytes, {headers: {ETag: next}})).then(async () => {
        const urls = await store.keys()
        await Promise.all(urls.slice(0, Math.max(0, urls.length - KEEP)).map(old => store.delete(old)))
      })
      : kept ? store.delete(url) : null
    Promise.resolve(save).catch(() => store.delete(url).catch(() => {}))
  }
  return bytes
}

// Callers that ask for the same file at the same time share one download and
// one buffer. Treat the buffer as read-only and never transfer it to a worker.
export function modelBytes(url, {signal, headers = {}, storage = globalThis.caches, request = globalThis.fetch} = {}) {
  if (signal?.aborted) return Promise.reject(signal.reason)
  const key = url + '\n' + JSON.stringify(headers)
  let shared = loading.get(key)
  if (!shared) {
    const controller = new AbortController()
    shared = {controller, waiting: 0, bytes: null}
    shared.bytes = download(url, headers, controller.signal, storage, request).finally(() => {
      if (loading.get(key) === shared) loading.delete(key)
    })
    shared.bytes.catch(() => {})
    loading.set(key, shared)
  }
  const current = shared
  current.waiting++
  return new Promise((resolve, reject) => {
    function leave() {
      signal?.removeEventListener('abort', cancel)
      // The download stops only when nobody is waiting for it.
      if (!--current.waiting && loading.get(key) === current) {
        loading.delete(key)
        current.controller.abort()
      }
    }
    function cancel() {
      leave()
      reject(signal.reason)
    }
    signal?.addEventListener('abort', cancel, {once: true})
    current.bytes.then(bytes => {
      if (signal?.aborted) return
      signal?.removeEventListener('abort', cancel)
      current.waiting--
      resolve(bytes)
    }, error => {
      if (signal?.aborted) return
      signal?.removeEventListener('abort', cancel)
      current.waiting--
      reject(error)
    })
  })
}
