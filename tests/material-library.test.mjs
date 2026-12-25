import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {readFile,mkdir} from 'node:fs/promises'
import {checkAsset,createApp} from '../server/app.mjs'
import {bakeForGame,localMaterials,readTiles} from '../server/materialLibrary.mjs'
import {decodeTile,encodeTile} from '../src/localTiles.js'
import {litSample,normalConvention} from '../src/materialPreview.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'

async function workspace(t){
 const data=await mkdtemp(join(tmpdir(),'forma-materials-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 return {data}
}

const wood={
 kind:'wood',name:'Chêne',scale:.25,size:2,
 color:Uint8Array.of(146,102,71,150,104,81,128,96,67,160,113,94),
 normal:Uint8Array.of(128,128,255,124,128,255,128,132,255,128,128,255),
 roughness:new Uint8Array(4).fill(146),ao:Uint8Array.of(180,205,235,248)
}
const rock={kind:'rock',name:'Slate',scale:1,size:1,color:Uint8Array.of(82,90,102)}

test('lit comparisons use processed colour, scale, normals, AO and roughness without changing the scan',()=>{
 const source={...wood,normal:Uint8Array.of(128,212,218,128,212,218,128,44,218,128,44,218)}
 const before=encodeTile(source)
 const proposed=normalConvention(source,true)
 assert.equal(proposed.normal[1],43)
 assert.deepEqual(proposed.normal.filter((_,i)=>i%3!==1),source.normal.filter((_,i)=>i%3!==1))
 const preview=tile=>litSample(tile,32,24,1)
 const current=preview(source)
 assert.notDeepEqual(preview(proposed),current)
 assert.deepEqual(preview(normalConvention(source,false)),current)
 assert.notDeepEqual(litSample(source,32,24,1,true),current)
 for(const change of [{scale:.5},{roughness:null},{ao:null},{color:new Uint8Array(12)}]){
  assert.notDeepEqual(preview({...source,...change}),current)
 }
 assert.deepEqual(encodeTile(source),before)
})

test('local material transport preserves map bytes, optional channels and UTF-8 labels in offset views',()=>{
 for(const tile of [wood,rock]){
  const bytes=encodeTile(tile)
  const padded=new Uint8Array(bytes.length+6)
  padded.set(bytes,3)
  assert.deepEqual(decodeTile(padded.subarray(3,-3)),tile)
  assert.throws(()=>decodeTile(padded.subarray(3,-4)))
  assert.throws(()=>decodeTile(padded.subarray(3,-2)))
 }
})

test('local material transport rejects invalid labels, dimensions, scales and map layouts',()=>{
 for(const change of [{name:'  '},{name:'oak/file'},{kind:'unknown'},{scale:0},{scale:Infinity},
  {size:1.5},{size:1025},{color:null},{normal:new Uint8Array(4)},{ao:new Uint8Array(12)}]){
  assert.throws(()=>encodeTile({...wood,...change}))
 }
 // Construct wire records independently of the encoder, with matching payload lengths.
 for(const [maps,length] of [[['color','color'],6],[['ao'],1],[['color','unknown'],4]]){
  const header=Buffer.from(JSON.stringify({version:1,kind:'wood',name:'Oak',scale:1,size:1,maps}))
  const bytes=Buffer.alloc(4+header.length+length)
  bytes.writeUInt32LE(header.length)
  header.copy(bytes,4)
  assert.throws(()=>decodeTile(bytes))
 }
})

test('workspace saves one tile per kind and lists metadata only, including across replacement and removal',async t=>{
 const state=await workspace(t)
 assert.deepEqual(await localMaterials(state),[])
 const metadata={name:wood.name,kind:'wood',scale:.25,size:2,normal:true,roughness:true,ao:true}
 assert.deepEqual(await localMaterials(state,'wood',encodeTile(wood)),[metadata])
 await localMaterials(state,'rock',encodeTile(rock))
 const replacement={...wood,name:'Walnut',scale:.4,color:wood.color.slice().reverse()}
 await localMaterials(state,'wood',encodeTile(replacement))
 const loaded=await readTiles({data:state.data})
 assert.equal(loaded.length,2)
 for(const tile of [replacement,rock]){
  assert.deepEqual(encodeTile(loaded.find(item=>item.kind===tile.kind)),encodeTile(tile))
 }
 const remaining=[{name:'Slate',kind:'rock',scale:1,size:1,normal:false,roughness:false,ao:false}]
 assert.deepEqual(await localMaterials(state,'wood',Buffer.alloc(0),true),remaining)
 assert.deepEqual(await localMaterials(state,'wood',Buffer.alloc(0),true),remaining)
 assert.deepEqual(await localMaterials(state),remaining)
 assert.deepEqual(await readdir(join(state.data,'materials')),['rock.tile'])
})

test('invalid replacements and removals leave the saved material intact',async t=>{
 const state=await workspace(t)
 const bytes=Buffer.from(encodeTile(wood))
 await localMaterials(state,'wood',bytes)
 for(const args of [['unknown',bytes],['wood',encodeTile(rock)],['wood',bytes.subarray(0,-1)],
  ['wood',Buffer.alloc(0)],['wood',bytes,true],['unknown',Buffer.alloc(0),true]]){
  await assert.rejects(localMaterials(state,...args),{status:400})
 }
 const tiles=await readTiles(state)
 assert.equal(tiles.length,1)
 assert.deepEqual(Buffer.from(encodeTile(tiles[0])),bytes)
})

function paintedTriangle(){
 const points=new Float32Array([0,0,0,.25,0,0,0,.25,0])
 const colors=new Float32Array([1,0,0,0,1,0,0,0,1])
 const arrays=[new Uint8Array(points.buffer),new Uint8Array(colors.buffer)]
 const doc={
  asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{mesh:0}],
  meshes:[{primitives:[{attributes:{POSITION:0,COLOR_0:1},material:0}]}],
  materials:[{name:'Oak planks',pbrMetallicRoughness:{metallicFactor:0}}],
  buffers:[{}],bufferViews:arrays.map((a,i)=>({buffer:0,byteOffset:i*a.length,byteLength:a.length,target:34962})),
  accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[.25,.25,0]},
   {bufferView:1,componentType:5126,count:3,type:'VEC3'}]
 }
 return Buffer.from(writeMotionGLB(doc,arrays,points.byteLength+colors.byteLength))
}

