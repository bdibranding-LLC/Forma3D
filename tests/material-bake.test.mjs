import test from 'node:test'
import assert from 'node:assert/strict'
import {unzlibSync} from 'fflate'
import {environmentGLB} from '../src/environmentExport.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'
import {bakeMaterials} from '../src/materialBake.js'
import {paint,unwrap} from '../src/materialAtlas.js'
import {checkAsset} from '../server/app.mjs'

globalThis.FileReader??=class{
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend?.()}
}

function fixture(name,colors){
 const positions=new Float32Array([0,0,0, 1,0,0, 0,1,0])
 const attributes={POSITION:0}
 const accessors=[{componentType:5126,type:'VEC3',count:3,bufferView:0,min:[0,0,0],max:[1,1,0]}]
 const bufferViews=[{buffer:0,byteOffset:0,byteLength:36}]
 const arrays=[new Uint8Array(positions.buffer)]
 if(colors){
  attributes.COLOR_0=1
  accessors.push({componentType:5121,type:'VEC4',normalized:true,count:3,bufferView:1})
  bufferViews.push({buffer:0,byteOffset:36,byteLength:12})
  arrays.push(Uint8Array.from(colors))
 }
 const json={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],buffers:[{}],
  accessors,bufferViews,materials:[{name,alphaMode:'BLEND'}],
  meshes:[{primitives:[{material:0,attributes},{material:0,attributes}]}]}
 return new Uint8Array(writeMotionGLB(json,arrays,colors?48:36))
}

function uv({json,bin},p){
 const a=json.accessors[p.attributes.TEXCOORD_0]
 return new Float32Array(bin.buffer,bin.byteOffset+json.bufferViews[a.bufferView].byteOffset,a.count*2)
}

// Decode the RGB encoder's Sub-filtered rows and sample at a baked UV vertex.
function readPixel({json,bin},texture,[u,v]){
 const image=json.images[json.textures[texture.index].source]
 assert.equal(image.mimeType,'image/png')
 const start=json.bufferViews[image.bufferView].byteOffset
 const view=new DataView(bin.buffer,bin.byteOffset+start)
 const size=view.getUint32(16),stride=1+3*size
 const raw=unzlibSync(bin.subarray(start+41,start+41+view.getUint32(33)))
 const row=Math.floor(v*size)*stride
 assert.equal(raw[row],1)
 const rgb=new Uint8Array(3)
 for(let i=0;i<=Math.floor(u*size);i++)for(let k=0;k<3;k++)rgb[k]+=raw[row+1+3*i+k]
 return [...rgb]
}

test('constant normalized vertex colour and alpha fold into the factor exactly once',async()=>{
 const input=fixture('Paint',[128,64,32,127,128,64,32,127,128,64,32,127])
 const padded=Buffer.concat([Buffer.alloc(6),input]).subarray(6)
 const output=await bakeMaterials(padded)
 const {json}=readMotionGLB(output.buffer)
 assert.deepEqual(json.materials[0].pbrMetallicRoughness.baseColorFactor,[128/255,64/255,32/255,127/255])
 assert(!json.images)
 for(const p of json.meshes[0].primitives)assert.equal(p.attributes.COLOR_0,undefined)
 assert.equal(await bakeMaterials(output),output)
 assert.deepEqual(new Uint8Array(padded),input)
})

test('coincident triangles get disjoint UV charts and interpolated colour with alpha intact',async()=>{
 const source=fixture('Paint',[255,0,0,128,0,255,0,128,0,0,255,128])
 const doc=readMotionGLB((await bakeMaterials(source,{size:64})).buffer)
 const {baseColorTexture,baseColorFactor}=doc.json.materials[0].pbrMetallicRoughness
 assert.deepEqual(baseColorFactor,[1,1,1,128/255])
 const [a,b]=doc.json.meshes[0].primitives.map(p=>uv(doc,p))
 assert(a[2]<b[0]||b[1]<a[5])
 assert.deepEqual(readPixel(doc,baseColorTexture,a),[255,0,0])
 assert.deepEqual(readPixel(doc,baseColorTexture,b.slice(2)),[0,255,0])
 assert.deepEqual(readPixel(doc,baseColorTexture,b.slice(4)),[0,0,255])
})

