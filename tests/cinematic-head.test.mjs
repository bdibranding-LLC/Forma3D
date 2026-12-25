import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {mkdir,mkdtemp,readFile,readdir,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {zipSync} from 'fflate'
import {character} from '../src/model.js'
import {cinematicDefaults,cinematicSource} from '../src/cinematicHead.js'
import {checkAsset,createApp} from '../server/app.mjs'
import {cinematicHead} from '../server/cinematicHead.mjs'

const head=()=>({type:'glb',name:'Head.glb',kind:'Other head',stage:1,enabled:true,key:randomUUID()+'.glb'})
function actor(){
 const source={...head(),enabled:false},copy={...head(),originalKey:source.key}
 return {...character('Test'),files:[source,copy],active:copy.key,stage:1}
}

test('only one visible imported head is selected, including a fitted cleanup copy',()=>{
 const p=actor(),[,file]=p.files
 assert.equal(cinematicSource(p),file)
 assert.equal(cinematicSource({...p,active:null,files:[file,{...head(),stage:3,kind:'Body'}]}),file)
 for(const patch of [{enabled:false},{type:'obj'},{kind:'Prop'},{stage:3},{walkCycle:true},{rigSource:'other'}])
  assert.equal(cinematicSource({...p,files:[{...file,...patch}]}),undefined)
 for(const patch of [{source:'brandon'},{mode:'object'},{mode:'scene'},{files:[file,head()]}])
  assert.equal(cinematicSource({...p,...patch}),undefined)
})

// Tiny synthetic GLB for preflight. Blender validates real eye topology separately.
function fixtureBytes(edit=()=>{}){
 const names=['Skin','Scalp',...['Left','Right'].flatMap(s=>['eye','iris','pupil','lid margins'].map(v=>s+' '+v))]
 const pixels=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4AWPY3xDzHwAGOAKb9r5+iwAAAABJRU5ErkJggg==','base64')
 const bin=Buffer.concat([Buffer.from(new Float32Array([0,0,0,1,0,0,0,1,0, 0,0,1,0,0,1,0,0,1, 0,0,1,0,0,1]).buffer),pixels])
 const doc={
  asset:{version:'2.0'},scene:0,scenes:[{nodes:names.map((_,i)=>i)}],
  nodes:names.map((name,mesh)=>({name,mesh})),
  meshes:names.map((name,i)=>({name,primitives:[{material:Math.max(0,i-1),attributes:{POSITION:0,NORMAL:1,TEXCOORD_0:2}}]})),
  materials:[{name:'Skin',pbrMetallicRoughness:{baseColorTexture:{index:0}}},
   ...names.slice(2).map(name=>({name:'Forma3D '+name}))],
  images:[{bufferView:3,mimeType:'image/png'}],textures:[{source:0}],
  accessors:['VEC3','VEC3','VEC2'].map((type,bufferView)=>({type,bufferView,count:3,componentType:5126})),
  buffers:[{byteLength:bin.length}],
  bufferViews:[0,36,72,96].map((byteOffset,i)=>({buffer:0,byteOffset,byteLength:[36,36,24,pixels.length][i]}))
 }
 Object.assign(doc.accessors[0],{min:[0,0,0],max:[1,1,0]})
 edit(doc)
 const json=JSON.stringify(doc),size=4*Math.ceil(json.length/4),length=4*Math.ceil(bin.length/4)
 const bytes=Buffer.alloc(28+size+length)
 bytes.write('glTF');bytes.writeUInt32LE(2,4);bytes.writeUInt32LE(bytes.length,8)
 bytes.writeUInt32LE(size,12);bytes.write('JSON',16);bytes.write(json.padEnd(size),20)
 bytes.writeUInt32LE(length,20+size);bytes.write('BIN',24+size);bin.copy(bytes,28+size)
 return bytes
}

async function fixture(t){
 const data=await mkdtemp(join(tmpdir(),'forma-head-test-'))
 t.after(()=>rm(data,{recursive:true,force:true}))
 const p=actor(),revision=randomUUID()
 const db={version:1,current:p.id,projects:[p],revision}
 const state={data,workspace:{read:async()=>db},preferences:{}}
 const workspace=join(data,'workspace.json')
 await mkdir(join(data,'assets'))
 await writeFile(workspace,JSON.stringify(db))
 const file=join(data,'assets',p.active)
 const query=new URLSearchParams({project:p.id,key:p.active,revision})
 return {file,workspace,db,args:{state,settings:{active:state},input:{},query,checkAsset}}
}

test('cinematic POST requires the active editor, saved revision, selected asset and bounded numeric controls',async t=>{
 const {file,args}=await fixture(t)
 const app=createApp(args.state.data)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>app.close(resolve)))
 const origin='http://127.0.0.1:'+app.address().port
 const auth={origin,...app.access.editorHeaders()}
 const {scope}=await (await fetch(origin+'/api/health',{headers:auth})).json()
 async function post(input={},patch={},headers={}){
  const query=new URLSearchParams({...Object.fromEntries(args.query),...patch})
  const response=await fetch(origin+'/api/cinematic-head?'+query,{method:'POST',
   headers:{...auth,'Content-Type':'application/json','X-Forma-Scope':scope,...headers},body:JSON.stringify(input)})
  await response.text()
  return response.status
 }
 assert.equal(await post({},{},{'X-Forma-Scope':'stale'}),409)
 assert.equal(await post({},{},{'X-Forma-Scope':''}),403)
 assert.equal(await post({},{revision:randomUUID()}),409)
 assert.equal(await post({},{project:'other'}),400)
 assert.equal(await post({},{key:'../Head.glb'}),400)
 for(const input of [null,[],{path:'other'},{spacing:'62'},{spacing:47},{roughnessOffset:.121},
  {scatterStrength:1.51},{fuzz:-1},{stubble:2.01},{brows:false},{clump:1.01}])
  assert.equal(await post(input),400)
 for(const edit of [d=>d.images[0].uri='external.png',d=>d.buffers[0].uri='data:application/octet-stream;base64,AQ==',
  d=>d.animations=[{}],d=>d.skins=[{}],d=>d.meshes[0].primitives[0].targets=[{}],
  d=>d.nodes.pop(),d=>d.materials.push({...d.materials[0]}),d=>delete d.materials[0].pbrMetallicRoughness]){
  await writeFile(file,fixtureBytes(edit))
  assert.equal(await post(),400)
 }
})

