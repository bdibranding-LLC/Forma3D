import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {character,exportBeard,exportParts,initialView} from '../src/model.js'
import {getHairline} from '../src/hairline.js'
import {beardStyles} from '../src/beardStyles.js'
import {checkBeard,checkHair,createApp} from '../server/app.mjs'

const brandon=character('Brandon','brandon',true)

test('the beard survives template exports and opens the live view even with a bald scalp',()=>{
 for(const id of ['full','short','goatee','mustache','stubble','shaved']){
  assert.ok(beardStyles.some(style=>style.id===id))
  const project={...brandon,hair:0,beard:id}
  assert.equal(initialView(project),id==='full'?'Portrait':'3D model')
  assert.equal(initialView({...project,stage:5}),'Motion')
  assert.equal(initialView({...project,stage:0}),'Portrait')
  const input={source:project.source,hair:0,beard:exportBeard(project),parts:[]}
  assert.equal(checkBeard(input),id)
  assert.deepEqual(checkHair(input),{hair:0,hairColor:null})
 }
})

test('a clean shave survives reloading and switching back to a moustache leaves scalp settings intact',()=>{
 const hairline={height:4,left:1,right:1,peak:0}
 const saved=JSON.stringify({...brandon,beard:'shaved',hair:2,hairColor:'#39251f',hairlines:{2:hairline}})
 const project=JSON.parse(saved)
 assert.equal(exportBeard(project),'shaved')
 for(const beard of ['shaved','mustache','full','shaved']){
  project.beard=beard
  const payload={source:project.source,beard:exportBeard(project),parts:exportParts(project),
   hair:project.hair,hairColor:project.hairColor,hairline:getHairline(project)}
  assert.equal(checkBeard(payload),beard)
  assert.deepEqual(checkHair(payload),{hair:2,hairColor:'#39251f',hairline})
 }
 assert.equal(JSON.stringify(project),saved)
 assert.equal(exportBeard({...project,source:'import'}),undefined)
})

test('legacy projects default to full and custom assemblies omit Brandon facial hair',()=>{
 const legacy={...brandon}
 delete legacy.beard
 assert.equal(initialView(legacy),'Portrait')
 assert.equal(exportBeard(legacy),'full')
 assert.equal(checkBeard({source:'brandon'}),'full')
 assert.equal(exportBeard({...legacy,beard:'unknown'}),'full')
 const imported={...legacy,source:'import',hair:0,beard:'short'}
 assert.equal(initialView(imported),'Portrait')
 assert.equal(exportBeard(imported),undefined)
 assert.equal(checkBeard(imported),undefined)
 assert.equal(checkBeard({source:'import'}),undefined)
})

test('the build endpoint rejects malformed beard values before scheduling a Blender job',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'forma-beard-test-'))
 const app=createApp(dir)
 await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve))
 t.after(async()=>{app.close();await rm(dir,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+app.address().port
 for(const beard of [null,'','Full','goatee ','invalid',false,0,['short'],{id:'short'}]){
  assert.throws(()=>checkBeard({source:'brandon',beard}),/beard/)
  // An invalid move prevents a real Blender job if the beard check regresses.
  const result=await fetch(origin+'/api/build',{method:'POST',headers:{origin,'Content-Type':'application/json',...app.access.editorHeaders()},
   body:JSON.stringify({source:'brandon',move:0,hair:0,parts:[],shirt:null,beard})})
  assert.equal(result.status,400)
  assert.match((await result.json()).error,/beard/)
 }
})