function bakedMaps(bytes){
 const {json,bin}=readMotionGLB(Uint8Array.from(bytes).buffer)
 const attrs=json.meshes[0].primitives[0].attributes
 assert.equal(json.accessors[attrs.TEXCOORD_0].type,'VEC2')
 assert.equal(attrs.COLOR_0,undefined)
 const mat=json.materials[0],pbr=mat.pbrMetallicRoughness
 assert.equal(mat.occlusionTexture.index,pbr.metallicRoughnessTexture.index)
 function png(texture){
  const image=json.images[json.textures[texture.index].source]
  assert.equal(image.mimeType,'image/png')
  assert.equal(image.uri,undefined)
  const {byteOffset,byteLength}=json.bufferViews[image.bufferView]
  const data=Buffer.from(bin.subarray(byteOffset,byteOffset+byteLength))
  checkAsset('png',data)
  return data
 }
 return {color:png(pbr.baseColorTexture),normal:png(mat.normalTexture),orm:png(pbr.metallicRoughnessTexture)}
}

test('game worker uses the local roughness map, embeds UVs and PNGs and skips an already mapped mesh',async t=>{
 const state=await workspace(t)
 const source=paintedTriangle(),original=Buffer.from(source)
 await localMaterials(state,'wood',encodeTile(wood))
 const first=await bakeForGame(state,source,checkAsset)
 assert.deepEqual(first.summary,{baked:1,factor:0,skipped:0,scans:1})
 const maps=bakedMaps(first.bytes)
 const polished={...wood,roughness:new Uint8Array(4).fill(28)}
 await localMaterials(state,'wood',encodeTile(polished))
 const second=bakedMaps((await bakeForGame(state,source,checkAsset)).bytes)
 assert.deepEqual(source,original)
 assert.deepEqual(second.color,maps.color)
 assert.deepEqual(second.normal,maps.normal)
 assert.notDeepEqual(second.orm,maps.orm)
 const previous=Buffer.from(first.bytes)
 const again=await bakeForGame(state,first.bytes,checkAsset)
 assert.deepEqual(again.summary,{baked:0,factor:0,skipped:1,scans:0})
 assert.deepEqual(again.bytes,previous)
})