test('scan on a neutral prop embeds original sRGB, tangent normal and shared linear ORM',async()=>{
 const library=[{name:'Oak',kind:'wood',size:1,scale:1,color:Uint8Array.of(99,73,45),
  normal:Uint8Array.of(128,128,255),roughness:Uint8Array.of(94),ao:Uint8Array.of(227)}]
 const out=await bakeMaterials(fixture('Oak planks'),{library,size:64,wear:0})
 const doc=readMotionGLB(out.buffer),mat=doc.json.materials[0]
 const coord=uv(doc,doc.json.meshes[0].primitives[0])
 assert.deepEqual(readPixel(doc,mat.pbrMetallicRoughness.baseColorTexture,coord),[99,73,45])
 assert.deepEqual(readPixel(doc,mat.normalTexture,coord),[128,128,255])
 assert.deepEqual(readPixel(doc,mat.occlusionTexture,coord),[227,94,255])
 assert.deepEqual(mat.pbrMetallicRoughness.metallicRoughnessTexture,mat.occlusionTexture)
 assert.equal(mat.pbrMetallicRoughness.metallicFactor,0)
})

test('room and terrain bake every generated slot, preserve node transforms and skip repeat baking',async()=>{
 for(const env of [{kind:'room',doorLeaf:true,doorAngle:45},{kind:'terrain',trees:16}]){
  const src=await environmentGLB(env)
  const before=readMotionGLB(src.buffer)
  const output=await bakeMaterials(src,{size:512})
  checkAsset('glb',Buffer.from(output))
  const doc=readMotionGLB(output.buffer)
  assert.deepEqual(doc.json.nodes,before.json.nodes)
  assert.deepEqual(doc.bin.subarray(0,before.bin.length),before.bin)
  for(const m of doc.json.meshes)for(const p of m.primitives){
   assert(!('COLOR_0' in p.attributes))
   const a=uv(doc,p)
   assert(a.every(x=>x>0&&x<1))
   for(let i=0;i<a.length;i+=6)
    assert((a[i+2]-a[i])*(a[i+5]-a[i+1])!==(a[i+4]-a[i])*(a[i+3]-a[i+1]))
   const mat=doc.json.materials[p.material],prev=before.json.materials[p.material]
   assert(mat.pbrMetallicRoughness.baseColorTexture)
   if(mat.name==='Window glass'){
    assert.equal(mat.alphaMode,'BLEND')
    assert.equal(mat.pbrMetallicRoughness.baseColorFactor[3],prev.pbrMetallicRoughness.baseColorFactor[3])
   }else{
    assert(mat.normalTexture&&mat.occlusionTexture)
    assert.equal(mat.pbrMetallicRoughness.metallicFactor,prev.pbrMetallicRoughness.metallicFactor)
   }
  }
  assert.equal(await bakeMaterials(output),output)
 }
})

test('unwelded convex and concave edges drive separate wear and occlusion channels',async()=>{
 const inspect=async z=>{
  const part={points:[[0,0,0],[1,0,0],[0,1,0], [1,0,0],[0,0,0],[0,0,z]],indices:[0,1,2,3,4,5]}
  const atlas=unwrap([part],64)
  const sampler={sample(out,x,y,edge,crease){out[0]=edge;out[1]=crease}}
  const maps=await paint(atlas,sampler,1,0)
  const at=i=>4*(Math.floor(part.uv[i+1]*64)*64+Math.floor(part.uv[i]*64))
  assert.deepEqual([...maps.diffuse.slice(at(4),at(4)+2)],[0,0])
  return [...maps.diffuse.slice(at(0),at(0)+2)]
 }
 assert.deepEqual(await inspect(-1),[255,0])
 assert.deepEqual(await inspect(1),[0,255])
})

test('varying alpha or unsupported shared geometry skips a whole material and cancellation stops early',async()=>{
 const variable=fixture('Oak planks',[255,0,0,0,0,255,0,128,0,0,255,255])
 assert.equal(await bakeMaterials(variable),variable)
 const {json,bin}=readMotionGLB(variable.buffer)
 json.meshes[0].primitives[1].targets=[{POSITION:0}]
 const morph=new Uint8Array(writeMotionGLB(json,[bin],bin.length))
 const events=[]
 assert.equal(await bakeMaterials(morph,{onMaterial:m=>events.push(m)}),morph)
 assert.equal(events[0].reason,'unsupported geometry')
 await assert.rejects(bakeMaterials(variable,{signal:AbortSignal.abort()}),{name:'AbortError'})
 await assert.rejects(bakeMaterials(variable,{size:8192}),/power-of-two/)
})
