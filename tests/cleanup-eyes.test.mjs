import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {cleanupEyes} from '../server/cleanupEyes.mjs'
import {cleanImport,cleanupPreview} from '../server/modelCleanup.mjs'
import {bodyModel} from '../src/bodyModel.js'
import {preferenceDefaults} from '../src/preferenceDefaults.js'
import {checkAsset} from '../server/app.mjs'
import {Mesh,MeshStandardMaterial,PlaneGeometry} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'

const eyes={boxes:[[.21,.33,.39,.42],[.61,.33,.79,.42]],color:'#38221a'}

test('the fitted tear film and iris sampler receive evenly spaced columns and ascending lid rows',()=>{
 // The Blender worker interpolates depth in the Portrait aperture in this order.
 const width=73,rows=23
 const surfaces=cleanupEyes(eyes.color).filter(layer=>layer.name.endsWith(' eye'))
 assert.equal(surfaces.length,2)
 for(const {name,positions} of surfaces){
  assert.equal(positions.length,width*rows*3)
  const step=(positions[(width-1)*3]-positions[0])/(width-1)
  assert.ok(name==='Right eye'?step<0:step>0)
  for(let row=0;row<rows;row++)for(let col=0;col<width;col++){
   const i=3*(width*row+col)
   assert.ok(Math.abs(positions[i]-(positions[0]+step*col))<.0001)
   if(row)assert.ok(positions[i+1]>positions[i+1-3*width])
  }
 }
})

test('head cleanup supplies the actual Portrait eye layers in mm with linear vertex colours',()=>{
 const layers=cleanupEyes(eyes.color)
 const portrait=bodyModel({detail:'portrait',head:'oval',hair:'bald',height:1.78,eyes:eyes.color})
 assert.deepEqual(layers.map(p=>p.name),['Right eye','Right iris','Right pupil','Left eye','Left iris','Left pupil'])
 for(const {name,positions,colors,uv,indices,roughness} of layers){
  const {geometry,material}=portrait.getObjectByName(name)
  const {position,color}=geometry.attributes
  assert.equal(roughness,material.roughness)
  assert.equal(positions.length,3*position.count)
  assert.equal(colors.length,positions.length)
  assert.ok(colors.every(v=>v>=0&&v<=1))
  assert.ok(indices.every(i=>Number.isInteger(i)&&i>=0&&i<position.count))
  assert.deepEqual(indices,Array.from(geometry.index.array))
  assert.deepEqual(uv,geometry.attributes.uv?Array.from(geometry.attributes.uv.array):null)
  const base=material.color.toArray()
  for(let i=0;i<position.count;i++){
   const [x,y,z]=positions.slice(3*i,3*i+3)
   assert.ok(name.startsWith('Right')?x<0:x>0)
   assert.ok(y>1640&&y<1680&&z>0)
   for(let j=0;j<3;j++){
    assert.equal(positions[3*i+j],position.getComponent(i,j)*1000)
    assert.equal(colors[3*i+j],base[j]*(color?.getComponent(i,j)??1))
   }
  }
 }
})

// Exercise the existing acceptance path without a Blender installation.
// A stub asset reader supplies the original's glTF structure.
async function fixture(t){
 const data=await mkdtemp(join(tmpdir(),'forma-eyes-test-'))
 const folder=join(data,'assets'),key=randomUUID()+'.glb',preview=randomUUID()
 const state={data,scope:randomUUID(),preferences:preferenceDefaults}
 const original=Buffer.from('source')
 const previews=cleanupPreview()
 t.after(async()=>{await previews.discard();await rm(data,{recursive:true,force:true})})
 await mkdir(folder)
 await writeFile(join(folder,key),original)
 const request=(patch={},extra={},handler={accept:binding=>binding})=>cleanImport(
  {key,kind:'head',preview,...patch},state,
  ()=>({asset:{version:'2.0'},scenes:[{}],meshes:[{primitives:[{}]}],...extra}),()=>{},handler)
 return {request,previews,folder,key,original}
}

