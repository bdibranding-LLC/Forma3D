import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {createRequire} from 'node:module'
import {dirname,resolve} from 'node:path'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js'
import {compression,expandGLB,readGLB} from '../src/expandGLB.js'
import {dracoDecode} from '../src/dracoDecode.js'
import {plainGLB} from '../src/glbImport.js'
import {dracoRig} from './glb-fixture.mjs'

// The same decoder file the editor loads, run here as a classic script.
const draco=await (()=>{
 const module={exports:{}},file=resolve('node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js')
 new Function('module','exports','require','__filename','__dirname',readFileSync(file,'utf8'))(module,module.exports,createRequire(import.meta.url),file,dirname(file))
 return module.exports()
})()
await MeshoptDecoder.ready
const decoders={
 draco:async(stream,ids,types)=>dracoDecode(draco,stream,ids,types),
 meshopt:async(count,size,source,mode,filter)=>{
  const out=new Uint8Array(count*size)
  MeshoptDecoder.decodeGltfBuffer(out,count,size,source,mode,filter)
  return out
 }
}
const ARRAYS={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array}
const SIZES={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}
function accessor(json,bin,index){
 const a=json.accessors[index],view=json.bufferViews[a.bufferView],Type=ARRAYS[a.componentType],size=SIZES[a.type]
 const stride=view.byteStride??size*Type.BYTES_PER_ELEMENT,out=new Type(a.count*size)
 const data=new DataView(bin.buffer,bin.byteOffset+(view.byteOffset??0)+(a.byteOffset??0))
 const read={5120:'getInt8',5121:'getUint8',5122:'getInt16',5123:'getUint16',5125:'getUint32',5126:'getFloat32'}[a.componentType]
 for(let i=0;i<a.count;i++)for(let j=0;j<size;j++)out[i*size+j]=data[read](i*stride+j*Type.BYTES_PER_ELEMENT,true)
 return out
}
function glb(json,bin){
 const text=new TextEncoder().encode(JSON.stringify(json)),head=text.length+3&~3,body=bin.length+3&~3
 const out=new Uint8Array(28+head+body),view=new DataView(out.buffer)
 view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,out.length,true)
 view.setUint32(12,head,true);view.setUint32(16,0x4e4f534a,true)
 out.fill(32,20,20+head);out.set(text,20)
 view.setUint32(20+head,body,true);view.setUint32(24+head,0x004e4942,true);out.set(bin,28+head)
 return out
}
// Every view must sit inside the buffer on a four-byte boundary, and every accessor inside its view.
function wellFormed(json,bin){
 assert.equal(json.buffers.length,1)
 assert.equal(json.buffers[0].byteLength,bin.length)
 assert.equal(json.buffers[0].uri,undefined)
 for(const view of json.bufferViews){
  assert.equal(view.buffer,0)
  assert.equal(view.byteOffset%4,0)
  assert.ok(view.byteOffset+view.byteLength<=bin.length)
  assert.equal(view.extensions,undefined)
 }
 for(const a of json.accessors){
  if(a.bufferView===undefined)continue
  const view=json.bufferViews[a.bufferView],element=SIZES[a.type]*ARRAYS[a.componentType].BYTES_PER_ELEMENT
  assert.ok((a.byteOffset??0)+(a.count-1)*(view.byteStride??element)+element<=view.byteLength,'accessor fits its view')
 }
}

