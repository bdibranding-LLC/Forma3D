import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {deflateSync} from 'node:zlib'
import {ShaderLib} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {previewDiffusion} from '../src/portraitDiffusion.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps,columns,rows} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {addSkinMaps} from '../src/portraitGLB.js'
import {bodyDefaults} from '../src/bodyOptions.js'

const settings={...bodyDefaults,detail:'portrait',hair:'bald'}
const mask=mesh=>mesh.geometry.attributes._forma_sss

test('Portrait stores tissue weights at rest, with a continuous head seam and opaque skin',()=>{
 const model=bodyModel(settings),get=name=>model.getObjectByName(name)
 const head=get('Head sculpt')
 const prev=mask(head).array.slice()
 unwrapHead(head,settings.height)
 for(const mesh of model.children){
  const attr=mask(mesh)
  if(!['Skin','FaceSkin','Lips'].includes(mesh.material.name)){
   assert.equal(attr,undefined)
   continue
  }
  assert.equal(attr.itemSize,1)
  assert.equal(attr.count,mesh.geometry.attributes.position.count)
  assert.ok(attr.array.every(v=>v>=.3&&v<=1))
  assert.equal(mesh.material.opacity,1)
 }
 assert.ok(Math.max(...prev)>.8&&Math.min(...prev)<.35)
 assert.ok(Math.max(...mask(get('Left ear')).array)>.94)
 assert.ok(Math.min(...mask(get('Lower lip')).array)>.7)
 assert.ok(Math.max(...mask(get('Left upper eyelid')).array)>.77)
 for(let i=0;i<=rows;i++)assert.equal(mask(head).getX(prev.length+i),prev[(i+.5)*columns])
 // Variation is anatomical. Changing complexion and height together
 // must neither invert nor brighten the profile.
 const tall=bodyModel({...settings,height:2.1,skin:'#5c382b'})
 const other=mask(tall.getObjectByName('Head sculpt')).array
 assert.ok(prev.every((v,i)=>Math.abs(v-other[i])<.00002))
})

test('a hairline tapers scalp scattering while exposed skin keeps its diffusion',()=>{
 const bare=headOf('bald')
 function headOf(hair){return bodyModel({...settings,hair}).getObjectByName('Head sculpt')}
 for(const hair of ['crop','curls']){
  const head=headOf(hair),p=head.geometry.attributes.position
  const weights=mask(head),original=mask(bare)
  let scalp=0,forehead=0
  for(let i=0;i<p.count;i++){
   const y=p.getY(i)*1780/settings.height,z=p.getZ(i)*1780/settings.height
   if(z<75)continue
   if(y>1721&&Math.abs(p.getX(i)*1780/settings.height)<12){
    assert.ok(weights.getX(i)>.04&&weights.getX(i)<.1&&original.getX(i)>.4)
    scalp++
   }
   // Bald heads rise into a different silhouette above 1700 mm.
   if(y>1680&&y<1700){
    assert.equal(weights.getX(i),original.getX(i))
    forehead++
   }
  }
  assert.ok(scalp>10&&forehead>20)
 }
})

test('only marked Portrait tissue gets the editor approximation and it compiles once',()=>{
 for(const detail of ['game','detailed','portrait']){
  const model=bodyModel({...settings,detail})
  const head=model.getObjectByName('Head sculpt')
  const old=head.material.onBeforeCompile
  const eye=model.getObjectByName('Left iris').material,unchanged=eye.onBeforeCompile
  previewDiffusion(model)
  assert.equal(eye.onBeforeCompile,unchanged)
  if(detail!=='portrait'){
   assert.equal(head.material.onBeforeCompile,old)
   assert.equal(mask(head),undefined)
   continue
  }
  const hook=head.material.onBeforeCompile
  assert.notEqual(hook,old)
  previewDiffusion(model)
  assert.equal(head.material.onBeforeCompile,hook)
  const shader={...ShaderLib.standard}
  hook(shader,{})
  assert.match(shader.vertexShader,/vFormaScatter = _forma_sss/)
  assert.match(shader.fragmentShader,/RE_Direct_Physical\(source/)
  assert.match(shader.fragmentShader,/reflected\.directDiffuse/)
  assert.ok(!shader.fragmentShader.includes('reflected.directSpecular'))
 }
})

if(process.env.FORMA_TEST_BLENDER==='1')test('Blender uses the exported diffusion mask without replacing pore normals or old skin settings',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const dir=await mkdtemp(join(tmpdir(),'forma-scatter-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const model=bodyModel(settings)
 const samples=unwrapHead(model.getObjectByName('Head sculpt'),settings.height)
 const pngs=encodeSkinMaps(skinMaps(samples,128),deflateSync)
 const bytes=addSkinMaps(await new GLTFExporter().parseAsync(model,{binary:true}),pngs)
 const file=join(dir,'test.glb')
 await writeFile(file,new Uint8Array(bytes))
 const {stdout}=await promisify(execFile)(blenderExecutable(),[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/portrait-diffusion.py'),'--',file
 ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
 assert.match(stdout,/PORTRAIT DIFFUSION OK/)
})
