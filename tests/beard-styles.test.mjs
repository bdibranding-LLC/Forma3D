import test from 'node:test'
import assert from 'node:assert/strict'
import {beardStyles,beardStyle,isBeardStyle,beardPicks,beardFavoritesKey,setBeardSurface} from '../src/beardStyles.js'
import {createFavoriteStore,favoritesKey} from '../src/hairFavorites.js'

test('old projects and malformed beard selections keep the original full beard',()=>{
 for(const p of [null,{}, {beard:'shaved '},{beard:'stubble '},{beard:1},{beard:['short']}])assert.equal(beardStyle(p),'full')
 assert.deepEqual(beardStyles.map(s=>s.id),['full','short','stubble','goatee','mustache','shaved'])
 assert.equal(beardStyles.find(s=>s.id==='shaved').label,'Clean shaven')
 for(const {id} of beardStyles)assert.equal(beardStyle({beard:id}),id)
})

test('every beard change swaps the paired head and lining, keeping the scalp hair intact',()=>{
 const nodes=Object.fromEntries(['Head','Mouth','BareHead','BareMouth','Beard','BeardUndercoat','Hair_2'].map(name=>[name,{name,visible:true}]))
 const model={getObjectByName:name=>nodes[name]}
 for(const id of ['shaved','full','stubble','mustache','goatee','short','shaved','full']){
  const head=setBeardSurface(model,id)
  const bare=['shaved','stubble'].includes(id)
  assert.equal(head,bare?nodes.BareHead:nodes.Head)
  assert.ok(head.visible)
  for(const key of ['Head','Mouth']){
   assert.equal(nodes[key].visible,!bare)
   assert.equal(nodes['Bare'+key].visible,bare)
  }
  assert.equal(nodes.Beard.visible,id==='full')
  assert.equal(nodes.BeardUndercoat.visible,id==='full')
  assert.equal(nodes.Hair_2.visible,true)
 }
})

test('starred beard styles move first, with remaining styles still available exactly once',()=>{
 const ids=keys=>beardPicks(keys).map(s=>s.id)
 assert.deepEqual(ids(['shaved','goatee','short','goatee','stale']),['shaved','goatee','short','full','stubble','mustache'])
 assert.deepEqual(ids([]),['full','short','stubble','goatee','mustache','shaved'])
})

test('favoriting facial hair persists separately from hairstyle quick picks',()=>{
 const data=new Map()
 const host={localStorage:{getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)}}
 const hair=createFavoriteStore(host)
 const beards=()=>createFavoriteStore(host,beardFavoritesKey,isBeardStyle)
 const beard=beards()
 hair.toggle('preset:3')
 beard.toggle('mustache')
 beard.toggle('preset:3')
 beard.toggle('short')
 beard.toggle('shaved')
 assert.notEqual(beardFavoritesKey,favoritesKey)
 assert.deepEqual(beards().snapshot().keys,['shaved','short','mustache'])
 beard.toggle('shaved')
 assert.deepEqual(beards().snapshot().keys,['short','mustache'])
 beard.toggle('short')
 assert.deepEqual(beards().snapshot().keys,['mustache'])
 assert.deepEqual(createFavoriteStore(host).snapshot().keys,['preset:3'])
})
