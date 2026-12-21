import assert from 'node:assert/strict'
import test from 'node:test'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {checkAsset} from '../server/app.mjs'
import {renderGameAsset} from '../server/renderGameAsset.mjs'
import {preferenceDefaults} from '../src/preferenceDefaults.js'
import {objectProject} from '../src/objectModel.js'
import {replaceMaterialTexture} from '../src/objectMaterials.js'

const pixels=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAEklEQVR4nGNgGAWjYBSMAuwAAAQgAAGGsz1EAAAAAElFTkSuQmCC','base64')
function triangle(mode){
 const vertices=Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0,0,0,1,0,0,1]).buffer)
 const png=mode==='broken'?Buffer.alloc(12):pixels
 const image=mode==='inline'?{uri:'data:image/png;base64,'+png.toString('base64')}:
  mode==='external'?{uri:'../private.png'}:{mimeType:'image/png',bufferView:2}
 const blob=Buffer.concat([vertices,png])
 const doc={asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{mesh:0}],
  meshes:[{primitives:[{attributes:{POSITION:0,TEXCOORD_0:1},material:0}]}],
  materials:[{name:'Fabric',pbrMetallicRoughness:{baseColorTexture:{index:0},metallicRoughnessTexture:{index:0}}}],
  textures:[{source:0,name:'private-path.png'}],images:[image],
  accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[1,1,0]},
   {bufferView:1,componentType:5126,count:3,type:'VEC2'}],
  bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:24},{buffer:0,byteOffset:60,byteLength:png.length}],
  buffers:[{byteLength:blob.length}]}
 const chunk=Buffer.from(JSON.stringify(doc))
 const n=(chunk.length+3)&~3,m=(blob.length+3)&~3
 const data=Buffer.alloc(28+n+m)
 ;[0x46546c67,2,data.length,n,0x4e4f534a].forEach((v,i)=>data.writeUInt32LE(v,i*4))
 data.fill(32,20,20+n)
 chunk.copy(data,20)
 data.writeUInt32LE(m,20+n)
 data.writeUInt32LE(0x004e4942,24+n)
 blob.copy(data,28+n)
 return data
}

async function fixture(t){
 const data=await mkdtemp(join(tmpdir(),'forma-render-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 await mkdir(join(data,'assets'))
 const state={data,preferences:preferenceDefaults}
 const project=objectProject('Test')
 const file={name:'Triangle.glb',kind:'Prop',enabled:true,key:randomUUID()+'.glb',type:'glb',stage:4,
  position:[0,0,0],scale:1,rotation:[0,0,0],objectEdits:{color:'#80ffff'}}
 project.files=[file]
 return async (bytes,edits={color:'#80ffff'})=>{
  file.objectEdits=edits
  await writeFile(join(data,'assets',file.key),bytes)
  return Buffer.from(await renderGameAsset({project,state,checkAsset},()=>{}))
 }
}

test('MCP prop export preserves embedded GLB images and material edits without a browser',async t=>{
 const render=await fixture(t)
 for(const mode of ['packed','inline']){
  const bytes=await render(triangle(mode))
  const doc=checkAsset('glb',bytes)
  const {pbrMetallicRoughness:material}=doc.materials[0]
  assert.equal(doc.materials[0].name,'Fabric')
  assert.ok(material.baseColorFactor[0]<.25)
  assert.ok(material.baseColorTexture)
  assert.ok(material.metallicRoughnessTexture)
  const texture=doc.textures[material.baseColorTexture.index]
  assert.equal(texture.name,undefined)
  const image=doc.images[texture.source]
  assert.equal(image.mimeType,'image/png')
  const view=doc.bufferViews[image.bufferView]
  const start=28+bytes.readUInt32LE(12)+(view.byteOffset??0)
  assert.deepEqual(bytes.subarray(start,start+pixels.length),pixels)
 }
})

test('MCP rejects an external image and fails closed on unreadable texture data',async t=>{
 const render=await fixture(t)
 await assert.rejects(render(triangle('external')),/Embed/)
 await assert.rejects(render(triangle('broken')),/Could not export/)
})

test('MCP exports local GLB slot edits, emission and a replacement texture without source paths',async t=>{
 const render=await fixture(t)
 const source=replaceMaterialTexture(triangle('packed'),'0',pixels,'image/png')
 const original=checkAsset('glb',Buffer.from(source)).materials[0].pbrMetallicRoughness
 assert.notEqual(original.baseColorTexture.index,original.metallicRoughnessTexture.index)
 const edits={color:'#00ff00',materials:{0:{color:'#ff0000',roughness:.24,metalness:0,emissive:'#0000ff',intensity:3}}}
 const bytes=await render(source,edits)
 const doc=checkAsset('glb',bytes)
 const mat=doc.materials[0],pbr=mat.pbrMetallicRoughness
 assert.deepEqual(pbr.baseColorFactor,[1,0,0,1])
 assert.equal(pbr.roughnessFactor,.24)
 assert.equal(pbr.metallicFactor,0)
 assert.ok(pbr.baseColorTexture)
 assert.equal(doc.images.length,1)
 assert.deepEqual(mat.emissiveFactor,[0,0,1])
 assert.equal(mat.extensions.KHR_materials_emissive_strength.emissiveStrength,3)
 assert.doesNotMatch(JSON.stringify(doc),/private-path|objectEdits/)
})

test('MCP directs single-channel edits of shared maps to the editor and preserves full overrides',async t=>{
 const render=await fixture(t)
 for(const edits of [{roughness:.7},{metalness:.5}]){
  await assert.rejects(render(triangle('packed'),edits),/Game asset in the editor.*shared texture/)
 }
 const bytes=await render(triangle('packed'),{roughness:.7,metalness:.5})
 const material=checkAsset('glb',bytes).materials[0].pbrMetallicRoughness
 assert.equal(material.roughnessFactor,.7)
 assert.equal(material.metallicFactor,.5)
 assert.equal(material.metallicRoughnessTexture,undefined)
 assert.ok(material.baseColorTexture)
})
