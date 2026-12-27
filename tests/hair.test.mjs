import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,statSync} from 'node:fs'
import {makeLibrary,matchStyle,selectedHair,hairValue,browseLibrary,buildTags} from '../src/hair.js'
import {initialView} from '../src/model.js'
import {checkHair} from '../server/app.mjs'

const source=JSON.parse(readFileSync(new URL('../public/hair/catalog.json',import.meta.url)))
const data=name=>JSON.parse(readFileSync(new URL('../public/hair/'+name+'.json',import.meta.url)))
const defaults=data('forma-tags').styles,metrics=data('measurements')
const library=browseLibrary(defaults)
test('generated Forma filters use measurements and never require model or character tags',()=>{
 assert.deepEqual(buildTags(source.styles.map(s=>({...s,name:null,owner:null,frame:null})),metrics),defaults)
 assert.ok(defaults.every(d=>d.base.tags.length>0&&!('name' in d)&&!('frame' in d)&&!('owner' in d)))
 for(const presentation of ['Male','Female','Neutral']){
  for(const type of ['Braided','Curly','Straight','Dreadlocks'])assert.ok(library.some(s=>matchStyle(s,{type,presentation})))
  for(const length of ['Short','Medium','Long'])assert.ok(library.some(s=>matchStyle(s,{length,presentation})))
 }
 assert.equal(library.filter(s=>s.approx).length,540)
 assert.equal(library.filter(s=>s.unverified).length,8)
 assert.equal(library.filter(s=>s.incomplete).length,8)
})
test('one searchable Forma entry per actual groom, with a model and portrait',()=>{
 assert.equal(library.length,632)
 assert.equal(new Set(library.map(x=>x.label)).size,632)
 assert.equal(new Set(library.map(x=>x.family)).size,38)
 assert.equal(source.unavailable.length,2)
 for(const row of library){
  assert.ok(row.presentation&&row.length&&row.types.length&&row.family)
  for(const file of ['models/'+row.root+'.hair','views/'+row.root+'.jpg'])assert.ok(statSync(new URL('../public/hair/'+file,import.meta.url)).size>100)
  assert.ok(matchStyle(row,{q:row.label}))
 }
})
test('presentation is independent of source frame and name, and can be retagged',()=>{
 const row=source.styles[0]
 const [a]=makeLibrary([row]),[b]=makeLibrary([{...row,frame:'fr1',name:'other',owner:'other'}])
 assert.deepEqual(a,b)
 const [edited]=makeLibrary([row],{[row.root]:{presentation:'Female',length:'Long',types:['Braided','Curly'],tags:['Weekend']}})
 assert.ok(matchStyle(edited,{q:'weekend curly',presentation:'Female',length:'Long',type:'Braided'}))
 assert.equal(matchStyle(edited,{q:'male'}),false)
 assert.equal(matchStyle(edited,{presentation:'Neutral'}),false)
 assert.ok(!matchStyle(a,{q:'weekend'}))
})
test('browse cuts by shape and technique, including braids on curly hair',()=>{
 for(const presentation of ['Male','Female','Neutral']) assert.ok(library.some(x=>matchStyle(x,{presentation})))
 for(const type of ['Dreadlocks','Straight','Braided','Curly','Wavy','Twisted'])assert.ok(library.some(x=>matchStyle(x,{type})))
 assert.equal(library.filter(x=>matchStyle(x,{type:'Dreadlocks'})).length,44)
 assert.ok(library.some(x=>matchStyle(x,{q:'curly braids',type:'Braided'})))
 assert.ok(library.some(x=>matchStyle(x,{q:'locs',length:'Long'})))
})
test('embedded Brandon slots and standalone imports round-trip',()=>{
 const row=library.find(x=>x.id===2)
 assert.equal(hairValue(row,'brandon'),2)
 assert.equal(hairValue(row,'import'),row.root)
 assert.equal(selectedHair(library,{source:'import',hair:2}),undefined)
 assert.equal(selectedHair(library,{source:'brandon',hair:2}),row)
 for (const source of ['brandon','import'])assert.equal(initialView({source,stage:2,hair:row.root,files:[]}),'3D model')
})
test('accept only local known hairstyles, with finite bounded transforms',()=>{
 const hair=library[0].root,fit={position:[0,.1,0],rotation:[1,2,3],scale:2}
 assert.equal(checkHair({source:'import',hair,hairFit:fit,parts:[]}).hairFit,fit)
 assert.equal(checkHair({source:'brandon',hair:2,parts:[]}).hair,2)
 for(const invalid of ['../catalog.json','aaaaaaaaaaaaaaaa',55,null,{},'2'])assert.throws(()=>checkHair({source:'brandon',hair:invalid,parts:[]}))
 assert.throws(()=>checkHair({source:'import',hair:2,parts:[]}))
 for(const bad of [{...fit,position:[0,0]},{...fit,scale:0},{...fit,scale:'1'},{}])assert.throws(()=>checkHair({source:'import',hair,hairFit:bad,parts:[]}))
})

test('search matches the words shown in the chosen language, with or without accents',async()=>{
 const {translator}=await import('../src/languages.js')
 const es=translator('es'),en=translator('en')
 const count=(q,t)=>library.filter(s=>matchStyle(s,{q},t)).length
 for(const [english,spanish] of [['curly',es('Curly')],['braided',es('Braided')],['long',es('Long')],['female',es('Female')]]){
  assert.notEqual(spanish.toLowerCase(),english,english+' has a Spanish word')
  assert.ok(count(english)>0)
  // Two English terms can share one Spanish word, so Spanish may find more.
  assert.ok(count(spanish,es)>=count(english),spanish)
  assert.equal(count(spanish.normalize('NFD').replace(/\p{M}+/gu,'').toUpperCase(),es),count(spanish,es),'no accents: '+spanish)
  assert.equal(count(english,es),count(english),'English words still work in Spanish')
 }
 assert.ok(count(es('Curly')+' '+es('Long'),es)>=count('curly long')&&count('curly long')>0)
 assert.equal(count(es('Braided'),es),count('braided'))
 assert.equal(count('curly',en),count('curly'))
 assert.equal(count(es('Braided')),0,'without a language only English words match')
})
