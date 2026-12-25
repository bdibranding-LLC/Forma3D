import {test} from 'node:test'
import assert from 'node:assert/strict'
import {portraitPerson,portraitNames} from '../src/portraitPeople.js'
import {bodyModel} from '../src/bodyModel.js'
import {character} from '../src/model.js'
import {portableContent} from '../src/portableProject.js'
import {atmosphereRecord,pointLight,outdoorDefaults} from '../src/atmosphereSettings.js'

test('portrait starting points stay independent after changing proportions and grooming',()=>{
 assert.throws(()=>portraitPerson('__proto__'))
 const custom=portraitPerson('Mira')
 custom.likeness.chin=1
 custom.film.freckles=.01
 const original=portraitPerson('Mira')
 assert.notEqual(original.likeness.chin,1)
 assert.notEqual(original.film.freckles,.01)
})
for(const name of portraitNames)test(name+' is editable and keeps face and hair detail in a portable character',()=>{
 const settings=portraitPerson(name),model=bodyModel(settings),actor=character(name)
 const key=crypto.randomUUID()+'.glb'
 actor.files=[{key,name:name+'.glb',kind:'Body',type:'glb',scale:1,stage:3,enabled:true,
  generatedBy:'local',bodySettings:settings,position:[0,0,0],rotation:[0,0,0]}]
 assert.deepEqual(portableContent(actor).project.files[0].bodySettings,settings)
 assert.equal(model.getObjectByName('Left iris').material.userData.formaOptics,'eye-v1')
 assert.equal(model.getObjectByName('Hair').material.userData.formaFilmFiber,1)
 for(const obj of model.children){
  assert(obj.geometry.attributes.position.array.every(Number.isFinite),obj.name)
  obj.geometry.dispose()
  obj.material.dispose()
 }
})
test('lamp softness round trips in metres, with no changes to older presets',()=>{
 const light=pointLight(),read=l=>atmosphereRecord({...outdoorDefaults,lights:[l]}).lights[0]
 assert.deepEqual(read(light),light)
 assert.equal(read({...light,radius:.32}).radius,.32)
 for(const radius of [-.1,3,NaN,'1',null])assert.throws(()=>read({...light,radius}))
})
