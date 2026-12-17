import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {buildParts,buildNecklaceJob} from '../server/app.mjs'
import {character,exportParts,included,setPart,restoreOutfit} from '../src/model.js'
import {activeProject,editProject,travel,timeline} from '../src/versions.js'
import {necklaceDefaults,applyItem,wardrobeItem,effectiveNecklace,toggleLayer,surfaces,validNecklace} from '../src/wardrobe.js'

const file=(kind,key)=>({kind,key:key.repeat(36)+'.glb',stage:3,type:'glb',enabled:true,
 name:kind+'.glb',scale:1,position:[0,0,0],rotation:[0,0,0]})
const top={...file('Top','a'),topLayers:['jacket','shirt'],outfitColors:{jacket:'#334455',shirt:'#ddccee'}}
const shoe=file('Footwear','b'),body=file('Body','c'),other=file('Top','d')
const p={...character('Brandon','brandon'),files:[top,shoe,body],necklace:necklaceDefaults}
const withTop=f=>({...p,files:[f,shoe,body]})
const charm={...file('Pendant','e'),enabled:false}
const imported={...necklaceDefaults,shape:'import',pendantKey:charm.key}

test('all visibility combinations preserve the fitted slot, old project and dye settings',()=>{
 const shirtOnly=toggleLayer(top,'jacket'),hoodOnly=toggleLayer(top,'shirt')
 const neither=toggleLayer(hoodOnly,'jacket')
 assert.deepEqual(exportParts(withTop(shirtOnly))[0].hiddenLayers,['jacket'])
 assert.deepEqual(exportParts(withTop(hoodOnly))[0].hiddenLayers,['shirt'])
 assert.deepEqual(included(withTop(neither)),[shoe,body])
 assert.deepEqual(surfaces(withTop(neither)),['shirt','skin'])
 assert.deepEqual(toggleLayer(neither,'shirt'),shirtOnly)
 assert.deepEqual(toggleLayer(shirtOnly,'jacket'),top)
 assert.ok(!('hiddenLayers' in top))
 const replaced=restoreOutfit({...p,files:setPart(withTop(neither),other)})
 assert.equal(replaced.files[0].enabled,false)
 assert.deepEqual(toggleLayer(replaced.files[0],'shirt'),shirtOnly)
 const hiddenShoe=toggleLayer(shoe,'shoes')
 assert.equal(hiddenShoe.enabled,false)
 assert.deepEqual(toggleLayer(hiddenShoe,'shoes'),shoe)
 const hiddenLook=wardrobeItem({...p,files:[hiddenShoe]},'Hidden')
 assert.deepEqual(hiddenLook.pieces,[hiddenShoe])
 assert.deepEqual(included({...p,...applyItem(p,hiddenLook)}),[body])
})
test('a hidden contact surface falls back to skin without editing the saved preference',()=>{
 const hidden=withTop(toggleLayer(top,'shirt'))
 assert.equal(effectiveNecklace(hidden).surface,'skin')
 assert.equal(hidden.necklace.surface,'shirt')
 assert.equal(effectiveNecklace(p).surface,'shirt')
 assert.equal(effectiveNecklace({...p,source:'import'}),null)
 assert.equal(effectiveNecklace({...p,necklace:{...necklaceDefaults,enabled:false}}),null)
 assert.equal(effectiveNecklace({...p,necklace:{...necklaceDefaults,length:Infinity}}),null)
})
test('saves immutable wardrobe revisions and restores only clothing on a second compatible character',()=>{
 const entry=wardrobeItem({...p,necklace:imported,files:[...p.files,charm]},'  Blue  ')
 assert.equal(entry.name,'Blue')
 assert.notEqual(entry.pieces[0],top)
 assert.equal(entry.pieces.length,2)
 const newer={...character('Another','brandon'),files:[other,body],hair:4,sculpt:{age:7},move:6}
 const next={...newer,...applyItem(newer,JSON.parse(JSON.stringify(entry)))}
 assert.deepEqual(included(next),[body,top,shoe])
 assert.equal(next.files[0].enabled,false)
 assert.equal(next.files.at(-1).key,charm.key)
 assert.deepEqual(next.necklace,imported)
 for(const field of ['id','hair','sculpt','move'])assert.equal(next[field],newer[field])
 assert.throws(()=>applyItem(character('Custom'),entry),/compatible/)
 const variation=wardrobeItem(p,'Chain','necklace')
 assert.deepEqual(applyItem(newer,variation),{necklace:necklaceDefaults})
})
test('history coalesces chain sliders separately and keeps visibility reversible',()=>{
 let db={current:p.id,projects:[p]}
 for(const [field,value] of [['width',3],['width',5],['length',67],['pendant',false],['pendant',true]]){
  db=editProject(db,p.id,old=>({necklace:{...old.necklace,[field]:value}}),3)
 }
 assert.equal(timeline(db).past.length,4)
 assert.equal(activeProject(travel(db)).necklace.pendant,false)
 assert.deepEqual(activeProject(travel(travel(travel(travel(db))))).necklace,necklaceDefaults)
})
test('Blender jobs restrict visibility, settings and file paths to the expected local inputs',async t=>{
 const assets=await mkdtemp(join(tmpdir(),'forma-necklace-'))
 t.after(()=>rm(assets,{recursive:true,force:true}))
 for(const f of [top,shoe,charm])await writeFile(join(assets,f.key),'')
 const [part]=buildParts(assets,'brandon',exportParts({...p,files:[toggleLayer(top,'shirt')]}))
 assert.deepEqual(part.hiddenLayers,['shirt'])
 for(const invalid of [[1],['all'],['shirt','jacket'],'shirt',null,{}])
  assert.throws(()=>buildParts(assets,'brandon',[{...top,hiddenLayers:invalid}]),/layers/)
 assert.throws(()=>buildParts(assets,'brandon',[{...shoe,hiddenLayers:['shirt']}]),/layers/)
 assert.deepEqual(buildNecklaceJob(assets,'brandon',{...necklaceDefaults,pendantFile:'custom.obj'}),necklaceDefaults)
 assert.equal(buildNecklaceJob(assets,'brandon',imported).pendantFile,join(assets,charm.key))
 assert.throws(()=>buildNecklaceJob(assets,'import',necklaceDefaults))
 assert.throws(()=>buildNecklaceJob(assets,'brandon',{...imported,pendantKey:'d'.repeat(36)+'.obj'}),/missing/)
 for(const patch of [{width:0},{roughness:-1},{shape:'invalid'},{length:'56'},{stone:'#abc'},
  {position:31},{turn:181},{size:35},{surface:'pants'},{loopX:100},{pendantKey:'../file.glb'}]){
  assert.ok(!validNecklace({...imported,...patch}))
  assert.throws(()=>buildNecklaceJob(assets,'brandon',{...imported,...patch}))
 }
})
