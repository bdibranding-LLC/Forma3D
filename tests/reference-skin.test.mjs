import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'

if(process.env.FORMA_TEST_BLENDER==='1')test('synthetic regional skin profiles vary by seed and preserve protected GLB data',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 const blender=blenderExecutable()
 assert.ok(blender,'Blender is required for the skin reference round-trip')
 const dir=await mkdtemp(join(tmpdir(),'forma-reference-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const {stdout}=await promisify(execFile)(blender,[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/reference-skin.py'),'--',dir
 ],{cwd:dir,windowsHide:true,timeout:60000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
 assert.match(stdout,/REFERENCE SKIN OK/,stdout)
})
