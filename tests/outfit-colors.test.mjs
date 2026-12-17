import test from 'node:test'
import assert from 'node:assert/strict'
import {outfitChannel,outfitChannels,topLayers,withOutfitColor} from '../src/outfitColors.js'
import {character,exportParts,restoreOutfit} from '../src/model.js'
import {activeProject,editProject,timeline,travel,makeVersion,addVersion,restoreVersion} from '../src/versions.js'

const part=(kind,name)=>({key:name,type:'glb',kind,name,stage:3,enabled:true})
const top=part('Top','Jacket and shirt - Brandon.glb')
const pants=part('Trousers','Pants.glb')
const shoes=part('Footwear','Pair.glb')
const project=(files=[top,pants,shoes])=>{
  const p={...character('Brandon','brandon'),stage:3,files}
  return {current:p.id,projects:[p]}
}
const dye=(db,index,channel,value,time)=>editProject(db,db.current,p=>({
  files:p.files.map((f,i)=>index===i?withOutfitColor(f,channel,value):f)
}),time)
const colors=db=>activeProject(db).files.map(f=>f.outfitColors)

test('a top upload discovers its shirt and jacket from the GLB JSON chunk without reading geometry',async()=>{
  // The display name provides no hints. Use the same node, material and layer
  // conventions as a fitted multi-primitive top, including its hardware.
  const doc={
    asset:{version:'2.0'},
    nodes:[{mesh:0,name:'shirt01_Shirt_M_0'},{mesh:1,name:'jacket04_Layer_0'},{mesh:2,name:'jacket04_Zipper_0'}],
    meshes:[{primitives:[{material:0}]},{primitives:[{material:1},{material:2}]},{primitives:[{material:3}]}],
    materials:['Shirt_M','Layer','Layer sleeves','Zipper'].map(name=>({name}))
  }
  const text=JSON.stringify(doc)
  const json=Buffer.from(text.padEnd(Math.ceil(text.length/4)*4))
  const words=(...words)=>Buffer.from(new Uint32Array(words).buffer)
  const bytes=new Blob([words(0x46546c67,2,32+json.length,json.length,0x4e4f534a),json,words(4,0x004e4942,0)])
  const file={name:'look.glb',size:bytes.size,slice(start,end){
    assert.ok(end<=20+json.length)
    return bytes.slice(start,end)
  }}
  const layers=await topLayers(file)
  assert.deepEqual(outfitChannels({...top,name:file.name,topLayers:layers}),['jacket','shirt'])
  assert.equal(await topLayers(bytes.slice(0,30)),undefined)
  assert.equal(await topLayers(new Blob(['bad'])),undefined)
})

test('legacy file names, layer metadata, garment kinds and hardware select the right color controls',()=>{
  assert.deepEqual([top,pants,shoes].flatMap(outfitChannels),['jacket','shirt','pants','shoes'])
  assert.deepEqual(outfitChannels({...top,topLayers:['shirt','shirt','pants']}),['shirt'])
  assert.deepEqual(outfitChannels(part('Top','Hoodie.glb')),['jacket'])
  assert.deepEqual(outfitChannels({...top,type:'obj',name:'Plain.obj'}),['shirt'])
  for(const f of [{...top,enabled:false},{...shoes,type:'png'},part('Body','Original.glb')]){
    assert.deepEqual(outfitChannels(f),[])
  }
  assert.equal(outfitChannel(top,'','Jacket_M sleeves'),'jacket')
  assert.equal(outfitChannel(top,'shirt01_Shirt_M_0','Layer'),'shirt')
  assert.equal(outfitChannel(top,'jacket04_Zipper_0'),null)
  assert.equal(outfitChannel(pants,'pants01_buttons_0'),null)
  assert.equal(outfitChannel(shoes,'buckle'),'shoes')
})

