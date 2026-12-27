import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {disposeModel} from './Scene.jsx'
import {measureAsset} from './gameInspection.js'
import {inspectionClips} from './inspectionClips.js'
import {activeScope} from './workspaceSession.js'
import {editorHeaders} from './editorSession.js'
import {createRenderer,releaseRenderer} from './gpuRenderer.js'

async function readLevel(id,role,signal,scope){
 if(scope!==activeScope)throw Error('Workspace changed. Reopen the inspector.')
 const res=await fetch('/api/inspection/'+id+'/'+role,{signal,redirect:'error',mode:'same-origin',
  headers:{...editorHeaders(),'X-Forma-Scope':scope}})
 if(!res.ok)throw Error('Export changed or expired. Save the asset again to inspect it.')
 return res.arrayBuffer()
}

export async function inspectionViewer(host,preview,signal,{webgpu=false}={}){
 const models={},stats={},players={},scope=activeScope
 const resources=[]
 let disposed=false
 function dispose(){
  if(disposed)return
  disposed=true
  for(const release of resources.reverse())release()
  for(const model of Object.values(models))disposeModel(model)
 }
 try{
  const manager=new T.LoadingManager().setURLModifier(uri=>{
   if(!/^(blob:|data:)/i.test(uri))throw Error('The GLB must contain all textures and buffers.')
   return uri
  })
  const loader=new GLTFLoader(manager)
  const {result,create,levels}=preview
  const roles=['lod1','lod2','collision'].filter(role=>result?.companions?.some(f=>f.role===role))
  async function read(role){
   signal.throwIfAborted()
   const bytes=levels?await levels[role](signal):result?await readLevel(result.inspection,role,signal,scope):await create(signal)
   signal.throwIfAborted()
   const {scene,animations,parser}=await loader.parseAsync(bytes instanceof Uint8Array?bytes.slice().buffer:bytes,'')
   // Parsing may complete after Back was pressed. Never attach that scene
   // to a disposed viewer, or leave its textures outside the cleanup list.
   try{
    signal.throwIfAborted()
    if(disposed||scope!==activeScope)throw Error('Workspace changed. Reopen the inspector.')
    scene.animations=animations
    stats[role]=measureAsset(scene,parser.json)
    models[role]=scene
   }catch(error){disposeModel(scene);throw error}
  }
  await read('main')
  // Before/after cleanup comparisons deliberately share a fit to both files.
  if(levels)await read('clean')
  signal.throwIfAborted()
  const {renderer,kind}=await createRenderer({webgpu,antialias:true})
  resources.push(()=>releaseRenderer(renderer))
  signal.throwIfAborted()
  if(disposed)throw Error('Workspace changed. Reopen the inspector.')
  host.append(renderer.domElement)
  renderer.setPixelRatio(Math.min(devicePixelRatio,2))
  renderer.setClearColor(0x191c23)
  renderer.autoClear=false
  const scene=new T.Scene(),overlay=new T.Scene(),helpers=new T.Scene(),floor=new T.Scene()
  scene.add(new T.HemisphereLight(0xffffff,0xa4acc1,1.8))
  const sun=new T.DirectionalLight(0xfff4e4,2.7)
  sun.position.set(3,6,4)
  scene.add(sun)
  const bounds=stats.main.bounds.clone()
  if(stats.clean)bounds.union(stats.clean.bounds)
  const center=bounds.getCenter(new T.Vector3()),radius=bounds.getSize(new T.Vector3()).length()/2
  const camera=new T.PerspectiveCamera(38,1,radius/1000,radius*1000)
  const controls=new OrbitControls(camera,renderer.domElement)
  resources.push(()=>controls.dispose())
  controls.target.copy(center)
  const wire=new T.MeshBasicMaterial({wireframe:true,color:0xa9ebfc})
  const normal=new T.MeshNormalMaterial({side:T.DoubleSide})
  const outline=new T.MeshBasicMaterial({wireframe:true,color:0x61f2a9,transparent:true,opacity:.9,depthTest:false})
  resources.push(()=>{wire.dispose();normal.dispose();outline.dispose()})
  overlay.overrideMaterial=outline
  const grid=new T.GridHelper(radius*4,20,0x787d89,0x393f49)
  grid.position.set(center.x,0,center.z)
  // The grid has its own pass so the wireframe and normals views leave it
  // alone, and it looks the same under WebGL and WebGPU.
  if(!stats.clean)floor.add(grid)
  const axes=new T.AxesHelper(radius*.48)
  helpers.add(axes)
  resources.push(()=>{grid.dispose();axes.dispose()})
  let level,showBox=false,showOrigin=true
  function draw(){
   if(disposed)return
   renderer.clear()
   renderer.render(scene,camera)
   renderer.render(floor,camera)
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
   if(disposed||!models[role])return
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
  function bindPlayer(role){
   const player=inspectionClips(models[role],draw)
   if(player){players[role]=player;resources.push(player.dispose)}
  }
  if(!levels)bindPlayer('main')
  update({role:'main',style:'lit',collision:true,origin:!levels})
  async function load(role){
   if(!roles.includes(role)||disposed||models[role])return
   await read(role)
   if(disposed||signal.aborted)return
   if(role==='collision'){
    overlay.add(models[role])
    if(showBox)draw()
   }else bindPlayer(role)
  }
  return {stats,players,roles,load,update,dispose,kind,reset:()=>controls.reset()}
 }catch(error){dispose();throw error}
}
