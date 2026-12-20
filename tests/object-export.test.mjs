import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {buildParts,createApp} from '../server/app.mjs'
import {queueBuild} from '../server/mcp-build.mjs'
import {character,exportParts} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'

const edits={size:[.01,2,100],pivot:[.1,-.2,0],color:'#aA3010',roughness:0,metalness:1,spin:'z'}
const prop={kind:'Prop',key:'a'.repeat(36)+'.glb',stage:4,type:'glb',enabled:true,name:'Wheel.glb',
 position:[1,2,3],rotation:[10,20,30],scale:2,objectEdits:edits}
const project={...objectProject('Assembly'),files:[prop,{...prop,key:'b'.repeat(36)+'.glb',enabled:false}]}

async function fixture(t){
 const dir=await mkdtemp(join(tmpdir(),'forma-object-export-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await writeFile(join(dir,prop.key),'')
 return dir
}

test('visible props keep placement, pivot, stretch, finish and animation in the Blender job',async t=>{
 const dir=await fixture(t)
 const parts=buildParts(dir,'import',exportParts(project))
 assert.deepEqual(parts,[{file:join(dir,prop.key),name:prop.name,position:prop.position,rotation:prop.rotation,
  scale:prop.scale,objectEdits:edits}])
 for(const objectEdits of [undefined,{},...Object.entries(edits).map(([k,v])=>({[k]:v}))]){
  const [part]=buildParts(dir,'import',[{...prop,objectEdits}])
  assert.deepEqual(part.objectEdits,Object.keys(objectEdits||{}).length?objectEdits:undefined)
 }
})

test('the build API rejects invalid edits or attaching edits to body and clothing slots',async t=>{
 const dir=await fixture(t)
 for(const objectEdits of [false,null,[],1,'',JSON.parse('{"__proto__":{}}'),{path:'x'},{size:[1,1]},
  {size:[1,1,0]},{size:[1,1,100.1]},{size:['1',1,1]},{pivot:[0,0,Infinity]},{pivot:[0,0,10001]},
  {color:'#123'},{color:['#ffffff']},{roughness:1.2},{roughness:null},{metalness:-1},{metalness:'0'},
  {spin:'all'},{spin:0},{spin:null}]){
  assert.throws(()=>buildParts(dir,'import',[{...prop,objectEdits}]),{status:400})
 }
 for(const kind of ['Body','Top','Hair','Other part',undefined])
  assert.throws(()=>buildParts(dir,'import',[{...prop,kind}]),{status:400})
 assert.throws(()=>buildParts(dir,'brandon',[prop]),{status:400})
})

test('health advertises object editing and the MCP build adapter passes edits to scenes and stills',async t=>{
 const dir=await fixture(t)
 const app=createApp(dir)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(()=>new Promise(resolve=>app.close(resolve)))
 const health=await (await fetch('http://127.0.0.1:'+app.address().port+'/api/health',{headers:app.access.editorHeaders()})).json()
 assert.equal(health.objectEdits,true)
 const api=async(path,method,data)=>{
  if(path==='health')return health
  assert.equal(path,'build')
  assert.equal(method,'POST')
  return data
 }
 for(const format of ['blend','preview']){
  const result=await queueBuild(api,project,[],format,{...health,blender:true})
  assert.equal(result.parts.length,1)
  assert.deepEqual(result.parts[0].objectEdits,edits)
  if(format==='preview')assert.equal(result.render.fitObject,true)
  else assert.equal(result.render,undefined)
 }
 const imported={...character('Character with prop'),files:[{...prop,objectEdits:undefined}]}
 const legacy=await queueBuild(api,imported,[],'preview',{...health,blender:true})
 assert.equal(legacy.render.fitObject,undefined)
 assert.deepEqual(legacy.render.camera.position,[0,.9,5])
})