test('a Draco file from Blender becomes a plain GLB with the same mesh, skin and animation',async()=>{
 const source=readGLB(dracoRig).json
 assert.deepEqual(compression(source),{draco:true,meshopt:false,textures:false,any:true})
 const plain=await expandGLB(dracoRig,decoders)
 const {json,bin}=readGLB(plain)
 assert.deepEqual(compression(json),{draco:false,meshopt:false,textures:false,any:false})
 assert.equal(json.extensionsUsed,undefined)
 assert.equal(json.extensionsRequired,undefined)
 wellFormed(json,bin)
 // Everything that is not mesh data is carried over untouched.
 for(const key of ['asset','scene','scenes','nodes','skins','animations','materials'])assert.deepEqual(json[key],source[key],key)
 assert.equal(json.accessors.length,source.accessors.length)
 const names=json.meshes.map(mesh=>mesh.name)
 assert.deepEqual(names.toSorted(),['Cylinder','Sphere'])
 const measured={}
 for(const mesh of json.meshes){
  const [primitive]=mesh.primitives
  assert.equal(primitive.extensions,undefined)
  const position=accessor(json,bin,primitive.attributes.POSITION),index=accessor(json,bin,primitive.indices)
  const count=position.length/3
  assert.ok(index.every(i=>i<count))
  let area=0
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity]
  for(let i=0;i<position.length;i++){min[i%3]=Math.min(min[i%3],position[i]);max[i%3]=Math.max(max[i%3],position[i])}
  for(let i=0;i<index.length;i+=3){
   const [a,b,c]=[0,1,2].map(k=>[0,1,2].map(j=>position[index[i+k]*3+j]))
   const u=b.map((v,j)=>v-a[j]),w=c.map((v,j)=>v-a[j])
   area+=Math.hypot(u[1]*w[2]-u[2]*w[1],u[2]*w[0]-u[0]*w[2],u[0]*w[1]-u[1]*w[0])/2
  }
  // Blender wrote these bounds for the uncompressed vertices.
  const declared=json.accessors[primitive.attributes.POSITION]
  for(let j=0;j<3;j++){
   assert.ok(Math.abs(min[j]-declared.min[j])<2e-3,'bounds match the declared minimum')
   assert.ok(Math.abs(max[j]-declared.max[j])<2e-3,'bounds match the declared maximum')
  }
  for(const normal of [accessor(json,bin,primitive.attributes.NORMAL)])
   for(let i=0;i<normal.length;i+=3)assert.ok(Math.abs(Math.hypot(normal[i],normal[i+1],normal[i+2])-1)<.02)
  if(primitive.attributes.JOINTS_0!==undefined){
   const joints=accessor(json,bin,primitive.attributes.JOINTS_0),weights=accessor(json,bin,primitive.attributes.WEIGHTS_0)
   assert.equal(joints.length,count*4)
   assert.ok(joints.every(j=>j<json.skins[0].joints.length))
   for(let i=0;i<weights.length;i+=4)assert.ok(Math.abs(weights[i]+weights[i+1]+weights[i+2]+weights[i+3]-1)<.02,'weights still add up to one')
   assert.equal(json.accessors[primitive.attributes.JOINTS_0].componentType%4===1||json.bufferViews[json.accessors[primitive.attributes.JOINTS_0].bufferView].byteStride%4===0,true)
  }
  measured[mesh.name]={triangles:index.length/3,area:Math.round(area*100)/100}
 }
 // A UV sphere of radius .5 and a tube of radius .3 and height 2, as built in Blender.
 assert.deepEqual(measured,EXPECTED)
 // three.js opens the result with no decoder attached.
 const model=await new GLTFLoader().parseAsync(plain.buffer.slice(plain.byteOffset,plain.byteOffset+plain.byteLength),'')
 let skinned=0,meshes=0
 model.scene.traverse(node=>{if(node.isMesh)meshes++;if(node.isSkinnedMesh)skinned++})
 assert.deepEqual([meshes,skinned,model.animations.length],[2,1,1])
 // Converting a plain file changes nothing that matters, and a second pass is stable.
 assert.deepEqual(readGLB(await expandGLB(plain,decoders)).json,json)
})
const EXPECTED={Sphere:{triangles:168,area:3.01},Cylinder:{triangles:396,area:4.24}}

// The simplest valid meshopt vertex stream: every 16-byte group stored whole.
function meshoptVertices(data,count,size){
 const out=[0xa0],last=data.slice(0,size)
 const block=Math.min(256,Math.floor(8192/size)&~15)
 for(let start=0;start<count;start+=block){
  const n=Math.min(block,count-start),aligned=n+15&~15,groups=aligned/16
  for(let k=0;k<size;k++){
   const deltas=new Uint8Array(aligned)
   let p=last[k]
   for(let i=0;i<n;i++){
    const value=data[(start+i)*size+k],d=value-p<<24>>24
    deltas[i]=(d<<1^d>>7)&255
    p=value
   }
   const header=new Uint8Array(Math.floor((groups+3)/4))
   for(let g=0;g<groups;g++)header[g>>2]|=3<<(g%4*2)
   out.push(...header,...deltas)
  }
  for(let k=0;k<size;k++)last[k]=data[(start+n-1)*size+k]
 }
 const tail=Math.max(32,size)
 out.push(...new Uint8Array(tail-size),...data.slice(0,size))
 return Uint8Array.from(out)
}

