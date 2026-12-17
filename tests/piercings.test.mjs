import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {buildPiercingJob} from '../server/app.mjs'
import {applyItem,wardrobeItem,necklaceDefaults} from '../src/wardrobe.js'
import {character,exportParts,included} from '../src/model.js'
import {activeProject,editProject,timeline,travel} from '../src/versions.js'
import {
  activePiercings,changePiercing,centered,maxPiercings,newPiercing,siteNames,
  splitPiercing,styleNames,validPiercing,validPiercings
} from '../src/piercings.js'
import {parsePiercingMesh,validatePiercingUpload} from '../src/piercingImport.js'
import {buildImportedPiercing} from '../tools/import_piercing.mjs'
import {readHeads} from './read-heads.mjs'

const first=newPiercing()
const anchor={side:'left',triangle:4645,weights:[.01,.85,.14]}
const pair={...first,anchor,side:'both'}
const key=crypto.randomUUID()+'.obj'
const upload={kind:'Piercing',key,enabled:false,stage:3,type:'obj',name:'Silver.obj'}
const custom=changePiercing(pair,{style:'import',piercingKey:key})
const fixture={...character('Brandon','brandon'),files:[upload],necklace:necklaceDefaults,piercings:[custom]}
const obj='v -1 0 0\nv 1 0 0\nv 0 1 1\nf 1 2 3\n'

test('all site and design combinations survive JSON, constrained sites and resets',()=>{
  for(const site of Object.keys(siteNames))for(const style of Object.keys(styleNames)){
    const item=changePiercing(pair,{site,style,...(style==='import'?{piercingKey:key}:{})})
    assert.equal(validPiercing(JSON.parse(JSON.stringify(item))),true,site+' '+style)
    assert.equal(item.side,centered(site)?'center':'both')
    if(site!=='lobe')assert(!item.anchor)
  }
  const [a,b]=splitPiercing(pair)
  assert.equal(a.side,'left')
  assert.equal(b.side,'right')
  assert.deepEqual(a.anchor,b.anchor)
  assert.equal(validPiercings([a,b]),true)
  assert.equal(validPiercings([a,a]),false)
  assert.equal(validPiercings(Array.from({length:maxPiercings+1},()=>newPiercing())),false)
  assert.equal(changePiercing(a,{anchor:undefined}).anchor,undefined)
  assert.equal(changePiercing(custom,{style:'stud'}).piercingKey,undefined)
})

test('only visible, valid recipes export, with sanitized anchors and trusted local paths',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-piercing-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await writeFile(join(dir,key),obj)
  const saved=activePiercings({...fixture,piercings:[custom,{...newPiercing(),enabled:false}]})
  assert.deepEqual(saved,[custom])
  assert.deepEqual(included(fixture),[])
  assert.deepEqual(exportParts({...fixture,files:[{...upload,enabled:true}]}),[])
  const recipes=buildPiercingJob(dir,'brandon',[{...custom,piercingFile:'elsewhere',anchor:{...anchor,bad:true}}])
  assert.deepEqual(recipes,[{...custom,piercingFile:join(dir,key)}])
  assert.throws(()=>buildPiercingJob(dir,'import',saved))
  for(const delta of [{site:'toString'},{style:'unknown'},{size:-1},{x:19},{y:'1'},{angle:Infinity},
    {roughness:.01},{metal:'green'},{piercingKey:'../other.obj'},{gauge:4},{anchor:{...anchor,triangle:80902}},
    {anchor:{...anchor,weights:[-.02,.12,.90]}},{anchor:{...anchor,weights:[.3,.7,.1]}},
    {side:'center'},{gem:1},{enabled:false}]){
    assert.throws(()=>buildPiercingJob(dir,'brandon',[{...custom,...delta}]))
  }
})

test('[library] an imported piercing fits both anchors with the selected finish and size',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'forma-piercing-'))
  t.after(()=>rm(dir,{recursive:true,force:true}))
  await writeFile(join(dir,key),obj)
  const recipes=buildPiercingJob(dir,'brandon',[custom])
  const group=await buildImportedPiercing(recipes[0],{head:readHeads('a','previous').children[0]})
  assert.equal(group.children.length,2)
  for(const side of group.children){
    const mesh=side.children[0]
    assert.equal(mesh.material.color.getHexString(),custom.metal.slice(1))
    mesh.geometry.computeBoundingBox()
    const {min,max}=mesh.geometry.boundingBox
    assert.equal(min.z,0)
    assert(Math.abs((max.x-min.x)*1000-custom.size)<1e-5)
  }
})

