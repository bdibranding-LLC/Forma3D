import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {MeshoptSimplifier} from 'three/addons/libs/meshopt_simplifier.module.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {readGLB,expandGLB} from '../src/expandGLB.js'
import {countTriangles,reduceGLB} from '../src/reduceGLB.js'
import {dracoRig} from './glb-fixture.mjs'

await MeshoptSimplifier.ready
const scout=new Uint8Array(readFileSync('examples/Scout.glb'))
const parse=bytes=>new Promise((done,fail)=>new GLTFLoader().parse(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'',done,fail))
function wellFormed({json,bin}){
 assert.equal(json.buffers.length,1)
 assert.equal(json.buffers[0].byteLength,bin.length)
 for(const view of json.bufferViews){
  assert.equal(view.byteOffset%4,0)
  assert.ok(view.byteLength>0&&view.byteOffset+view.byteLength<=bin.length)
 }
 const width={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4},size={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT4:16}
 for(const a of json.accessors){
  const view=json.bufferViews[a.bufferView],element=width[a.componentType]*size[a.type]
  assert.ok((a.byteOffset??0)+(a.count-1)*(view.byteStride??element)+element<=view.byteLength,'accessor fits its view')
 }
}

test('Scout loses half its triangles and keeps its materials, textures and node tree',async()=>{
 const source=readGLB(scout),start=countTriangles(source.json)
 assert.equal(start.triangles,14328)
 const result=reduceGLB(scout,.5,MeshoptSimplifier),reduced=readGLB(result.bytes)
 wellFormed(reduced)
 assert.equal(result.before,14328)
 assert.equal(countTriangles(reduced.json).triangles,result.after)
 assert.ok(result.after<=14328*.56&&result.after>=14328*.44,result.after+' triangles')
 assert.ok(result.bytes.length<scout.length,'the file gets smaller')
 // Mesh data shrinks roughly in step with the triangles; the rest is texture.
 const meshBytes=({json})=>{const views=new Set(json.accessors.map(a=>a.bufferView));return [...views].reduce((sum,v)=>sum+json.bufferViews[v].byteLength,0)}
 assert.ok(meshBytes(reduced)<meshBytes(source)*.7,meshBytes(reduced)+' of '+meshBytes(source)+' bytes of mesh data')
 for(const list of ['materials','textures','images','samplers','nodes','scenes','skins','animations'])
  assert.deepEqual(reduced.json[list]?.map(({bufferView,...rest})=>rest),source.json[list]?.map(({bufferView,...rest})=>rest),list)
 assert.equal(reduced.json.accessors.length>=source.json.accessors.length,true,'no accessor is renumbered')
 // Images are byte for byte the same.
 source.json.images?.forEach((image,i)=>{
  const a=source.json.bufferViews[image.bufferView],b=reduced.json.bufferViews[reduced.json.images[i].bufferView]
  assert.deepEqual(reduced.bin.subarray(b.byteOffset,b.byteOffset+b.byteLength),source.bin.subarray(a.byteOffset,a.byteOffset+a.byteLength))
 })
 // The real loader opens it, and the model keeps its size.
 const [before,after]=await Promise.all([parse(scout),parse(result.bytes)])
 const extent=gltf=>{let low=Infinity,high=-Infinity,count=0;gltf.scene.updateMatrixWorld(true);gltf.scene.traverse(m=>{if(!m.isMesh)return;m.geometry.computeBoundingBox();const box=m.geometry.boundingBox.clone().applyMatrix4(m.matrixWorld);low=Math.min(low,box.min.y);high=Math.max(high,box.max.y);count+=(m.geometry.index??m.geometry.attributes.position).count/3});return {height:high-low,count}}
 assert.equal(extent(after).count,result.after)
 assert.ok(Math.abs(extent(after).height-extent(before).height)<extent(before).height*.02,'same height within 2%')
})

test('every kept vertex is an original vertex, with its own normal and texture coordinate',()=>{
 const source=readGLB(scout),reduced=readGLB(reduceGLB(scout,.3,MeshoptSimplifier).bytes)
 const floats=({json,bin},index)=>{const a=json.accessors[index],v=json.bufferViews[a.bufferView],n={VEC2:2,VEC3:3,VEC4:4}[a.type];return {n,data:new Float32Array(bin.slice(v.byteOffset+(a.byteOffset??0),v.byteOffset+(a.byteOffset??0)+a.count*n*4).buffer)}}
 const before=source.json.meshes[0].primitives[0],after=reduced.json.meshes[0].primitives[0]
 const known=new Set()
 const pack=(glb,primitive,i)=>['POSITION','NORMAL','TEXCOORD_0'].filter(name=>primitive.attributes[name]!==undefined).map(name=>{const {n,data}=floats(glb,primitive.attributes[name]);return [...data.subarray(i*n,i*n+n)].join()}).join('|')
 const total=primitive=>primitive.attributes.POSITION
 for(let i=0;i<source.json.accessors[total(before)].count;i++)known.add(pack(source,before,i))
 const count=reduced.json.accessors[total(after)].count
 assert.ok(count<source.json.accessors[total(before)].count)
 for(let i=0;i<count;i++)assert.ok(known.has(pack(reduced,after,i)),'vertex '+i)
 const position=reduced.json.accessors[after.attributes.POSITION],{data}=floats(reduced,after.attributes.POSITION)
 for(let k=0;k<3;k++){
  let low=Infinity,high=-Infinity
  for(let i=k;i<data.length;i+=3){low=Math.min(low,data[i]);high=Math.max(high,data[i])}
  assert.deepEqual([position.min[k],position.max[k]],[low,high],'position bounds are recomputed')
 }
})

