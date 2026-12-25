import test from 'node:test'
import assert from 'node:assert/strict'
import {Group} from 'three'
import {character} from '../src/model.js'
import {objectProject} from '../src/objectModel.js'
import {sceneProject,addInstance,duplicatePattern,selectSceneItems,translateSceneItems,
 libraryProjects,sceneAssetMatches} from '../src/sceneModel.js'
import {place,previewSceneMove} from '../src/scenePlacement.js'
import {activeProject,editProject,travel,timeline} from '../src/versions.js'
import {sceneAudio} from '../src/takeAudio.js'
import {translator} from '../src/locale.js'

function part(name,enabled=true){
 return {key:crypto.randomUUID()+'.obj',type:'obj',kind:'Prop',enabled,name,stage:4}
}
function row(){
 const scene=sceneProject('Furniture'),chair=objectProject('Chair')
 chair.files=[part('Chair.obj')]
 Object.assign(scene,addInstance(scene,chair,[0,0,0]))
 Object.assign(scene,duplicatePattern(scene,scene.active,{kind:'row',spacing:1,count:3}))
 scene.active=scene.instances[0].id
 return scene
}
const xPositions=scene=>scene.instances.map(i=>i.position[0])

test('Shift toggles visible members, keeps the handle stable and plain selection clears the group',()=>{
 const scene=row(),[a,b,c,d]=scene.instances.map(i=>i.id)
 scene.instances[3].enabled=false
 let ids=selectSceneItems(scene,[],a,false)
 ids=selectSceneItems(scene,ids,b,true)
 ids=selectSceneItems(scene,ids,c,true)
 assert.deepEqual(ids,[a,b,c])
 assert.deepEqual(selectSceneItems(scene,ids,d,true),ids)
 assert.deepEqual(selectSceneItems(scene,ids,null,true),ids)
 assert.deepEqual(selectSceneItems(scene,ids,b,true),[a,c])
 assert.deepEqual(selectSceneItems(scene,ids,a,true),[b,c])
 assert.deepEqual(selectSceneItems(scene,ids,c,false),[c])
 assert.deepEqual(selectSceneItems(scene,ids,null,false),[])
})

test('one movement translates four members and one undo restores every placement',()=>{
 const scene=row()
 const ids=scene.instances.reduce((selected,item)=>selectSceneItems(scene,selected,item.id,true),[])
 const patch=translateSceneItems(scene,ids,[3,0,0])
 assert.deepEqual(xPositions(patch),[3,4,5,6])
 const db=editProject({current:scene.id,projects:[scene]},scene.id,patch,100)
 assert.equal(timeline(db).past.length,1)
 assert.deepEqual(xPositions(activeProject(travel(db))),[0,1,2,3])
 assert.deepEqual(xPositions(activeProject(travel(travel(db),true))),[3,4,5,6])
})

test('drag previews snap the handle once, preserve off-grid spacing and restore the whole group on limits or cancel',()=>{
 const scene=row(),ids=scene.instances.map(i=>i.id)
 scene.instances[1].position=[1.13,.08,.07]
 const entries=new Map(scene.instances.map(item=>{
  const root=new Group()
  place(root,item)
  return [item.id,{root}]
 }))
 const positions=()=>ids.map(id=>entries.get(id).root.position.toArray())
 const before=positions()
 const patch=previewSceneMove(scene,ids,entries,[3.13,0,0],.25)
 assert.deepEqual(xPositions(patch),[3.25,4.38,5.25,6.25])
 assert.deepEqual(positions()[1],[4.38,.08,.07])
 assert.deepEqual(positions(),patch.instances.map(i=>i.position))
 assert.equal(previewSceneMove(scene,ids,entries,null),null)
 assert.deepEqual(positions(),before)
 previewSceneMove(scene,ids,entries,[2,0,0])
 assert.equal(previewSceneMove(scene,ids,entries,[9998,0,0]),null)
 assert.deepEqual(positions(),before)
 assert.deepEqual(scene.instances.map(i=>i.position),before)
 assert.equal(translateSceneItems(scene,ids,[10001,0,0]),null)
 assert.equal(translateSceneItems(scene,ids,[NaN,0,0]),null)
 const two=translateSceneItems(scene,[ids[2],ids[3]],[4,0,0])
 assert.deepEqual(xPositions(two),[0,1.13,4,5])
 assert.equal(two.instances[0],scene.instances[0])
})

