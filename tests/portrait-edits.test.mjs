import test from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {zlibSync} from 'fflate'
import {bodyDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {createBodyPreviewModel} from '../src/bodyPreview.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'

const portrait={...bodyDefaults,detail:'portrait'}
const head=model=>model.getObjectByName('Head sculpt')
const palette=root=>root.children.filter(m=>m.isMesh).map(({material:m})=>[m.name,m.color.toArray()])
const pixels=root=>head(root).material.map.image.data
const preview=t=>{
 const p=createBodyPreviewModel()
 t.after(()=>p.dispose())
 return p
}
function setupExport(t){
 const {Worker,FileReader}=globalThis
 globalThis.Worker=class{
  postMessage(samples){
   assert.deepEqual(Object.keys(samples).sort(),['base','points'])
   this.onmessage({data:encodeSkinMaps(skinMaps(samples,64,{rgb:true}),zlibSync)})
  }
  terminate(){}
 }
 globalThis.FileReader??=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 t.after(()=>{
  if(!FileReader)delete globalThis.FileReader
  if(Worker)globalThis.Worker=Worker
  else delete globalThis.Worker
 })
}
async function matchesExport(p,settings){
 const actual=await p.exportModel(settings)
 const fresh=await createBodyPreviewModel().exportModel(settings)
 assert.ok(Buffer.from(actual).equals(Buffer.from(fresh)),'neutral GLB differs from a fresh generation')
}

test('hair, brows, skin and oral rim recolor together on a live pose and save exactly',async t=>{
 setupExport(t)
 const p=preview(t),start={...portrait,skin:'#000000',hair:'bun',head:'tapered'}
 const neutral=p.update(start),rig=p.update(start,'smile')
 const original=head(neutral).material
 const maps=[original.map,original.normalMap,original.roughnessMap],versions=maps.map(m=>m.version)
 const dyed={...start,hairColor:'#dfc89b'}
 assert.ok(p.update(dyed,'smile')===rig)
 assert.deepEqual(maps.map(m=>m.version),versions)
 const final={...dyed,skin:'#efcbae',eyes:'#81949b',shirt:'#35496e',hairColor:'#813e2e'}
 const reference=preview(t),refModel=reference.update(final),refRig=reference.update(final,'smile')
 assert.ok(p.update(final,'smile')===rig)
 assert.deepEqual(palette(rig),palette(refRig))
 const rim=m=>m.getObjectByName('OralRim').geometry.attributes.color.array
 assert.deepEqual(rim(rig),rim(refRig))
 assert.ok(p.update(final)===neutral)
 assert.deepEqual(palette(neutral),palette(refModel))
 assert.deepEqual(pixels(neutral),pixels(refModel))
 assert.equal(maps[0].version,versions[0]+1)
 assert.deepEqual(maps.slice(1).map(m=>m.version),versions.slice(1))
 for(const root of [rig,neutral]){
  const face=root.children.find(m=>m.material?.name==='FaceSkin').material
  assert.ok(face.map===maps[0]&&face.normalMap===maps[1]&&face.roughnessMap===maps[2])
 }
 for(const key of ['hairColor','skin'])assert.throws(()=>p.update({...final,[key]:'invalid'}),/six-digit/)
 assert.deepEqual(palette(neutral),palette(refModel))
 await matchesExport(p,final)
 // Undo and replay must never tint the quantized image a second time.
 p.update(start)
 p.update(final)
 assert.deepEqual(pixels(neutral),pixels(refModel))
})

test('non-Portrait palettes retain fixed brows and the original lip, ear and nail shading',t=>{
 const p=preview(t)
 for(const detail of ['game','detailed']){
  const start={...bodyDefaults,detail,hair:'bob'}
  const model=p.update(start),next={...start,hairColor:'#813e2e',skin:'#5c382b'}
  assert.ok(p.update(next)===model)
  assert.deepEqual(palette(model),palette(bodyModel(next)))
 }
})

test('proportion edits keep head and groom, rebuild only affected regions and refresh bind weights',async t=>{
 setupExport(t)
 const p=preview(t),model=p.update(portrait)
 const original=Object.fromEntries(['Head sculpt','Hair','Neck','Left joggers','Left outsole','Left arm']
  .map(name=>[name,model.getObjectByName(name).geometry]))
 const released={}
 for(const [name,g] of Object.entries(original)){
  released[name]=0
  g.addEventListener('dispose',()=>released[name]++)
 }
 const shoulder={...portrait,shoulders:.8}
 const wide=p.update(shoulder)
 for(const [name,g] of Object.entries(original)){
  assert.equal(wide.getObjectByName(name).geometry===g,name!=='Left arm',name)
  assert.equal(released[name],name==='Left arm'?1:0)
 }
 await matchesExport(p,shoulder)
 const posed=p.update(shoulder,'blink')
 const build={...shoulder,build:1.2,skin:'#5c382b',pants:'#787654',hairColor:'#dfc89b'}
 const rebased=p.update(build,'blink')
 assert.ok(rebased!==posed)
 const reference=preview(t).update(build,'blink')
 const parts=m=>m.children.filter(o=>o.isSkinnedMesh)
 const fresh=parts(reference)
 for(const [i,mesh] of parts(rebased).entries()){
  for(const key of ['position','skinIndex','skinWeight','color','_forma_sss']){
   assert.deepEqual(mesh.geometry.attributes[key]?.array,fresh[i].geometry.attributes[key]?.array)
  }
 }
 const updated=p.update(build)
 for(const [name,g] of Object.entries(original)){
  const kept=name==='Head sculpt'||name==='Hair'
  assert.equal(updated.getObjectByName(name).geometry===g,kept,name)
  assert.equal(released[name],kept?0:1)
 }
 await matchesExport(p,build)
 const changed=p.update({...build,hair:'bob',head:'round'})
 assert.ok(head(changed).geometry!==original['Head sculpt'])
 p.dispose()
 assert.ok(Object.values(released).every(n=>n===1))
})

test('rolling relief preserves original seam and edge bytes and RGB encodes the same PNGs as RGBA',()=>{
 const settings={...portrait,height:1.86,head:'tapered',skin:'#84503a',hair:'bun'}
 const samples=unwrapHead(head(bodyModel(settings)),settings.height)
 // Reference digests of the original full-grid RGBA maps at an odd size.
 const baseline=['3ca59c438641f140c05d7258bbcb2ea76a650025ed14ad47504d61d72294d48d',
  '2c74de79fc9cfa254b0e3e744958058ecb259c3f20f563ea48c231db269d9d36',
  '56f4a12eac1cfd3d1fcef2b1f40700c92fc1639fbdd75559039c4200710837ae']
 for(const size of [1,2,17,128]){
  const rgb=skinMaps(samples,size,{rgb:true}),rgba=skinMaps(samples,size)
  assert.equal(rgb.factors,undefined)
  for(const key of ['diffuse','normal','surface'])assert.equal(rgb[key].byteLength,3*size*size)
  assert.deepEqual(encodeSkinMaps(rgb,zlibSync),encodeSkinMaps(rgba,zlibSync))
  if(size===17)assert.deepEqual([rgba.diffuse,rgba.normal,rgba.surface]
   .map(bytes=>createHash('sha256').update(bytes).digest('hex')),baseline)
 }
})
