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

// Not a setting yet: characters, scenes and the Motion view under WebGPU are
// still being checked. Set forma3d-gpu-characters to 1 in the page's local
// storage, with the WebGPU setting on, to try them.
export function gpuCharacters(){
 try{return globalThis.localStorage?.getItem('forma3d-gpu-characters')==='1'}catch{return false}
}
