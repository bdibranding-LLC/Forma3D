import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {garmentSlot,isFittedGarment,garmentOffset,exportParts,setPart,restoreOutfit} from '../src/model.js'
import {buildParts} from '../server/app.mjs'

const manual={position:[.2,-.7,.85],rotation:[45,0,90],scale:3}
const offset={position:[.005,-.01,.02],rotation:[0,3,0],scale:1.02}
function part(kind,id,type='glb'){
 return {key:id.repeat(36)+'.'+type,name:kind+'.'+type,stage:3,enabled:true,kind,type,...manual}
}
const top=part('Top','a'), pants=part('Trousers','b','obj'), shoes=part('Footwear','c')
const brandon={source:'brandon',files:[top,pants,shoes]}

test('only Brandon shirt and pants meshes get automatic body fit',()=>{
 assert.equal(garmentSlot(brandon,top),'top')
 assert.equal(garmentSlot(brandon,pants),'trousers')
 for(const f of [shoes,part('Top','d','png'),part('Body','e'),part('Cloth','f'),null]){
  assert.equal(garmentSlot(brandon,f),null)
  assert.equal(isFittedGarment(brandon,f),false)
 }
 assert.equal(isFittedGarment({source:'import'},top),false)
 assert.equal(isFittedGarment({source:'import'},pants),false)
 assert.deepEqual(exportParts({...brandon,source:'import'}),brandon.files)
})

test('fitted offsets survive manual placement and reset independently from original transforms',()=>{
 const neutral={position:[0,0,0],rotation:[0,0,0],scale:1}
 for(const item of [top,pants]){
  assert.deepEqual(garmentOffset(item),neutral)
  const output=file=>exportParts({...brandon,files:[file]})[0]
  assert.deepEqual(output(item).position,neutral.position)
  const adjusted={...item,garmentFit:offset}
  const free={...adjusted,fitBody:false}
  const fitted=output({...free,fitBody:true})
  assert.ok(isFittedGarment(brandon,item))
  assert.equal(isFittedGarment(brandon,free),false)
  assert.ok(!('fitBody' in output(free)))
  for(const field of ['position','rotation','scale']){
   assert.deepEqual(fitted[field],offset[field])
   assert.deepEqual(output(free)[field],manual[field])
   assert.deepEqual(item[field],manual[field])
  }
  assert.equal(output({...free,enabled:false}),undefined)
 }
})

test('uploading or re-enabling a garment replaces only the corresponding fitted item',()=>{
 const newTop=part('Top','d'),newPants=part('Trousers','e')
 const files=setPart(brandon,newTop)
 assert.deepEqual(files.map(f=>f.enabled),[false,true,true,true])
 assert.deepEqual(setPart({...brandon,files},top).map(f=>f.enabled),[true,true,true,false])
 assert.deepEqual(setPart({...brandon,files},newPants).map(f=>f.enabled),[false,false,true,true,true])
 assert.deepEqual(setPart(brandon,{...newTop,fitBody:false}).map(f=>f.enabled),[true,true,true,true])
 assert.deepEqual(setPart(brandon,{...newTop,type:'png'}).map(f=>f.enabled),[true,true,true,true])
 assert.ok(brandon.files.every(f=>f.enabled))
})

test('old projects retain the active garment, latest alternate slots, manual layers and footwear',()=>{
 const legacy={...brandon,active:top.key,files:[...brandon.files,part('Top','d'),part('Trousers','e'),
  part('Footwear','f'),{...part('Trousers','0'),fitBody:false}]}
 const restored=restoreOutfit(legacy)
 assert.deepEqual(restored.files.map(f=>f.enabled),[true,false,false,false,true,true,true])
 assert.equal(restoreOutfit(restored),restored)
 assert.ok(legacy.files.every(f=>f.enabled))
 assert.deepEqual(exportParts(restored).map(f=>f.fitBody??f.fitFeet??null),['top','trousers',true,null])
})

test('render and export jobs validate one garment per slot with independent transforms',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-outfit-test-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 for(const f of brandon.files)await writeFile(join(dir,f.key),'')
 const [shirt,trousers,pair]=exportParts({...brandon,files:[{...top,garmentFit:offset},pants,shoes]})
 const [a,b,c]=buildParts(dir,'brandon',[shirt,trousers,pair])
 assert.deepEqual(a,{file:join(dir,top.key),name:top.name,fitBody:'top',...offset})
 assert.deepEqual(b,{file:join(dir,pants.key),name:pants.name,fitBody:'trousers',...garmentOffset(pants)})
 assert.equal(c.fitFeet,true)
 assert.equal(buildParts(dir,'brandon',[top])[0].fitBody,undefined)
 for(const item of [shirt,trousers]){
  assert.throws(()=>buildParts(dir,'brandon',[item,item]),/one fitted/)
  assert.throws(()=>buildParts(dir,'import',[item]),/garment/)
  assert.throws(()=>buildParts(dir,'brandon',[{...item,fitFeet:true}]),/garment/)
  assert.throws(()=>buildParts(dir,'brandon',[{...item,position:[1,2,Infinity]}]),/transforms/)
 }
 for(const fitBody of [null,'pants',true,'Body','',{}]){
  assert.throws(()=>buildParts(dir,'brandon',[{...top,fitBody}]),/garment/)
 }
})