test('game and scene exports bake the same slots, preserve standard GLB and hash the final file',async t=>{
 const root=(await workspace(t)).data,data=join(root,'data')
 await mkdir(data)
 const app=createApp(data)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>app.close(resolve)))
 const origin='http://127.0.0.1:'+app.address().port
 const headers={origin,...app.access.editorHeaders()}
 const request=(path,body,extra)=>fetch(origin+'/api/'+path,{
  method:body==null?'GET':'POST',headers:{...headers,...extra},
  body:body instanceof Uint8Array?body:JSON.stringify(body)
 })
 async function api(path,body){
  const res=await request(path,body)
  assert.ok(res.ok,String(res.status)+' '+path)
  return res.json()
 }
 const name='material-library'
 headers['X-Forma-Scope']=(await api('health')).scope
 assert.equal((await request(name,undefined,{'X-Forma-Scope':'old'})).status,409)
 assert.equal((await request(name,undefined,app.access.bridgeHeaders())).status,403)
 const meta=await api(name+'?action=save&kind=wood',encodeTile(wood))
 assert.equal(meta[0].name,wood.name)
 const preview=name+'?action=preview&kind='
 const swatch=await request(preview+'wood')
 assert.equal(swatch.headers.get('cache-control'),'no-store')
 assert.deepEqual(new Uint8Array(await swatch.arrayBuffer()),encodeTile(wood))
 assert.equal((await request(preview+'unsupported')).status,400)
 assert.equal((await request(preview+'rock')).status,404)
 assert.equal((await request(preview+'wood',undefined,{'X-Forma-Scope':'old'})).status,409)
 assert.equal((await request(preview+'wood',undefined,app.access.bridgeHeaders())).status,403)
 assert.deepEqual(await api(name),meta)
 const source=paintedTriangle(),id=randomUUID(),revision=randomUUID()
 const p={id,mode:'environment',name:'Wood',files:[],environment:{kind:'room'}}
 await api('workspace',{version:1,current:id,projects:[p],revision:null,writeId:revision})
 const scene=await request('bake-materials',source)
 assert.equal(scene.status,200)
 const bytes=Buffer.from(await scene.arrayBuffer())
 bakedMaps(bytes)
 for(const gameProfile of ['unreal','aio','glb']){
  const settings=await api('settings')
  const next=await api('settings',{revision:settings.revision,preferences:{...settings.preferences,gameProfile}})
  const result=await api('handoff?'+new URLSearchParams({project:id,revision,settings:next.revision}),source)
  const actual=await readFile(result.path),sidecar=JSON.parse(await readFile(result.sidecar))
  assert.deepEqual(actual,gameProfile==='glb'?source:bytes)
  assert.equal(sidecar.asset.sha256,createHash('sha256').update(actual).digest('hex'))
  assert.equal(sidecar.materials?.scans,gameProfile==='glb'?undefined:1)
  assert.equal(JSON.stringify(sidecar).includes(wood.name),false)
 }
 assert.deepEqual(await api(name+'?action=remove&kind=wood',Buffer.alloc(0)),[])
})