test('meshopt buffer views are decoded in place and the fallback buffer is dropped',async()=>{
 // 300 vertices span two encoder blocks. A second, uncompressed view holds the indices.
 const count=300,positions=new Float32Array(count*3).map((_,i)=>Math.sin(i*.37)*3+i%7)
 const raw=new Uint8Array(positions.buffer),packed=meshoptVertices(raw,count,12)
 const check=new Uint8Array(raw.length)
 MeshoptDecoder.decodeGltfBuffer(check,count,12,packed,'ATTRIBUTES','NONE')
 assert.deepEqual(check,raw,'the stream written here is one the real decoder accepts')
 const indices=Uint16Array.from({length:count},(_,i)=>i),indexBytes=new Uint8Array(indices.buffer)
 const bin=new Uint8Array((packed.length+3&~3)+indexBytes.length)
 bin.set(packed);bin.set(indexBytes,packed.length+3&~3)
 for(const name of ['EXT_meshopt_compression','KHR_meshopt_compression']){
  const json={asset:{version:'2.0'},extensionsUsed:[name,'KHR_materials_unlit'],extensionsRequired:[name],
   buffers:[{byteLength:bin.length},{byteLength:raw.length,extensions:{[name]:{fallback:true}}}],
   bufferViews:[
    {buffer:1,byteOffset:0,byteLength:raw.length,byteStride:12,target:34962,name:'positions',
     extensions:{[name]:{buffer:0,byteOffset:0,byteLength:packed.length,byteStride:12,count,mode:'ATTRIBUTES'}}},
    {buffer:0,byteOffset:packed.length+3&~3,byteLength:indexBytes.length,target:34963}],
   accessors:[{bufferView:0,componentType:5126,count,type:'VEC3',min:[-3,-3,-3],max:[9,9,9]},{bufferView:1,componentType:5123,count,type:'SCALAR'}],
   meshes:[{primitives:[{attributes:{POSITION:0},indices:1}]}],nodes:[{mesh:0,extras:{kept:true}}],scenes:[{nodes:[0]}],scene:0}
  assert.equal(compression(json).meshopt,true)
  const {json:plain,bin:out}=readGLB(await expandGLB(glb(json,bin),decoders))
  wellFormed(plain,out)
  assert.deepEqual(plain.extensionsUsed,['KHR_materials_unlit'],'other extensions stay listed')
  assert.equal(plain.extensionsRequired,undefined)
  assert.deepEqual(plain.bufferViews[0],{buffer:0,byteOffset:0,byteLength:raw.length,byteStride:12,target:34962,name:'positions'})
  assert.deepEqual(accessor(plain,out,0),positions)
  assert.deepEqual(accessor(plain,out,1),indices)
  assert.deepEqual(plain.nodes,json.nodes)
 }
})

test('Draco edge cases: shared streams, wide indices, odd element sizes and mixed attributes',async()=>{
 const calls=[]
 const fake={draco:async(stream,ids,types)=>{
  calls.push([[...stream],ids,types])
  return {index:Uint32Array.from([0,1,70000]),attributes:{
   POSITION:Uint16Array.from([1,2,3,4,5,6,7,8,9]),
   COLOR_0:Uint8Array.from([10,20,30,40,50,60,70,80,90,100,110,120])}}
 }}
 const stream=Uint8Array.from([9,8,7,6,5]),other=new Float32Array([1,2,3,4,5,6])
 const bin=new Uint8Array(8+other.byteLength)
 bin.set(stream);bin.set(new Uint8Array(other.buffer),8)
 const primitive={attributes:{POSITION:0,COLOR_0:1,TEXCOORD_0:3},indices:2,
  extensions:{KHR_draco_mesh_compression:{bufferView:0,attributes:{POSITION:4,COLOR_0:7,NORMAL:2}},KHR_materials_variants:{mappings:[]}}}
 const json={asset:{version:'2.0'},extensionsUsed:['KHR_draco_mesh_compression'],extensionsRequired:['KHR_draco_mesh_compression'],
  buffers:[{byteLength:bin.length}],
  bufferViews:[{buffer:0,byteOffset:0,byteLength:5},{buffer:0,byteOffset:8,byteLength:24,target:34962}],
  accessors:[{componentType:5123,normalized:true,count:99,type:'VEC3',min:[0,0,0],max:[9,9,9]},{componentType:5121,normalized:true,count:99,type:'VEC4'},
   {componentType:5123,count:99,type:'SCALAR'},{bufferView:1,componentType:5126,count:3,type:'VEC2'}],
  meshes:[{primitives:[primitive]},{primitives:[structuredClone(primitive)]}]}
 const {json:plain,bin:out}=readGLB(await expandGLB(glb(json,bin),fake))
 wellFormed(plain,out)
 assert.equal(calls.length,1,'two primitives that share a stream and its accessors decode once')
 assert.deepEqual(calls[0],[[9,8,7,6,5],{POSITION:4,COLOR_0:7},{POSITION:'Uint16Array',COLOR_0:'Uint8Array'}],'an attribute the primitive does not use is not requested')
 for(const mesh of plain.meshes)assert.deepEqual(mesh.primitives[0].extensions,{KHR_materials_variants:{mappings:[]}})
 // Three 16-bit values are six bytes. Each vertex is padded to eight.
 assert.equal(plain.accessors[0].bufferView,0,'the stream\'s own slot is reused, so no other view is renumbered')
 assert.equal(plain.bufferViews[0].byteStride,8)
 assert.deepEqual([...accessor(plain,out,0)],[1,2,3,4,5,6,7,8,9])
 assert.deepEqual([plain.accessors[0].count,plain.accessors[1].count,plain.accessors[2].count],[3,3,3])
 assert.equal(plain.bufferViews[plain.accessors[1].bufferView].byteStride,undefined)
 assert.deepEqual([...accessor(plain,out,1)],[10,20,30,40,50,60,70,80,90,100,110,120])
 assert.equal(plain.accessors[2].componentType,5125,'indices too large for 16 bits are widened')
 assert.deepEqual([...accessor(plain,out,2)],[0,1,70000])
 assert.deepEqual([...accessor(plain,out,3)],[1,2,3,4,5,6],'data that was never compressed is copied as it is')
 assert.equal(plain.bufferViews[1].target,34962)
})

