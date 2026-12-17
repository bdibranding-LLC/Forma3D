import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {browseLibrary} from '../src/hair.js'
import {hairStyles} from '../src/model.js'
import {createFavoriteStore,favoritesKey,quickPicks} from '../src/hairFavorites.js'

const first={root:'1111111111111111',id:'1111111111111111',label:'First'}
const second={root:'2222222222222222',id:'2222222222222222',label:'Second'}
const wavy={root:'3333333333333333',id:2,label:'Local wave'}
const library=[first,second,wavy]

function browser(raw=null){
 const target=new EventTarget()
 target.localStorage={
  getItem(k){assert.equal(k,favoritesKey);return raw},
  setItem(k,v){assert.equal(k,favoritesKey);raw=v}
 }
 return target
}

test('favorites persist newest first, unstar cleanly and notify both picker surfaces',()=>{
 const host=browser()
 const store=createFavoriteStore(host)
 const snapshots=[],unsubscribe=store.subscribe(()=>snapshots.push(store.snapshot().keys))
 let count=0
 const stop=store.subscribe(()=>count++)
 store.toggle(first.root)
 store.toggle(second.root)
 stop()
 store.toggle(first.root)
 assert.deepEqual(snapshots,[[first.root],[second.root,first.root],[second.root]])
 assert.equal(count,2)
 assert.deepEqual(createFavoriteStore(host).snapshot(),{keys:[second.root],temporary:false})
 unsubscribe()
 store.toggle(second.root)
 assert.equal(snapshots.length,3)
 assert.deepEqual(createFavoriteStore(host).snapshot().keys,[])
})

function checkSharedFavorites(library,first,wavy){
 const keys=[first.root,wavy.root,'preset:0','preset:3','preset:4']
 const {favorites,defaults}=quickPicks(library,'brandon',keys)
 assert.deepEqual(favorites.map(p=>p.hair),[first.root,2,0,3,4])
 assert.equal(favorites[1].label,'Wavy')
 assert.deepEqual(defaults.map(p=>p.hair),[1])
 const imported=quickPicks(library,'import',keys)
 assert.deepEqual(imported.favorites.map(p=>p.hair),[first.root,wavy.root])
 assert.deepEqual(imported.defaults,[])
 assert.deepEqual(quickPicks(library,'brandon',[]).defaults.map(p=>[p.hair,p.label]),hairStyles)
}

test('numeric presets and imported styles resolve one shared favorite with no duplicate tile',()=>{
 checkSharedFavorites(library,first,wavy)
})

test('[library] installed catalog favorites share the Wavy preset',()=>{
 const installed=browseLibrary(JSON.parse(readFileSync(new URL('../public/hair/forma-tags.json',import.meta.url))).styles)
 checkSharedFavorites(installed,installed.find(s=>typeof s.id==='string'),installed.find(s=>s.id===2))
})

test('invalid, duplicate or unavailable local entries cannot create arbitrary picks',()=>{
 for(const value of ['[','"text"','{}','null'])assert.deepEqual(createFavoriteStore(browser(value)).snapshot().keys,[])
 const unknown='0000000000000000'
 const host=browser(JSON.stringify([1,null,'../../file','preset:999',first.root,unknown,first.root,{}]))
 const store=createFavoriteStore(host)
 store.toggle('unknown')
 assert.deepEqual(store.snapshot().keys,[first.root,unknown])
 assert.deepEqual(quickPicks(library,'brandon',store.snapshot().keys).favorites.map(p=>p.hair),[first.root])
})

test('a blocked browser keeps session picks without reporting them as persisted',()=>{
 const store=createFavoriteStore({get localStorage(){throw Error('Storage blocked')}})
 store.toggle(first.root)
 assert.deepEqual(store.snapshot(),{keys:[first.root],temporary:true})
 store.toggle(first.root)
 assert.deepEqual(store.snapshot(),{keys:[],temporary:true})
})

test('other tabs and remounting the inspector refresh saved picks',()=>{
 const host=browser(),store=createFavoriteStore(host),other=createFavoriteStore(host)
 const unsubscribe=store.subscribe(()=>{})
 other.toggle(first.root)
 host.dispatchEvent(Object.assign(new Event('storage'),{key:favoritesKey}))
 assert.deepEqual(store.snapshot().keys,[first.root])
 unsubscribe()
 other.toggle(second.root)
 const stop=store.subscribe(()=>{})
 assert.deepEqual(store.snapshot().keys,[second.root,first.root])
 stop()
})
