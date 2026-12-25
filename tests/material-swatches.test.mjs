import test from 'node:test'
import assert from 'node:assert/strict'
import {materialSwatches} from '../src/materialSwatches.js'
import {litSample,swatchSampler} from '../src/materialPreview.js'

const original={kind:'wood',name:'Oak',scale:.25,size:1,color:Uint8Array.of(164,128,76)}
const proposed={...original,name:'Cherry',color:Uint8Array.of(186,100,77)}
const options={original,proposed,metres:1,reverse:false}
const expected=request=>[request.original,request.proposed].map(tile=>litSample(tile,288,216,request.metres,request.reverse))

test('material worker queues only the newest change, sends maps once and preserves the source',t=>{
 const messages=[],presented=[],render=swatchSampler()
 const fake={postMessage:data=>messages.push(structuredClone(data)),terminate(){this.stopped=true}}
 const controller=materialSwatches((key,pair)=>presented.push({key,pair}),assert.fail,()=>fake)
 t.after(()=>controller.dispose())
 const show=i=>fake.onmessage({data:render(messages[i])})
 controller.update(options)
 controller.update({...options,metres:2})
 const final={...options,metres:3,reverse:true}
 controller.update(final)
 assert.equal(messages.length,1)
 show(0)
 assert.equal(presented.length,0)
 assert.deepEqual(messages[1],{metres:3,reverse:true})
 show(1)
 assert.deepEqual(presented,[{key:final,pair:expected(final)}])
 const flip={...final,proposed:{...proposed,normal:Uint8Array.of(128,45,207)}}
 controller.update(flip)
 assert.equal(messages[2].original,undefined)
 assert.deepEqual(messages[2].proposed,flip.proposed)
 show(2)
 assert.deepEqual(presented[1].pair,expected(flip))
 controller.update(options)
 controller.dispose()
 assert.ok(fake.stopped)
 show(3)
 assert.equal(presented.length,2)
 assert.equal(original.color.byteLength,3)
 assert.equal(proposed.color.byteLength,3)
})

test('unavailable and interrupted material workers fall back to identical local pixels',async t=>{
 for(const start of [()=>{throw Error('unavailable')},()=>({postMessage(){this.onerror({})},terminate(){}})]){
  const result=Promise.withResolvers()
  const controller=materialSwatches((request,pixels)=>result.resolve(pixels),result.reject,start)
  t.after(()=>controller.dispose())
  controller.update(options)
  const last={...options,reverse:true}
  controller.update(last)
  assert.deepEqual(await result.promise,expected(last))
 }
})
