import {existsSync} from 'node:fs'
import {resolve} from 'node:path'
import {defineConfig} from 'vite'

// The local studio supplies these measurements. In an import-only build
// the server disables template controls, so these modules need no data.
const optional = new Set([
  'src/ringFit.json', 'src/wristFit.json',
  'worker/eye_guides.json', 'worker/mustache_guides.json',
].map(file => resolve(import.meta.dirname, file)).filter(file => !existsSync(file)))

export default defineConfig({
  plugins: [{
    name: 'optional-template-measurements',
    enforce: 'pre',
    resolveId(id, importer) {
      if (importer && id.endsWith('.json') && optional.has(resolve(importer, '..', id))) {
        return '\0empty-template-data'
      }
    },
    load(id) {
      if (id === '\0empty-template-data') return 'export default {}'
    },
  }],
})
