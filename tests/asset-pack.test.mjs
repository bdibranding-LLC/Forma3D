import test from 'node:test'
import assert from 'node:assert/strict'
import {encodePack,decodePack,hairFrom,applyHair,hairData,poseData,garmentData,addPreset,removePreset,presetList,packFileName,packSchema} from '../src/assetPack.js'
import {encodeTile} from '../src/localTiles.js'
import {armPresets} from '../src/slatePoses.js'

const glb=()=>{const b=new Uint8Array(64);b.set(new TextEncoder().encode('glTF'));return b}
const tile=()=>encodeTile({name:'Oak',kind:'wood',scale:1.2,size:2,color:new Uint8Array(12).fill(120)})
const pose={Right:{gesture:'custom',...armPresets.wave},Left:{gesture:'fist'}}
const hair={hair:'e57cb348aaf0c430',hairColor:'#AA5522',hairline:{height:3,left:0,right:0,peak:2},hairFit:{position:[0,1.6,0],rotation:[0,0,0],scale:1.1}}
const garment={kind:'Top',type:'glb',position:[0,0,0],rotation:[0,0,0],scale:1,design:{length:1,fit:1.1,layer:'outer',fabric:'denim',roughness:.9},outfitColors:{shirt:'#112233'},hiddenLayers:['jacket']}
const items=()=>[
 {kind:'hair',name:'Copper caesar',data:hair},
 {kind:'pose',name:'Wave and fist',data:pose},
 {kind:'garment',name:'Jacket.glb',data:garment,bytes:glb()},
 {kind:'material',name:'Oak',bytes:tile()}
]

test('a pack with all four kinds reads back the same',async()=>{
 const blob=await encodePack({name:'Starter set',items:items()})
 const pack=await decodePack(blob)
 assert.equal(pack.name,'Starter set')
 assert.deepEqual(pack.items.map(i=>i.kind),['hair','pose','garment','material'])
 assert.equal(pack.items[0].data.hairColor,'#aa5522')
 assert.deepEqual(pack.items[1].data.Left,{gesture:'fist'})
 assert.equal(pack.items[1].data.Right.bend,armPresets.wave.bend)
 assert.deepEqual(pack.items[2].data,garment)
 assert.deepEqual([...pack.items[2].bytes],[...glb()])
 assert.deepEqual([...pack.items[3].bytes],[...tile()])
 assert.equal(pack.items[3].data,undefined)
})

test('only known fields travel in a pack',async()=>{
 const extra=[{kind:'hair',name:'Plain',data:{...hair,path:'C:/Users/me',notes:'private'}},
  {kind:'garment',name:'Top.glb',data:{...garment,key:'abc.glb',originalKey:'x.glb',size:5},bytes:glb()}]
 const text=await (await encodePack({name:'Clean',items:extra})).text()
 for(const word of ['Users','private','abc.glb','originalKey'])assert.ok(!text.includes(word),word)
})

async function tamper(change){
 const bytes=new Uint8Array(await (await encodePack({name:'Starter set',items:items()})).arrayBuffer())
 return new Blob([change(bytes)??bytes])
}
function manifest(bytes,edit){
 const length=new DataView(bytes.buffer).getUint32(12,true)
 const json=JSON.parse(new TextDecoder().decode(bytes.subarray(16,16+length)))
 edit(json)
 const next=new TextEncoder().encode(JSON.stringify(json)),out=new Uint8Array(16+next.length+bytes.length-16-length)
 out.set(bytes.subarray(0,12));new DataView(out.buffer).setUint32(12,next.length,true)
 out.set(next,16);out.set(bytes.subarray(16+length),16+next.length)
 return out
}

test('damaged, foreign and newer packs are refused with a reason',async()=>{
 await assert.rejects(decodePack(new Blob(['not a pack at all, just some text'])),/Choose a Forma3D pack file/)
 await assert.rejects(decodePack(await tamper(b=>{b[b.length-3]^=1})),/damaged/)
 await assert.rejects(decodePack(await tamper(b=>b.subarray(0,b.length-5))),/cannot read|damaged/)
 await assert.rejects(decodePack(await tamper(b=>{const o=new Uint8Array(b.length+4);o.set(b);return o})),/damaged/)
 await assert.rejects(decodePack(await tamper(b=>manifest(b,m=>{m.schema='forma3d/pack/2'}))),/newer Forma3D/)
 assert.equal(packSchema,'forma3d/pack/1')
})

