import {test} from 'node:test'
import assert from 'node:assert/strict'
import {checkRender,createApp} from '../server/app.mjs'
import {defaultLighting,lightingFor,renderSettings,outputSize} from '../src/renderSettings.js'

const frame={width:720,height:900,position:[0,.8,4],target:[0,.8,0],quaternion:[0,0,0,1],fov:28}
const spec=renderSettings(frame,defaultLighting,'final')
test('old projects use studio exposure, renders retain framing and camera perspective',()=>{
 assert.equal(lightingFor({}),defaultLighting)
 assert.equal(lightingFor({lighting:{preset:'other',exposure:0}}),defaultLighting)
 assert.deepEqual(outputSize(frame,'final'),{width:1920,height:2400})
 assert.deepEqual(outputSize({...frame,width:1600},'preview'),{width:960,height:540})
 assert.throws(()=>renderSettings(null,defaultLighting,'preview'))
 assert.equal(checkRender(undefined),undefined)
 for(const preset of ['studio','daylight','dramatic','photo']){
  const job={...spec,preset,exposure:-.3}
  assert.deepEqual(checkRender({...job,output:'ignored'}),job)
 }
})
test('portrait detail does not change the project lights unless Photo is chosen',()=>{
 const p={files:[{bodySettings:{detail:'portrait'}}]}
 assert.equal(lightingFor(p),defaultLighting)
 p.lighting={preset:'daylight',exposure:.2}
 assert.equal(lightingFor(p),p.lighting)
 p.lighting={preset:'photo',exposure:-.6}
 const job=checkRender(renderSettings(frame,lightingFor(p),'preview'))
 assert.equal(job.preset,'photo')
 assert.equal(job.exposure,-.6)
 assert.deepEqual(job.camera,spec.camera)
})
test('render worker accepts only fixed quality, bounded lighting and valid cameras',()=>{
 for(const bad of [null,{},[],{...spec,quality:'unbounded'},{...spec,quality:'preview'},{...spec,width:2401},
  {...spec,height:2},{...spec,exposure:3},{...spec,preset:'other'},{...spec,camera:undefined}]){
  assert.throws(()=>checkRender(bad))
 }
 for(const bad of [{position:[0,0,Infinity]},{target:[0,0]},{position:frame.target},{quaternion:[1,2,3,4]},{fov:-1},{fov:'20'}]){
  assert.throws(()=>checkRender({...spec,camera:{...spec.camera,...bad}}))
 }
})
test('only a completed registered PNG is served',async t=>{
 const server=createApp()
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok))
 t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port+'/api/render/'
 for(const path of ['not-an-output.png','00000000-0000-0000-0000-000000000000.png','other.blend']){
  assert.equal((await fetch(url+path,{headers:server.access.editorHeaders()})).status,404)
 }
})
