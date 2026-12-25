import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import {promisify} from 'node:util'
import {unzipSync,strFromU8} from 'fflate'
import {cameraRecord} from '../src/sceneCameras.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {buildScenePackage} from '../src/scenePackage.js'

test('the shipped UE script validates GLBs, resolves shared assets and maps repeated placements and camera shots',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const scene=sceneProject('Unreal test'),source=environmentProject('Room')
 Object.assign(scene,addInstance(scene,source,[1,2,3]))
 Object.assign(scene,addInstance(scene,source,[2,3,4]))
 scene.cameraViews=[0,1].map(i=>cameraRecord({position:[i,1,5],target:[0,1,0],quaternion:[0,0,0,1],
  width:1920,height:1080,fov:45},'View '+i))
 scene.director={fps:30,shots:scene.cameraViews.map((view,i)=>({cameraId:view.id,seconds:1.5,move:i?'cut':'smooth',
  focus:2,aperture:4,trackId:i?scene.instances[0].id:null}))}
 const {blob,manifest}=await buildScenePackage(scene,{revision:crypto.randomUUID()})
 const zip=unzipSync(new Uint8Array(await blob.arrayBuffer()))
 assert.deepEqual(Buffer.from(zip['ImportForma.py']),await readFile(resolve('worker/import_forma.py')))
 assert.match(strFromU8(zip['README.txt']),/Execute Python Script/)
 assert.equal(manifest.fps,30)
 assert.equal(manifest.cameraCuts[1].trackId,scene.instances[0].id)
 assert.equal(manifest.durationSeconds,3)
 assert.equal(manifest.assets.length,1)
 const dir=await mkdtemp(join(tmpdir(),'forma-ue-import-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 for(const [name,bytes] of Object.entries(zip)){
  const file=join(dir,name)
  await mkdir(dirname(file),{recursive:true})
  await writeFile(file,bytes)
 }
 const run=promisify(execFile)
 let output
 try{
  output=await run(process.platform==='win32'?'python':'python3',['-B',resolve('tests/unreal-importer-fixture.py'),dir],
   {windowsHide:true,timeout:15000})
 }catch(error){
  if(error.code==='ENOENT'){t.diagnostic('Python unavailable. Verified archive and manifest only.');return}
  throw error
 }
 assert.match(output.stdout,/FORMA IMPORT FIXTURES OK/)
})
