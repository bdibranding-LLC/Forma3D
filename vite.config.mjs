import {existsSync,readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {defineConfig,normalizePath} from 'vite'
import {checkModels} from './tools/tracking_models.mjs'
import {availableModels,trackerFiles} from './src/trackingChannels.js'

const tracking=checkModels(resolve(import.meta.dirname,'src'))
const trackingAssets=normalizePath(resolve(import.meta.dirname,'src/trackingAssets.js'))

// Match the Windows installer build ID. A source archive can build without Git.
function buildId(){
  const cwd=import.meta.dirname
  if(!existsSync(resolve(cwd,'.git')))return 'local'
  try{
    const head=execFileSync('git',['rev-parse','--verify','HEAD'],{cwd,encoding:'utf8',stdio:'pipe',windowsHide:true}).trim()
    if(/^[a-f0-9]{40,64}$/.test(head))return head.slice(0,7)
  }catch{}
  return 'local'
}

// The local studio supplies these measurements. In an import-only build
// the server disables template controls, so these modules need no data.
const optional = new Set([
  'src/ringFit.json', 'src/wristFit.json',
  'worker/eye_guides.json', 'worker/mustache_guides.json',
].map(file => resolve(import.meta.dirname, file)).filter(file => !existsSync(file)))

export default defineConfig({
  define: {__FORMA_BUILD__: JSON.stringify(buildId())},
  plugins: [{
    name: 'optional-tracking-models',
    enforce: 'pre',
    buildStart(){
      if(tracking.missing.length||tracking.invalid.length){
        const files=[...tracking.missing,...tracking.invalid].join(', ')
        this.info('Some trackers are unavailable. Choose a folder in Settings → Assets. Missing or invalid: '+files)
      }
    },
    load(id){
      if(normalizePath(id)!==trackingAssets||(!tracking.missing.length&&!tracking.invalid.length))return
      const available=Object.entries(availableModels(tracking,trackerFiles))
      return [
        ...available.map(([key,name])=>"import "+key+" from './"+name+"?url'"),
        'export const bundledReport='+JSON.stringify(tracking),
        'export default '+(available.length?'{'+available.map(([key])=>key).join(',')+'}':'null')
      ].join('\n')
    },
  },{
    name: 'mediapipe-notices',
    apply: 'build',
    generateBundle() {
      this.emitFile({type:'asset',fileName:'licenses/upscalerjs/LICENSE.txt',
        source:readFileSync(resolve(import.meta.dirname,'node_modules/@upscalerjs/default-model/LICENSE'))})
      for (const name of ['LICENSE','NOTICE']) {
        const path = resolve(import.meta.dirname,'node_modules/@mediapipe/tasks-vision',name)
        this.emitFile({type:'asset',fileName:'licenses/mediapipe/'+name+'.txt',source:readFileSync(path)})
      }
    },
  },{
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
