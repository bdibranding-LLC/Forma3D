import * as THREE from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel,bodyTriangles} from './bodyModel.js'

// Rotate the camera, keeping the exported body in the editor's +Z front view.
export function previewBody(canvas){
 const renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true})
 renderer.setPixelRatio(Math.min(devicePixelRatio,2))
 renderer.shadowMap.enabled=true
 const scene=new THREE.Scene()
 const camera=new THREE.OrthographicCamera()
 const key=new THREE.DirectionalLight(0xffeed6,2.3)
 key.position.set(2.1,4,3)
 key.castShadow=true
 key.shadow.mapSize.set(1024,1024)
 Object.assign(key.shadow.camera,{left:-1.5,right:1.5,top:2.2,bottom:-1,near:.1,far:12})
 key.shadow.normalBias=.004
 const rim=new THREE.DirectionalLight(0xd8e8ff,2.25)
 rim.position.set(-2,2,-3)
 const ground=new THREE.Mesh(new THREE.PlaneGeometry(10,10),new THREE.ShadowMaterial({opacity:.25}))
 ground.rotation.x=-Math.PI/2
 ground.receiveShadow=true
 scene.add(ground,key,rim,new THREE.HemisphereLight(0xe7eeff,0xffefe2,1.6))
 let angle=.2,drag=null,model,parameters,portrait=false,triangles=0
 function draw(){
  const w=canvas.clientWidth,h=canvas.clientHeight
  if(!w||!h||!model)return
  renderer.setSize(w,h,false)
  const scale=parameters.height/1.78
  const half=portrait?scale*Math.max(.205,.17*h/w):Math.max(1.12,1.01*scale,.75*scale*h/w)
  const target=portrait?1.65*scale:parameters.height/2-.01
  Object.assign(camera,{left:-half*w/h,right:half*w/h,top:half,bottom:-half,near:.05,far:12})
  camera.position.set(Math.sin(angle)*5,target+(portrait ? .1 : .48),Math.cos(angle)*5)
  camera.lookAt(0,target,0)
  camera.updateProjectionMatrix()
  renderer.render(scene,camera)
 }
 function discard(){
  if(!model)return
  scene.remove(model)
  model.traverse(o=>{if(o.isMesh){o.geometry.dispose();o.material.dispose()}})
 }
 function update(next,focus=portrait){
  if(parameters===next){
   if(focus!==portrait){portrait=focus;draw()}
   return triangles
  }
  const replacement=bodyModel(next)
  discard()
  parameters=next;portrait=focus
  model=replacement
  triangles=bodyTriangles(model)
  model.traverse(o=>{if(o.isMesh)o.castShadow=true})
  scene.add(model)
  draw()
  return triangles
 }
 const observer=new ResizeObserver(draw)
 observer.observe(canvas)
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag=e.clientX}
 canvas.onpointermove=e=>{
  if(drag===null)return
  angle-=(e.clientX-drag)*.014;drag=e.clientX;draw()
 }
 canvas.onlostpointercapture=()=>{drag=null}
 return {
  update,reset(){angle=.2;draw()},
  exportModel(settings){
   update(settings)
   return new GLTFExporter().parseAsync(model,{binary:true})
  },
  dispose(){
   observer.disconnect()
   canvas.onpointerdown=canvas.onpointermove=canvas.onlostpointercapture=null
   discard();ground.geometry.dispose();ground.material.dispose();key.shadow.dispose();renderer.dispose()
  }
 }
}
