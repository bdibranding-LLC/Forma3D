import {WebGLRenderer} from 'three'

// WebGPU is the newer way for a browser to talk to the graphics card. It is
// used only when the setting is on and the card answers. Otherwise, and on
// any failure, the viewer gets the WebGL renderer it has always had.
export async function gpuAvailable(gpu=globalThis.navigator?.gpu){
 try{return !!(gpu&&await gpu.requestAdapter())}catch{return false}
}

export async function createRenderer({webgpu=false,...options}={},load=()=>import('three/webgpu')){
 if(webgpu&&await gpuAvailable()){
  let renderer
  try{
   const {WebGPURenderer}=await load()
   renderer=new WebGPURenderer(options)
   await renderer.init()
   if(renderer.backend?.isWebGPUBackend)return {renderer,kind:'webgpu'}
  }catch{}
  try{renderer?.dispose()}catch{}
 }
 return {renderer:new WebGLRenderer(options),kind:'webgl'}
}

export function releaseRenderer(renderer){
 renderer.dispose()
 renderer.forceContextLoss?.()
 renderer.domElement.remove()
}

