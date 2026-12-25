import test from 'node:test'
import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {mkdirSync,mkdtempSync,realpathSync,rmSync,symlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,join} from 'node:path'
import {longPath,studioLibrary} from '../server/studio.mjs'
import {inspectTrackingFolder} from '../server/tracking.mjs'

const windows=process.platform==='win32'

// Ask Windows for the 8.3 form. A volume with short names turned off returns
// the path unchanged, and the test is skipped there.
function shortName(dir){
 const system=process.env.SystemRoot||'C:\\Windows'
 return execFileSync(join(system,'System32','WindowsPowerShell','v1.0','powershell.exe'),
  ['-NoLogo','-NoProfile','-NonInteractive','-Command',
   '(New-Object -ComObject Scripting.FileSystemObject).GetFolder($env:FORMA_DIR).ShortPath'],
  {encoding:'utf8',env:{SystemRoot:system,windir:system,FORMA_DIR:dir}}).trim()
}

test('folders written with Windows short names are accepted and links are still refused',{skip:!windows},t=>{
 const base=realpathSync.native(mkdtempSync(join(tmpdir(),'forma short names ')))
 t.after(()=>rmSync(base,{recursive:true,force:true}))
 const long=join(base,'Library folder with a long name')
 mkdirSync(long)
 const short=shortName(long)
 if(!short.includes('~'))return t.skip('This volume does not create short names.')
 assert.notEqual(short.toLowerCase(),long.toLowerCase())

 assert.equal(longPath(short),long)
 assert.equal(longPath(short.replaceAll('\\','/')),long)
 assert.equal(longPath(long),long)
 assert.equal(longPath(join(short,'missing~1')),join(short,'missing~1'))
 assert.equal(longPath(short,false),short)

 assert.equal(studioLibrary(short).summary.path,long)
 assert.deepEqual(inspectTrackingFolder(short),inspectTrackingFolder(long))

 // A junction keeps the name it was typed with, so the link checks see it.
 const target=join(base,'Target folder with a long name')
 const junction=join(base,'Junction folder with a long name')
 mkdirSync(target)
 symlinkSync(target,junction,'junction')
 const link=join(base,basename(shortName(junction)))
 assert.match(link,/~/)
 assert.equal(longPath(link),link)
 for(const path of [link,junction]){
  assert.throws(()=>studioLibrary(path),/without links or junctions/)
  assert.throws(()=>inspectTrackingFolder(path),/without links or junctions/)
 }
 mkdirSync(join(target,'Inner folder with a long name'))
 const inner=shortName(join(junction,'Inner folder with a long name'))
 assert.throws(()=>studioLibrary(inner),/without links or junctions/)
 assert.throws(()=>inspectTrackingFolder(inner),/without links or junctions/)
})
