import test from 'node:test'
import assert from 'node:assert/strict'
import {createRenderer,gpuAvailable,releaseRenderer} from '../src/gpuRenderer.js'
import {preferenceDefaults} from '../src/preferenceDefaults.js'

test('WebGPU is off unless chosen, and reported only when a graphics card answers',async()=>{
 assert.equal(preferenceDefaults.webgpu,false)
 assert.equal(await gpuAvailable(undefined),false)
 assert.equal(await gpuAvailable({requestAdapter:async()=>null}),false)
 assert.equal(await gpuAvailable({requestAdapter:async()=>{throw Error('blocked')}}),false)
 assert.equal(await gpuAvailable({requestAdapter:async()=>({})}),true)
})

// The WebGL renderer needs a real canvas, so these cases stop at the point
// where it would be created and check which path was taken.
async function path(gpu,module){
 const had=Object.getOwnPropertyDescriptor(globalThis,'navigator')
 Object.defineProperty(globalThis,'navigator',{value:{gpu},configurable:true})
 let loaded=false
 try{
  const result=await createRenderer({webgpu:true},async()=>{loaded=true;return module()})
  return {kind:result.kind,loaded,renderer:result.renderer}
 }catch{return {kind:'webgl',loaded}}
 finally{if(had)Object.defineProperty(globalThis,'navigator',had);else delete globalThis.navigator}
}
const adapter={requestAdapter:async()=>({})}

test('the WebGPU renderer is used when it starts on a real WebGPU device',async()=>{
 const made=[]
 class WebGPURenderer{constructor(o){this.options=o;made.push(this);this.backend={isWebGPUBackend:true}} async init(){} dispose(){this.gone=true}}
 const result=await path(adapter,()=>({WebGPURenderer}))
 assert.equal(result.kind,'webgpu')
 assert.equal(result.renderer,made[0])
 assert.ok(!('webgpu' in made[0].options))
})

test('any WebGPU failure falls back to WebGL and releases what was started',async()=>{
 const made=[]
 class Fallback{constructor(){made.push(this);this.backend={isWebGPUBackend:false}} async init(){} dispose(){this.gone=true}}
 assert.equal((await path(adapter,()=>({WebGPURenderer:Fallback}))).kind,'webgl')
 assert.equal(made[0].gone,true)
 class Broken{constructor(){made.push(this)} async init(){throw Error('device lost')} dispose(){this.gone=true}}
 assert.equal((await path(adapter,()=>({WebGPURenderer:Broken}))).kind,'webgl')
 assert.equal(made[1].gone,true)
 assert.equal((await path(adapter,()=>{throw Error('no module')})).kind,'webgl')
 const none=await path(undefined,()=>{throw Error('unused')})
 assert.deepEqual([none.kind,none.loaded],['webgl',false])
})

test('releasing works for a renderer with or without a context to drop',()=>{
 const calls=[],element={remove:()=>calls.push('remove')}
 releaseRenderer({dispose:()=>calls.push('dispose'),domElement:element})
 releaseRenderer({dispose:()=>calls.push('dispose'),forceContextLoss:()=>calls.push('lose'),domElement:element})
 assert.deepEqual(calls,['dispose','remove','dispose','lose','remove'])
})

test('under WebGPU a shadow redraw request reaches the key light, and draws are counted',async()=>{
 const {Scene}=await import('three')
 const {createStudioLighting}=await import('../src/studioLighting.js')
 const {createFrameStats}=await import('../src/frameStats.js')
 const scene=new Scene(),renderer={isWebGPURenderer:true,shadowMap:{enabled:false}}
 const studio=createStudioLighting(scene,renderer,true)
 const key=scene.children.find(node=>node.isDirectionalLight&&node.castShadow)
 assert.equal(key.shadow.autoUpdate,false)
 key.shadow.needsUpdate=false
 renderer.shadowMap.needsUpdate=false
 assert.equal(key.shadow.needsUpdate,false)
 renderer.shadowMap.needsUpdate=true
 assert.equal(key.shadow.needsUpdate,true)
 assert.equal(renderer.shadowMap.enabled,true)
 studio.dispose()
 const stats=createFrameStats(()=>0)
 const gpu={isWebGPURenderer:true,info:{reset(){},render:{calls:38,drawCalls:9,triangles:12},memory:{geometries:1,textures:2}},getPixelRatio:()=>1,domElement:{width:4,height:3}}
 stats.begin(gpu);stats.end(gpu)
 assert.equal(stats.summary().calls,9)
 const gl={...gpu,isWebGPURenderer:false,info:{...gpu.info,render:{calls:8,triangles:12}}}
 stats.begin(gl);stats.end(gl)
 assert.equal(stats.summary().calls,8)
})