test('items with settings outside the allowed ranges are refused',async()=>{
 const edits=[
  m=>{m.items[0].data.hair='../../etc'},
  m=>{m.items[0].data.hairColor='red'},
  m=>{m.items[0].data.hairline.height=99},
  m=>{m.items[0].data.hairFit.scale=1e9},
  m=>{m.items[1].data.Right.bend=4000},
  m=>{m.items[1].data={}},
  m=>{m.items[2].data.kind='Body'},
  m=>{m.items[2].data.design.fabric='gold'},
  m=>{m.items[2].data.outfitColors.shirt='url(x)'},
  m=>{m.items[2].name='..\\evil.glb'},
  m=>{m.items[3].data={any:1}},
  m=>{m.items[0].kind='script'},
  m=>{m.items[0].file=m.items[2].file}
 ]
 for(const edit of edits)await assert.rejects(decodePack(await tamper(b=>manifest(b,edit))),Error,String(edit))
 const notModel=items();notModel[2].bytes=new Uint8Array(64)
 await assert.rejects(encodePack({name:'x',items:notModel}))
 const notTile=items();notTile[3].bytes=new Uint8Array(40)
 await assert.rejects(encodePack({name:'x',items:notTile}))
 await assert.rejects(encodePack({name:'',items:items()}),/Name the pack/)
 await assert.rejects(encodePack({name:'x',items:[]}),/between 1 and 200/)
})

test('a hair preset is taken from a character and applied to another',()=>{
 const from={source:'import',hair:hair.hair,hairColor:'#aa5522',hairlines:{[hair.hair]:hair.hairline},hairFit:hair.hairFit}
 const data=hairFrom(from)
 assert.deepEqual(data,hairData(hair))
 const target={source:'import',hair:0,hairColor:null,hairlines:{other:{height:1,left:0,right:0,peak:0}},files:[]}
 const patch=applyHair(target,data,new Set([hair.hair]))
 assert.equal(patch.hair,hair.hair)
 assert.deepEqual(patch.hairFit,hair.hairFit)
 assert.deepEqual(patch.hairlines,{other:target.hairlines.other,[hair.hair]:hair.hairline})
 assert.throws(()=>applyHair(target,data,new Set()),/not in your hair library/)
 assert.throws(()=>applyHair({...target,mode:'object'},data,new Set([hair.hair])),/Open a character/)
 assert.equal(hairFrom({source:'import',hair:0}),null)
})

test('studio hair keeps its beard and needs the studio character',()=>{
 const data=hairFrom({source:'brandon',hair:3,hairColor:null,hairlines:{},beard:'full',mustache:false,beardColor:'#000000'})
 assert.deepEqual(data,{hair:3,hairColor:null,beard:'full',mustache:false,beardColor:'#000000'})
 assert.throws(()=>applyHair({source:'import',hairlines:{}},data,[]),/studio character/)
 const patch=applyHair({source:'brandon',hair:1,hairlines:{3:{height:2,left:0,right:0,peak:0}}},data,[])
 assert.deepEqual(patch,{hair:3,hairColor:null,hairlines:{},active:null,beard:'full',mustache:false,beardColor:'#000000'})
})

test('presets are saved by name, replaced by name, capped and removed',()=>{
 let db={version:1,projects:[]}
 db=addPreset(db,'pose','Wave',pose,'a')
 db=addPreset(db,'hair','Copper',hair,'b')
 db=addPreset(db,'pose','wave',{Left:{gesture:'point'}},'c')
 assert.deepEqual(presetList(db).map(p=>[p.id,p.kind,p.name]),[['a','pose','wave'],['b','hair','Copper']])
 assert.deepEqual(presetList(db)[0].data,{Left:{gesture:'point'}})
 assert.throws(()=>addPreset(db,'garment','x',garment))
 assert.throws(()=>addPreset(db,'pose','x',{}))
 let full=db
 for(let i=0;i<99;i++)full=addPreset(full,'pose','p'+i,pose)
 assert.throws(()=>addPreset(full,'pose','one more',pose),/100 presets/)
 assert.equal(presetList(addPreset(full,'pose','p5',pose)).length,101)
 db=removePreset(removePreset(db,'a'),'b')
 assert.equal('presets' in db,false)
 assert.deepEqual(presetList({presets:[{id:'x',kind:'pose',name:'bad',data:{Right:{gesture:'custom',bend:9999}}},null,7]}),[])
})

test('pose and garment checks, and file names',()=>{
 assert.deepEqual(poseData({Right:{gesture:'wave'}}),{Right:{gesture:'wave'}})
 assert.throws(()=>poseData({Right:{gesture:'auto'}}))
 assert.throws(()=>garmentData({...garment,kind:'Footwear'}))
 assert.deepEqual(garmentData({kind:'Footwear',type:'obj',position:[0,0,0],rotation:[0,0,0],scale:2}),{kind:'Footwear',type:'obj',position:[0,0,0],rotation:[0,0,0],scale:2})
 assert.equal(packFileName(' My / pack: one '),'My-pack-one')
 assert.equal(packFileName('///'),'pack')
})
