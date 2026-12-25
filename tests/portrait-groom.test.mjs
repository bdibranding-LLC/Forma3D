import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyChoices} from '../src/bodyOptions.js'

if(process.env.FORMA_TEST_BLENDER==='1')test('all Portrait hairstyles round-trip as standalone rooted Alembic strands',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 const blender=blenderExecutable()
 assert.ok(blender,'Blender 5.2 is required for the groom round-trip')
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const dir=await mkdtemp(join(tmpdir(),'forma-groom-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const files=[]
 for(const hair of Object.keys(bodyChoices.hair)){
  if(hair==='bald')continue
  const model=bodyModel({detail:'portrait',hair})
  const bytes=await new GLTFExporter().parseAsync(model.getObjectByName('Hair'),{binary:true})
  files.push(join(dir,hair+'.glb'))
  await writeFile(files.at(-1),new Uint8Array(bytes))
 }
 const {stdout}=await promisify(execFile)(blender,[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/portrait-groom-roundtrip.py'),'--',...files
 ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
 for(const file of files)assert.ok(stdout.includes('GROOM OK '+file),stdout)
})
