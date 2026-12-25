import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {unzipSync} from 'fflate'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {addSkinMaps} from '../src/portraitGLB.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {deflateSync} from 'node:zlib'
import {bodyDefaults} from '../src/bodyOptions.js'
import {newAssembly} from '../src/generatedModel.js'
import {portraitSource} from '../src/unrealPortrait.js'
import {createApp} from '../server/app.mjs'

function actor(hair){
 const bodySettings={...bodyDefaults,detail:'portrait',hair}
 const asset={key:randomUUID()+'.glb',size:1}
 return newAssembly([],{provider:'local',stage:3,bodySettings,asset})
}
test('Unreal character only uses the visible original Portrait body',()=>{
 const p=actor('curls'),original=p.files[0]
 assert.equal(portraitSource(p),original)
 for(const patch of [{enabled:false},{kind:'Prop'},{type:'obj'},{walkCycle:true},{videoMotion:true},
  {generatedBy:'meshy'},{bodySettings:{...bodyDefaults}},{rigSource:'brandon'}])
  assert.equal(portraitSource({...p,files:[{...original,...patch}]}),undefined)
 assert.equal(portraitSource({...p,source:'brandon'}),undefined)
 assert.equal(portraitSource({...p,mode:'scene'}),undefined)
})

async function fixture(t,project){
 const dir=await mkdtemp(join(tmpdir(),'forma-unreal-'))
 const revision=randomUUID()
 const state=JSON.stringify({version:1,revision,current:project.id,projects:[project]})
 await writeFile(join(dir,'workspace.json'),state)
 await mkdir(join(dir,'assets'))
 const server=createApp(dir)
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{
  await new Promise(resolve=>server.close(resolve))
  await rm(dir,{recursive:true,force:true})
 })
 const origin='http://127.0.0.1:'+server.address().port
 const auth={origin,...server.access.editorHeaders()}
 const {scope}=await (await fetch(origin+'/api/health',{headers:auth})).json()
 function request(options={},headers={}){
  const query=new URLSearchParams({project:project.id,revision,key:project.active,...options})
  return fetch(origin+'/api/unreal-portrait?'+query,{method:'POST',headers:{...auth,'X-Forma-Scope':scope,...headers}})
 }
 return {dir,request,state}
}
test('a missing asset, a different project or revision, and stale workspace all prevent export',async t=>{
 const {request}=await fixture(t,actor('crop'))
 assert.equal((await request({revision:randomUUID()})).status,409)
 assert.equal((await request({project:'other'})).status,400)
 assert.equal((await request({key:randomUUID()+'.glb'})).status,400)
 assert.ok([403,409].includes((await request({},{'X-Forma-Scope':'old'})).status))
})

if(process.env.FORMA_TEST_BLENDER==='1')for(const [hair,version] of [['bald','legacy'],['crop','masked'],['crop','mapped']]){
 test('offline ZIP export preserves a saved '+version+' Portrait with '+hair,async t=>{
  if(!globalThis.FileReader){
   globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
   t.after(()=>{delete globalThis.FileReader})
  }
  const p=actor(hair),file=p.files[0]
  const model=bodyModel(file.bodySettings)
  // The bald case models a save from before the diffusion attribute.
  if(version==='legacy')model.traverse(m=>m.geometry?.deleteAttribute('_forma_sss'))
  const samples=version==='mapped'&&unwrapHead(model.getObjectByName('Head sculpt'),file.bodySettings.height)
  const geometry=await new GLTFExporter().parseAsync(model,{binary:true})
  const bytes=samples?addSkinMaps(geometry,encodeSkinMaps(skinMaps(samples),deflateSync)):geometry
  file.size=bytes.byteLength
  const {dir,request,state}=await fixture(t,p)
  const source=join(dir,'assets',file.key)
  await writeFile(source,new Uint8Array(bytes))
  const response=await request()
  if(!response.ok)assert.fail(await response.text())
  assert.equal(response.headers.get('Content-Type'),'application/zip')
  const files=unzipSync(new Uint8Array(await response.arrayBuffer()))
  assert.deepEqual(Buffer.from(files['ImportForma.py']),await readFile(resolve('worker/import_forma.py')))
  assert.equal(files['SK_Portrait.fbx'].length>1e6,true)
  assert.equal(!!files['G_Portrait.abc'],hair==='crop')
  const meta=JSON.parse(new TextDecoder().decode(files['Portrait.json']))
  assert.match(meta.importKey,/^[0-9a-f]{24}$/)
  assert.equal(meta.bones.length,52)
  assert.equal(meta.materials.FaceSkin.multiplyVertexColor,false)
  assert.equal(meta.materials.Skin.roughness,.53)
  assert.ok(meta.materials.Skin.linearRGB[0]>meta.materials.Skin.linearRGB[2])
  const profile=meta.subsurfaceProfile
  assert.deepEqual(profile.materials,['FaceSkin','Skin','Lips'])
  assert.deepEqual(profile.surfaceAlbedo,meta.materials.Skin.linearRGB)
  assert.equal(profile.shadingModel,'Subsurface Profile')
  assert.equal(profile.blendMode,'Opaque')
  assert.equal(profile.opacityInput,'Vertex Color A')
  const guide=new TextDecoder().decode(files['Import.txt'])
  for(const text of [profile.name,profile.opacityInput,profile.meanFreePathColor.join(', '),
   profile.meanFreePathDistanceCm+' cm'])assert.ok(guide.includes(text),text)
  assert.equal(meta.groom?.strands??0,hair==='crop'?42823:0)
  assert.equal(!!meta.eyeOptics,version==='mapped')
  assert.equal(!!files['Cornea.hlsl'],!!meta.eyeOptics)
  assert.equal(!!files['TearFilm.hlsl'],!!meta.eyeOptics)
  if(meta.eyeOptics){
   assert.deepEqual(meta.eyeOptics.irisTint,meta.materials.Iris.linearRGB)
   assert.match(new TextDecoder().decode(files['Cornea.hlsl']),/refract\(cornealRay/)
   assert.match(new TextDecoder().decode(files['TearFilm.hlsl']),/DryRoughness/)
  }
  for(const map of ['BaseColor','Normal','ORM']){
   const png=Buffer.from(files['T_Face_'+map+'.png'])
   assert.equal(png.readUInt32BE(16),version==='mapped'?4096:2048)
   assert.equal(png.readUInt32BE(20),version==='mapped'?4096:2048)
  }
  assert.equal(await readFile(join(dir,'workspace.json'),'utf8'),state)
  assert.ok((await readFile(source)).equals(Buffer.from(bytes)))
  const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
  for(const name of ['SK_Portrait.fbx','Portrait.json'])await writeFile(join(dir,name),files[name])
  const {stdout}=await promisify(execFile)(blenderExecutable(),[
   '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
   '--python',resolve('tests/portrait-fbx-roundtrip.py'),'--',version,dir
  ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
  assert.ok(stdout.includes('PORTRAIT FBX OK '+meta.morphTargets.length),stdout)
 })
}
