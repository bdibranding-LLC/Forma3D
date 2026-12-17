import test from 'node:test'
import assert from 'node:assert/strict'
import {character,initialView} from '../src/model.js'
import {colorName,hairPalette,parseHairColor,hasGroom} from '../src/hairColor.js'
import {checkHair} from '../server/app.mjs'

const root='f0f1eec47fc2525f'
test('new and older projects start with original hair, a tint opens the live view',()=>{
 const p=character('A','brandon',true)
 assert.equal(p.hairColor,null)
 delete p.hairColor
 assert.equal(initialView(p),'Portrait')
 p.hairColor='#a15332'
 assert.equal(initialView(p),'3D model')
 assert.equal(initialView({...p,stage:5}),'Motion')
 assert.equal(hasGroom({...p,hair:0}),false)
 assert.equal(hasGroom({...p,source:'import'}),false)
 assert.equal(hasGroom({...p,source:'import',hair:root}),true)
 assert.equal(hasGroom({...p,hair:4}),true)
})
test('named swatches, custom input and reset',()=>{
 assert.ok(hairPalette.length>=8)
 assert.equal(hairPalette.length,new Set(hairPalette.map(x=>x[1])).size)
 for(const [name,color] of hairPalette){
  assert.equal(colorName(color.toUpperCase()),name)
  assert.equal(parseHairColor(color),color)
 }
 assert.equal(colorName(null),'Original')
 assert.equal(parseHairColor('  1De3f5 '),'#1de3f5')
 assert.equal(parseHairColor('#112'),null)
 assert.equal(parseHairColor('invalid'),null)
})
test('Blender jobs accept full hex colors only and leave bare heads alone',()=>{
 const job={source:'brandon',hair:1,parts:[]}
 assert.equal(checkHair(job).hairColor,null)
 assert.equal(checkHair({...job,hairColor:null}).hairColor,null)
 assert.equal(checkHair({...job,hairColor:'#DE01aA'}).hairColor,'#de01aa')
 assert.equal(checkHair({...job,hair:0,hairColor:'#f00bad'}).hairColor,null)
 for(const hairColor of [[],['#112233'],99,true,{},'#abcdef00','white','123456','', '#123']){
  assert.throws(()=>checkHair({...job,hairColor}))
 }
})
test('[library] imported hair keeps its selected tint',()=>{
 assert.equal(checkHair({source:'import',parts:[],hair:root,hairColor:'#102030'}).hairColor,'#102030')
})