test('files Forma3D cannot convert are refused with a reason',async()=>{
 const base={asset:{version:'2.0'},buffers:[{byteLength:4}],bufferViews:[{buffer:0,byteOffset:0,byteLength:4}]}
 const texture={...base,extensionsRequired:['KHR_texture_basisu'],images:[{bufferView:0,mimeType:'image/ktx2'}],textures:[{extensions:{KHR_texture_basisu:{source:0}}}]}
 assert.equal(compression(texture).textures,true)
 await assert.rejects(expandGLB(glb(texture,new Uint8Array(4)),decoders),/KTX2 textures.*PNG or JPEG/)
 const outside={...base,buffers:[{byteLength:4,uri:'mesh.bin'}]}
 await assert.rejects(expandGLB(glb(outside,new Uint8Array(4)),decoders),/another file.*single GLB/)
 const short={...base,bufferViews:[{buffer:0,byteOffset:2,byteLength:40}]}
 await assert.rejects(expandGLB(glb(short,new Uint8Array(4)),decoders),/damaged or incomplete/)
 await assert.rejects(expandGLB(new Uint8Array(40),decoders),/damaged or incomplete/)
 const garbled={...base,extensionsRequired:['KHR_draco_mesh_compression'],accessors:[{componentType:5126,count:3,type:'VEC3'},{componentType:5123,count:3,type:'SCALAR'}],
  meshes:[{primitives:[{attributes:{POSITION:0},indices:1,extensions:{KHR_draco_mesh_compression:{bufferView:0,attributes:{POSITION:0}}}}]}]}
 await assert.rejects(expandGLB(glb(garbled,new Uint8Array(4)),decoders),/Draco data that could not be read/)
 // An embedded base64 buffer is read like the binary chunk.
 const inline={...base,buffers:[{byteLength:4,uri:'data:application/octet-stream;base64,'+btoa('\x01\x02\x03\x04')}]}
 const {bin}=readGLB(await expandGLB(glb(inline,new Uint8Array(0)),decoders))
 assert.deepEqual([...bin],[1,2,3,4])
})

test('import converts a compressed file once and leaves every other file alone',async()=>{
 let loads=0
 const load=async()=>{loads++;return decoders}
 const packed=new File([dracoRig],'Rig.glb',{type:'model/gltf-binary',lastModified:5})
 const plain=await plainGLB(packed,load)
 assert.notEqual(plain,packed)
 assert.deepEqual([plain.name,plain.type,plain.lastModified],['Rig.glb','model/gltf-binary',5])
 assert.ok(plain.size>packed.size)
 assert.equal(compression(readGLB(new Uint8Array(await plain.arrayBuffer())).json).any,false)
 assert.equal(await plainGLB(plain,load),plain,'an ordinary GLB is returned untouched')
 for(const other of [new File(['v 0 0 0'],'a.glb'),new File([new Uint8Array(64)],'b.glb'),new File([],'c.glb')])
  assert.equal(await plainGLB(other,load),other,'the existing import checks report a file that is not a GLB')
 assert.equal(loads,1,'the decoders load only for a compressed file')
})