test('looks and variations retain the piercing asset but never replace unrelated sculpt or necklace edits',()=>{
  const look=wardrobeItem(fixture,'Full look')
  const variation=wardrobeItem(fixture,'Pair','piercing',custom)
  const target={...character('Other','brandon'),sculpt:{neckWidth:20},piercings:[newPiercing('lip')]}
  const updated={...target,...applyItem(target,variation)}
  assert.equal(updated.piercings.length,2)
  assert.notEqual(updated.piercings[1].id,custom.id)
  assert.deepEqual(updated.piercings[1].anchor,anchor)
  assert.deepEqual(updated.files,[upload])
  assert.equal(updated.necklace,undefined)
  const dressed={...updated,...applyItem(updated,look)}
  assert.deepEqual(dressed.files,[upload])
  assert.deepEqual(dressed.sculpt,target.sculpt)
  assert.deepEqual(dressed.piercings,[custom])
  assert.notEqual(dressed.piercings[0].anchor,custom.anchor)
  assert.deepEqual(dressed.necklace,necklaceDefaults)
  const old={...look}
  delete old.piercings
  assert.equal('piercings' in applyItem(target,old),false)
  assert.throws(()=>applyItem(character('Blank'),variation),/compatible/)
})

test('undo combines one gesture and separates other settings, visibility and other piercings',()=>{
  const p={...fixture,piercings:splitPiercing(pair)}
  let db={current:p.id,projects:[p]}
  for(const [i,patch] of [[0,{x:1}],[0,{x:2}],[0,{size:7}],[1,{size:9}],[1,{enabled:false}],[1,{enabled:true}]]){
    db=editProject(db,p.id,old=>({piercings:old.piercings.map((v,j)=>i===j?changePiercing(v,patch):v)}),23)
  }
  assert.equal(timeline(db).past.length,5)
  assert.equal(activeProject(travel(db)).piercings[1].enabled,false)
  while(timeline(db).past.length)db=travel(db)
  assert.deepEqual(activeProject(db).piercings,p.piercings)
  assert.equal(activeProject(travel(db,true)).piercings[0].x,2)
})

function testGLB(){
  const bin=Buffer.from(new Float32Array([0,0,0,2,0,0,1,1,.25]).buffer)
  const gltf={asset:{version:'2.0'},buffers:[{byteLength:bin.length}],bufferViews:[{buffer:0,byteLength:bin.length}],
    accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[0,0,0],max:[2,1,.25]}],
    materials:[{pbrMetallicRoughness:{baseColorTexture:{index:0}}}],textures:[{source:0}],images:[{bufferView:0,mimeType:'image/png'}],
    meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],nodes:[{mesh:0,scale:[-1,1,1]}],scenes:[{nodes:[0]}],scene:0}
  const raw=JSON.stringify(gltf),json=Buffer.from(raw.padEnd(Math.ceil(raw.length/4)*4))
  const words=(...values)=>Buffer.from(new Uint32Array(values).buffer)
  return Buffer.concat([words(0x46546c67,2,28+json.length+bin.length,json.length,0x4E4F534A),json,words(bin.length,0x004e4942),bin])
}
test('a transformed GLB with a texture and a plain OBJ import as front-facing metal',async()=>{
  for(const [name,data] of [['custom.obj',obj],['custom.glb',testGLB()]]){
    const file=new File([data],name)
    await validatePiercingUpload(file)
    const geo=await parsePiercingMesh(await file.arrayBuffer(),name.split('.')[1])
    assert(geo.attributes.normal.array.every(Number.isFinite))
    assert.equal(geo.attributes.position.count,3)
    assert.equal(geo.boundingBox.min.z,0)
    assert.equal(geo.boundingBox.max.x,.5)
  }
  await assert.rejects(validatePiercingUpload({size:11*1024**2}),/10 MB/)
  await assert.rejects(validatePiercingUpload(new File([obj],'wrong.ply')),/GLB or OBJ/)
  await assert.rejects(validatePiercingUpload(new File([obj+'f 1 2 3\n'.repeat(40000)],'huge.obj')),/40,000/)
})
