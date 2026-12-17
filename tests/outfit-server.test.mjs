import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {buildParts} from '../server/app.mjs'
import {exportParts} from '../src/model.js'

const fit={position:[.004,0,.02],rotation:[-1,0,2],scale:.98}
const wear=(kind,key,outfitColors)=>({
 kind,key:key.repeat(36)+'.glb',type:'glb',enabled:true,name:kind+'.glb',stage:3,
 position:[.1,.2,.3],rotation:[45,30,12],scale:1,garmentFit:fit,shoeFit:fit,outfitColors
})
const top=wear('Top','a',{jacket:'#aa2222',shirt:'#10aBff'})
const pants=wear('Trousers','b',{pants:'#212121'})
const shoes=wear('Footwear','c',{shoes:'#E5DDBB'})
async function fixture(t,files){
 const dir=await mkdtemp(join(tmpdir(),'forma-outfit-colors-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 for(const file of files)await writeFile(join(dir,file.key),'')
 return dir
}

test('forwards per-item tints with fitted transforms and preserves free placement',async t=>{
 const files=[top,pants,shoes]
 const assets=await fixture(t,files)
 const parts=exportParts({source:'brandon',files})
 const jobs=buildParts(assets,'brandon',parts)
 for(const [i,part] of files.entries()){
  const flags=[{fitBody:'top'},{fitBody:'trousers'},{fitFeet:true}][i]
  assert.deepEqual(jobs[i],{file:join(assets,part.key),name:part.name,...fit,...flags,outfitColors:part.outfitColors})
  const [manual]=buildParts(assets,'import',[part])
  assert.deepEqual(manual.outfitColors,part.outfitColors)
  assert.deepEqual(manual.position,part.position)
 }
 const [reset]=buildParts(assets,'brandon',[{...top,outfitColors:{}}])
 assert.ok(!('outfitColors' in reset))
})

test('rejects malformed colors and mismatched garment slots before Blender runs',async t=>{
 const assets=await fixture(t,[top,pants,shoes])
 for(const outfitColors of [null,[],false,'#123abc',{shirt:123456},{shirt:null},{jacket:'#abc'},
  {shirt:'#11223344'},{shirt:['#112233']},{shirt:'#11223g'},{shirt:'#112233',extra:'#000000'},
  {pants:'#00ff00'},{shoes:'#ffffff'},JSON.parse('{"__proto__":"#ffffff"}')]){
  assert.throws(()=>buildParts(assets,'brandon',[{...top,outfitColors}]),/outfit color/)
 }
 for(const entry of [{...top,fitFeet:true},{...shoes,fitBody:'trousers'},{...pants,fitBody:'top'}]){
  assert.throws(()=>buildParts(assets,'brandon',[entry]),/outfit color/)
 }
})
