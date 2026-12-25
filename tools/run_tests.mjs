// The default suite must work identically with or without local art installed.
// These files need a template, catalog, or calibration data at import time
// or in every case. In mixed files only the [library] cases need those assets.
import {readdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'

const library = new Set([
  'cheek-shading', 'earring-report', 'eye-corner', 'face-strands', 'garment-fit',
  'garment-poses', 'groom-detail', 'groom-proportions', 'hair', 'hairline-gpu',
  'head-quality', 'lower-lip', 'mouth-corners', 'nape-clearance', 'neck-balance',
  'outfit-materials', 'piercing-mesh', 'piercingGroom', 'ring-mesh', 'scan-people',
  'scan-performance', 'wardrobe-viewport'
].map(name => name + '.test.mjs'))
const tests = readdirSync('tests').filter(name => name.endsWith('.test.mjs'))
const portable = tests.filter(name => !library.has(name)).map(name => 'tests/' + name)
if (!portable.length) throw Error('No portable tests found.')
console.log(`Portable suite excludes ${tests.length - portable.length} library files and [library] cases. Run npm run test:full with local assets.`)
const run = spawnSync(process.execPath, ['--test', '--test-skip-pattern=^\\[library\\] ', ...portable], {
  stdio: 'inherit'
})
if (run.error) throw run.error
process.exitCode = run.status ?? 1