test('library search expands only visible matching object parts, respects filters, and places the chosen file alone',()=>{
 const object=objectProject('Workshop'),single=objectProject('Desk'),actor=character('Lamplighter')
 const lamp=part('Lamp.obj'),chair=part('Chair.obj'),hidden=part('Hidden lamp.obj',false)
 object.files=[lamp,chair,hidden]
 single.files=[part('Shade.obj')]
 actor.files=[{...part('Body.obj'),kind:'Body'}]
 const library=libraryProjects([object,single,actor,sceneProject('Lamp scene')])
 const results=sceneAssetMatches(library,' LAMP ','object')
 assert.deepEqual(results,[{source:object,parts:[lamp],matched:true}])
 const placed=addInstance(sceneProject('Room'),object,[0,0,0],results[0].parts[0].key).instances[0]
 assert.deepEqual(placed.project.files,[lamp])
 assert.equal(placed.name,'Lamp.obj')
 assert.deepEqual(sceneAssetMatches(library,'hidden'),[])
 assert.equal(sceneAssetMatches(library,'shade')[0].matched,true)
 assert.equal(sceneAssetMatches(library,'LAMP','environment').length,0)
 assert.deepEqual(sceneAssetMatches(library,'LAMP','character').map(row=>row.source),[actor])
 const cleared=sceneAssetMatches(library,'','all')
 assert.deepEqual(cleared.map(row=>row.source),[object,single,actor])
 assert.deepEqual(cleared[0].parts,[lamp,chair])
 assert.ok(cleared.every(row=>!row.matched))
})

test('solo and restore mix keep overlapping cues on the same clock, including a seek and hidden speaker',async t=>{
 const players=[],previous=globalThis.Audio
 globalThis.Audio=class{
  constructor(){this.readyState=4;this.paused=true;players.push(this)}
  play(){this.paused=false;return Promise.resolve()}
  pause(){this.paused=true}
  removeAttribute(){}
  load(){}
 }
 const bank=sceneAudio()
 t.after(()=>{bank.dispose();if(previous)globalThis.Audio=previous;else delete globalThis.Audio})
 const actors=['lead','reply'].map((id,i)=>({id,enabled:true,project:{files:[{key:id}]},
  motion:{sync:{audio:true},startSeconds:i*.5}}))
 for(const {id} of actors)bank.connect(id,new Blob(),{start:0,end:2},assert.fail)
 bank.update(actors,true)
 bank.sync(.75,true)
 await new Promise(resolve=>setImmediate(resolve))
 assert.deepEqual(players.map(p=>p.currentTime),[.75,.25])
 bank.update(actors,true,'reply')
 assert.deepEqual(players.map(p=>p.paused),[true,false])
 bank.sync(1,false)
 bank.sync(1,true)
 assert.deepEqual(players.map(p=>p.paused),[true,false])
 assert.equal(players[1].currentTime,.5)
 assert.equal(bank.sync(1,true),1)
 bank.update(actors,true)
 assert.equal(bank.sync(1,true),1)
 assert.deepEqual(players.map(p=>p.currentTime),[1,.5])
 assert.deepEqual(players.map(p=>p.paused),[false,false])
 assert.equal(players.length,2)
 actors[1].enabled=false
 bank.update(actors,true,'reply')
 assert.deepEqual(players.map(p=>p.paused),[false,true])
})

test('the new selection, audio and search controls have Spanish labels',()=>{
 for(const key of ['Solo','Restore mix','Project or filename','Matching parts · {count}','Move together','{count} selected']){
  assert.equal(translator('en')(key),key)
  assert.notEqual(translator('es')(key),key)
 }
})
