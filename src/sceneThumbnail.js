import {Box3,DirectionalLight,HemisphereLight,PerspectiveCamera,Scene,Vector3} from 'three'
import {createRenderer} from './gpuRenderer.js'
import {loadModel,disposeModel} from './Scene.jsx'
import {createObjectPreview} from './objectPreview.js'
import {included} from './model.js'
import {createEnvironment} from './environmentGeometry.js'

// Keep the cost of scrolling the library bounded to a single extra renderer
// (WebGPU when the setting is on) and one small assembly. Large projects retain their type icon.
let queue=Promise.resolve(), renderer, idle, wanted
export function thumbnail(project,signal,large=false,webgpu=false){
 const parts=included(project)
 const env=project.mode==='environment'?project.environment:null
 if((!parts.length&&!env)||parts.length>10||parts.reduce((n,f)=>n+(f.size||0),0)>20*1024**2)return null
 const job=queue.then(()=>draw(parts,project.mode,signal,env,large,webgpu))
 queue=job.catch(()=>{})
 return job
}

async function draw(parts,mode,signal,env,large,webgpu){
 const scene=new Scene(),previews=[]
 try{
  if(signal.aborted)return
  if(env)scene.add(createEnvironment(env))
  for(const f of parts){
   if(signal.aborted)return
   const group=await loadModel(f.key,signal)
   scene.add(group)
   if(mode==='object'){
    const preview=createObjectPreview(group)
    previews.push(preview)
    preview.update(f)
   }else{
    group.position.fromArray(f.position??[0,0,0])
    group.rotation.set(...(f.rotation??[0,0,0]).map(a=>a*Math.PI/180))
    group.scale.setScalar(f.scale??1)
   }
  }
  if(signal.aborted)return
  const box=new Box3().setFromObject(scene)
  const d=box.getSize(new Vector3()).length()
  if(!Number.isFinite(d)||d<=0)return
  const camera=new PerspectiveCamera(36,1,d*.01,d*5)
  const center=box.getCenter(new Vector3())
  if(env)camera.position.set(.67,.88,1).normalize().multiplyScalar(d*1.43).add(center)
  else camera.position.set(.46,.35,1).normalize().multiplyScalar(d*1.54).add(center)
  camera.lookAt(center)
  const key=new DirectionalLight(0xfff6ed,2.2)
  key.position.set(2,4,3)
  scene.add(new HemisphereLight(0xffffff,0xd7dcff,1.9),key)
  clearTimeout(idle)
  // A changed setting takes effect on the next picture.
  if(renderer&&wanted!==webgpu){renderer.dispose();renderer.forceContextLoss?.();renderer=null}
  wanted=webgpu
  renderer??=(await createRenderer({webgpu,alpha:true,antialias:true})).renderer
  idle=setTimeout(()=>{renderer.dispose();renderer.forceContextLoss?.();renderer=null},5000)
  const size=large?360:144
  renderer.setSize(size,size)
  renderer.render(scene,camera)
  return renderer.domElement.toDataURL()
 }finally{
  for(const preview of previews)preview.dispose()
  disposeModel(scene)
 }
}