test('only the selected GLB and validated settings reach an isolated job, late revisions discard the result',async t=>{
 const {file,workspace,db,args}=await fixture(t)
 const data=fixtureBytes(),before=await readFile(workspace)
 await writeFile(file,data)
 const zip=Buffer.from(zipSync({'readme.txt':new Uint8Array([1])}))
 const folders=[]
 async function pack(dir,source,out,settings){
  folders.push(dir)
  assert.equal(source,join(dir,'Head.glb'))
  assert.equal(out,join(dir,'SourceArt'))
  assert.equal(settings,join(dir,'settings.json'))
  assert.deepEqual((await readdir(dir)).sort(),['Head.glb','settings.json'])
  assert.deepEqual(await readFile(source),data)
  assert.deepEqual(JSON.parse(await readFile(settings,'utf8')),{...cinematicDefaults,...args.input})
  await writeFile(join(dir,'Cinematic.zip'),zip)
  return true
 }
 assert.deepEqual(await cinematicHead(args,pack),zip)
 args.input={spacing:80,roughnessOffset:-.12,scatterStrength:0,fuzz:2,stubble:0,brows:2,clump:1}
 assert.deepEqual(await cinematicHead(args,pack),zip)
 await assert.rejects(cinematicHead(args,async(...paths)=>{
  await pack(...paths)
  db.revision=randomUUID()
  return true
 }),{status:409})
 for(const dir of folders)await assert.rejects(readdir(dir),{code:'ENOENT'})
 assert.deepEqual(await readFile(file),data)
 assert.deepEqual(await readFile(workspace),before)
})