test('only head imports accept two bounded, ordered eye boxes and a six-digit iris colour',async t=>{
 const {request}=await fixture(t)
 for(const kind of ['prop','part','character'])await assert.rejects(request({kind,eyes}),{status:400})
 const [left,right]=eyes.boxes
 for(const value of [null,undefined,[],{},'defaults',{...eyes,path:'file'},{boxes:eyes.boxes},
  ...['#abc','#012345ff','123456',12,null].map(color=>({...eyes,color})),
  ...[null,[left],[],[left,right,right],[right,left],[left,left],[null,right],
   [[.12,.23,.17],right],[[.21,.33,.39,.42,0],right],
   [[.12,.4,.17,.4],right],[[.12,.6,.17,.4],right],[[.9,.1,1.2,.3],right],
   [[-.01,0,.22,.2],right],[[.1,.2,.401,.3],right],[[.1,.2,.114,.3],right],
   [[.1,.2,NaN,.3],right],[[.1,.2,.21,Infinity],right],[['.1',.2,.21,.3],right],
   [[{toString:0},.1,.14,.2],right],[[.4,.1,.65,.2],right]].map(boxes=>({...eyes,boxes}))]){
  await assert.rejects(request({eyes:value}),{status:400})
 }
 const limits={color:'#ABCDEF',boxes:[[.1,0,.4,1],[.5,.1,.515,.2]]}
 assert.equal(typeof await request({eyes:limits}),'string')
})

test('eye fitting never processes protected heads or reuses a preview with changed fitting inputs',async t=>{
 const {request,previews,folder,key,original}=await fixture(t)
 for(const extra of [{skins:[{}]},{animations:[{}]},{meshes:[{primitives:[{targets:[{}]}]}]}]){
  assert.deepEqual(await request({eyes,preview:undefined},extra),{protected:true})
 }
 const binding=await request({eyes})
 const {preview}=await previews.stage(binding,{applied:['eyes']},Buffer.from('fitted'))
 for(const patch of [{},{eyes:{...eyes,color:'#909090'}},{eyes:{...eyes,boxes:[[.25,.33,.39,.42],eyes.boxes[1]]}}]){
  await assert.rejects(request({...patch,preview},{},previews),{status:409})
 }
 assert.deepEqual(await readdir(folder),[key])
 const accepted=await request({eyes,preview},{},previews)
 assert.deepEqual(accepted.cleanup.applied,['eyes'])
 assert.deepEqual(await readFile(join(folder,key)),original)
 assert.equal(await readFile(join(folder,accepted.asset.key),'utf8'),'fitted')
})

if(process.env.FORMA_TEST_BLENDER==='1')test('head fitting cuts the surface and exports individual lash geometry',async t=>{
 // A dense frontal test surface with no private geometry or textures.
 const surface=new Mesh(new PlaneGeometry(1,.7,260,182),new MeshStandardMaterial({color:0xab7348}))
 surface.name='Face'
 const old=globalThis.FileReader
 globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 const bytes=await new GLTFExporter().parseAsync(surface,{binary:true})
 if(old)globalThis.FileReader=old
 else delete globalThis.FileReader
 const {previews,folder,key}=await fixture(t)
 await writeFile(join(folder,key),new Uint8Array(bytes))
 const state={data:join(folder,'..'),scope:randomUUID(),preferences:preferenceDefaults}
 const request=input=>cleanImport({key,kind:'head',...input},state,checkAsset,()=>{},previews)
 await assert.rejects(request({eyes:{...eyes,boxes:[[0,.38,.13,.45],[.52,.38,.65,.45]]}}),/Adjust both eye boxes/)
 assert.deepEqual(await readdir(folder),[key])
 const {preview}=await request({eyes})
 const {asset,cleanup}=await request({eyes,preview})
 assert.ok(cleanup.applied.includes('eyes'))
 assert.deepEqual(Buffer.from(bytes),await readFile(join(folder,key)))
 const doc=checkAsset('glb',await readFile(join(folder,asset.key)))
 const count=name=>{
  const node=doc.nodes.find(n=>n.name===name)
  return doc.accessors[doc.meshes[node.mesh].primitives[0].indices].count/3
 }
 assert.ok(count('Face')<surface.geometry.index.count/3)
 for(const side of ['Right','Left']){
  for(const layer of ['eye','iris','pupil','lid margins'])assert.ok(count(side+' '+layer)>0)
  // The test boxes have a different aspect ratio from the generator.
  // Lid fitting must not squash the iris or pupil.
  for(const name of ['iris','pupil']){
   const node=doc.nodes.find(n=>n.name===side+' '+name)
   const index=doc.meshes[node.mesh].primitives[0].attributes.POSITION
   const {min,max}=doc.accessors[index]
   const width=max[0]-min[0],height=max[1]-min[1]
   assert.ok(width>0&&Math.abs(height/width-1)<.001)
  }
  assert.equal(count(side+' eyelashes'),147*38)
 }
})