test('changing and resetting one fabric preserves its sibling and never mutates an upload',()=>{
  const first=withOutfitColor(top,'shirt','#aabbcc')
  const both=withOutfitColor(first,'jacket','#112233')
  assert.deepEqual(first.outfitColors,{shirt:'#aabbcc'})
  assert.deepEqual(both.outfitColors,{shirt:'#aabbcc',jacket:'#112233'})
  assert.deepEqual(withOutfitColor(both,'jacket',null),first)
  assert.deepEqual(withOutfitColor(first,'shirt',null),top)
  assert.ok(!('outfitColors' in top))
  for(const bad of ['#abc','#zzzzzz','#11223344','112233',1,undefined]){
    assert.equal(withOutfitColor(both,'shirt',bad),both)
  }
  assert.equal(withOutfitColor(both,'shoes','#abcdef'),both)
  assert.equal(withOutfitColor(both,'shirt','#aabbcc'),both)
})

test('picker drags group per file and fabric and undo independently from resets and fit changes',()=>{
  let db=project([top,{...top,key:'another.glb',fitBody:false}])
  db=dye(db,0,'jacket','#111111',10)
  db=dye(db,0,'jacket','#222222',35)
  assert.equal(timeline(db).past.length,1)
  db=dye(db,1,'jacket','#333333',60)
  db=dye(db,1,'shirt','#444444',90)
  db=dye(db,1,'shirt',null,120)
  assert.equal(timeline(db).past.length,4)
  const beforeReset=travel(db),beforeShirt=travel(beforeReset),beforeSecond=travel(beforeShirt)
  assert.deepEqual(colors(beforeReset),[{jacket:'#222222'},{jacket:'#333333',shirt:'#444444'}])
  assert.deepEqual(colors(travel(beforeReset,true)),colors(db))
  assert.deepEqual(colors(beforeShirt),[{jacket:'#222222'},{jacket:'#333333'}])
  assert.deepEqual(colors(beforeSecond),[{jacket:'#222222'},undefined])
  assert.deepEqual(colors(travel(beforeSecond)),[undefined,undefined])
  db=dye(db,1,'shirt','#556677',150)
  db=dye(db,1,'shirt','#889900',900)
  db=editProject(db,db.current,p=>({files:[p.files[0],{...p.files[1],scale:1.1}]}),925)
  db=dye(db,1,'shirt','#abcdef',950)
  assert.equal(timeline(db).past.length,8)
  assert.equal(activeProject(travel(db)).files[1].scale,1.1)
  assert.equal(colors(travel(db))[1].shirt,'#889900')
})

test('named versions preserve all four colors and export the active fit and shoe offsets after a reload',()=>{
  const offset={position:[.01,0,0],rotation:[0,4,0],scale:1.02}
  let db=project([{...top,garmentFit:offset},pants,{...shoes,shoeFit:offset},{...top,key:'hidden.glb',enabled:false}])
  db=dye(db,0,'jacket','#123456',0)
  db=dye(db,0,'shirt','#abcdef',10)
  db=dye(db,1,'pants','#101010',20)
  db=dye(db,2,'shoes','#eeddcc',30)
  const saved=makeVersion(activeProject(db),'Winter')
  db=addVersion(db,saved)
  db=dye(db,2,'shoes','#333333',40)
  assert.equal(timeline(db).past.length,5)
  assert.equal(saved.project.files[2].outfitColors.shoes,'#eeddcc')
  db=restoreVersion(db,saved,makeVersion(activeProject(db),'Before restore','automatic'))
  const after=restoreOutfit(JSON.parse(JSON.stringify(activeProject(db))))
  const parts=exportParts(after)
  assert.deepEqual(parts.map(f=>f.outfitColors),[{jacket:'#123456',shirt:'#abcdef'},{pants:'#101010'},{shoes:'#eeddcc'}])
  assert.deepEqual(parts.map(f=>f.fitBody||f.fitFeet),['top','trousers',true])
  for(const i of [0,2])assert.deepEqual(parts[i],{...parts[i],...offset})
  assert.equal(colors(travel(db))[2].shoes,'#333333')
})
