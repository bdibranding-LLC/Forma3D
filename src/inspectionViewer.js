import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {disposeModel} from './Scene.jsx'
import {measureAsset} from './gameInspection.js'
import {activeScope} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'

async function readLevel(id,role,signal){
 const res=await fetch('/api/inspection/'+id+'/'+role,{signal,redirect:'error',mode:'same-origin',
  headers:{...editorHeaders(),'X-Forma-Scope':activeScope}})
 if(!res.ok)throw Error('Export changed or expired. Save the asset again to inspect it.')
 return res.arrayBuffer()
}

export async function inspectionViewer(host,preview,signal){
 const models={},stats={}
 const resources=[]
 function dispose(){
  for(const release of resources.reverse())release()
  for(const model of Object.values(models))disposeModel(model)
 }
 try{
  const manager=new T.LoadingManager().setURLModifier(uri=>{
   if(!/^(blob:|data:)/i.test(uri))throw Error('The GLB must contain all textures and buffers.')
   return uri
  })
  const loader=new GLTFLoader(manager)
  const {result,create}=preview
  for(const role of ['main',...(result?.companions??[]).map(f=>f.role)]){
   const bytes=result?await readLevel(result.inspection,role,signal):await create(signal)
   signal.throwIfAborted()
   const {scene,animations}=await loader.parseAsync(bytes instanceof Uint8Array?bytes.slice().buffer:bytes,'')
   models[role]=scene
   signal.throwIfAborted()
   scene.animations=animations
   stats[role]=measureAsset(scene)
  }
  const renderer=new T.WebGLRenderer({antialias:true})
  resources.push(()=>{renderer.dispose();renderer.forceContextLoss();renderer.domElement.remove()})
  host.append(renderer.domElement)
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.setClearColor(0x191c23)
  renderer.autoClear=false
  const scene=new T.Scene(),overlay=new T.Scene(),helpers=new T.Scene()
  scene.add(new T.HemisphereLight(0xffffff,0xa4acc1,1.8))
  const sun=new T.DirectionalLight(0xfff4e4,2.7)
  sun.position.set(3,6,4)
  scene.add(sun)
  const {size,center}=stats.main,radius=size.length()/2
  const camera=new T.PerspectiveCamera(38,1,radius/1000,radius*1000)
  const controls=new OrbitControls(camera,renderer.domElement)
  resources.push(()=>controls.dispose())
  controls.target.copy(center)
  const wire=new T.MeshBasicMaterial({wireframe:true,color:0xa9ebfc})
  const normal=new T.MeshNormalMaterial({side:T.DoubleSide})
  const outline=new T.MeshBasicMaterial({wireframe:true,color:0x61f2a9,transparent:true,opacity:.9,depthTest:false})
  resources.push(()=>{wire.dispose();normal.dispose();outline.dispose()})
  if(models.collision){overlay.add(models.collision);overlay.overrideMaterial=outline}
  const grid=new T.GridHelper(radius*4,20,0x787d89,0x393f49)
  grid.position.set(center.x,0,center.z)
  scene.add(grid)
  const axes=new T.AxesHelper(radius*.48)
  helpers.add(axes)
  resources.push(()=>{grid.dispose();axes.dispose()})
  let level,showBox=false,showOrigin=true
  function draw(){
   renderer.clear()
   renderer.render(scene,camera)
   if(showBox&&models.collision)renderer.render(overlay,camera)
   if(showOrigin){renderer.clearDepth();renderer.render(helpers,camera)}
  }
  function resize(){
   const w=host.clientWidth||1,h=host.clientHeight||1
   renderer.setSize(w,h,false)
   camera.aspect=w/h
   camera.updateProjectionMatrix()
   draw()
  }
  function update({role,style,collision,origin}){
   if(level!==models[role]){
    if(level)scene.remove(level)
    level=models[role];scene.add(level)
   }
   scene.overrideMaterial=style==='wire'?wire:style==='normal'?normal:null
   showBox=collision
   showOrigin=origin
   draw()
  }
  resize()
  camera.position.set(1,.62,1.7).normalize().multiplyScalar(radius*3.45/Math.min(1,camera.aspect)).add(center)
  controls.update();controls.saveState()
  controls.addEventListener('change',draw)
  const observer=new ResizeObserver(resize)
  observer.observe(host)
  resources.push(()=>observer.disconnect())
  return {stats,update,dispose,reset:()=>controls.reset()}
 }catch(error){dispose();throw error}
}