test('a rigged, animated model keeps its skin, weights and animation',async()=>{
 // The fixture is Draco-compressed, so expand it first, as an import does.
 const {dracoDecode}=await import('../src/dracoDecode.js'),{createRequire}=await import('node:module'),{dirname,resolve}=await import('node:path')
 const draco=await (()=>{const module={exports:{}},file=resolve('node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.js')
  new Function('module','exports','require','__filename','__dirname',readFileSync(file,'utf8'))(module,module.exports,createRequire(import.meta.url),file,dirname(file));return module.exports()})()
 const plain=await expandGLB(dracoRig,{draco:async(s,i,t)=>dracoDecode(draco,s,i,t)})
 const source=readGLB(plain),start=countTriangles(source.json).triangles
 const result=reduceGLB(plain,.5,MeshoptSimplifier),reduced=readGLB(result.bytes)
 wellFormed(reduced)
 assert.ok(result.after<start,result.after+' of '+start)
 assert.deepEqual(reduced.json.skins,source.json.skins)
 assert.deepEqual(reduced.json.animations,source.json.animations)
 const primitive=reduced.json.meshes.flatMap(m=>m.primitives).find(p=>p.attributes.JOINTS_0!==undefined),count=reduced.json.accessors[primitive.attributes.POSITION].count
 for(const name of ['JOINTS_0','WEIGHTS_0'])assert.equal(reduced.json.accessors[primitive.attributes[name]].count,count,name)
 const gltf=await parse(result.bytes)
 let skinned=0;gltf.scene.traverse(m=>{if(m.isSkinnedMesh)skinned++})
 assert.ok(skinned>0&&gltf.animations.length===source.json.animations.length)
})

test('keeping everything changes nothing, and unusable input is refused with a reason',()=>{
 const same=reduceGLB(scout,1,MeshoptSimplifier)
 assert.deepEqual([same.before,same.after],[14328,14328])
 assert.deepEqual(readGLB(same.bytes).json.meshes,readGLB(scout).json.meshes)
 assert.throws(()=>reduceGLB(scout,0,MeshoptSimplifier),/how much detail/)
 assert.throws(()=>reduceGLB(scout,1.2,MeshoptSimplifier),/how much detail/)
 assert.throws(()=>reduceGLB(dracoRig,.5,MeshoptSimplifier),/Import this GLB again/)
 assert.throws(()=>reduceGLB(new Uint8Array(40),.5,MeshoptSimplifier),/damaged or incomplete/)
})

test('meshes that share data are reduced once, and lines and points are left alone',()=>{
 const {json,bin}=readGLB(scout)
 const first=json.meshes[0].primitives[0]
 json.meshes.push({primitives:[{...first},{attributes:{POSITION:first.attributes.POSITION},mode:0}]})
 json.nodes.push({mesh:json.meshes.length-1});json.scenes[0].nodes.push(json.nodes.length-1)
 const text=new TextEncoder().encode(JSON.stringify(json)),head=text.length+3&~3
 const glb=new Uint8Array(28+head+bin.length),view=new DataView(glb.buffer)
 view.setUint32(0,0x46546c67,true);view.setUint32(4,2,true);view.setUint32(8,glb.length,true);view.setUint32(12,head,true);view.setUint32(16,0x4e4f534a,true)
 glb.fill(32,20,20+head);glb.set(text,20);view.setUint32(20+head,bin.length,true);view.setUint32(24+head,0x004e4942,true);glb.set(bin,28+head)
 const reduced=readGLB(reduceGLB(glb,.5,MeshoptSimplifier).bytes)
 wellFormed(reduced)
 const [shared,points]=reduced.json.meshes.at(-1).primitives
 assert.deepEqual(shared,reduced.json.meshes[0].primitives[0],'the copy points at the same reduced data')
 assert.equal(points.attributes.POSITION,first.attributes.POSITION,'the point cloud still uses the full vertex list')
 assert.equal(reduced.json.accessors[points.attributes.POSITION].count,json.accessors[first.attributes.POSITION].count,'which is kept because it is still in use')
})

test('a reduced copy takes the place of its source and keeps the original as the alternate',async()=>{
 const {attachReduced,reducible}=await import('../src/importCleanup.js')
 const source={key:'a.glb',name:'Statue.glb',type:'glb',kind:'Prop',stage:4,enabled:true,size:900,scale:2,rotation:[0,90,0],position:[1,0,0],
  objectEdits:{materials:{0:{tint:'#ff0000'}}},cleanup:{triangles:5}}
 const other={key:'b.glb',name:'Base.glb',type:'glb',kind:'Prop',stage:4,enabled:true,size:10,scale:1,rotation:[0,0,0],position:[0,0,0]}
 const project={files:[source,other]}
 const next=attachReduced(project,source,{key:'r.glb',size:300})
 assert.equal(next.active,'r.glb')
 assert.deepEqual(next.files.map(f=>[f.key,f.enabled]),[['a.glb',false],['b.glb',true],['r.glb',true]])
 const copy=next.files[2]
 assert.deepEqual([copy.name,copy.size,copy.originalKey,copy.scale,copy.rotation,copy.objectEdits],['Statue (reduced).glb',300,'a.glb',2,[0,90,0],source.objectEdits])
 assert.equal(copy.cleanup,undefined,'the cleanup report described the old mesh')
 // Reducing the copy again still points back at the first original.
 const again=attachReduced(next,copy,{key:'s.glb',size:100}).files.at(-1)
 assert.deepEqual([again.name,again.originalKey],['Statue (reduced).glb','a.glb'])
 assert.equal(reducible(source),true)
 for(const patch of [{type:'obj'},{walkCycle:{}},{videoMotion:{}},{kind:'Piercing'},{kind:'Pendant'}])assert.equal(reducible({...source,...patch}),false)
})
