import {frameStats} from './frameStats.js'
import * as THREE from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel,bodyTriangles,checkBodyMeasurements,checkColor,updateBodyTones,updateOutfitColors} from './bodyModel.js'
import {createStudioLighting} from './studioLighting.js'
import {inspectionPreview,faceViews} from './portraitInspect.js'
import {nodeSwap} from './nodeSwap.js'
import {previewSkin,retintPreviewSkin,refreshComplexion,unwrapHead} from './portraitAtlas.js'
import {retintLipRim} from './mouthInterior.js'
import {previewDiffusion} from './portraitDiffusion.js'
import {previewOptics,setEyeColor} from './portraitOptics.js'
import {addSkinMaps} from './portraitGLB.js'
import {rigBody} from './bodyRig.js'
import {preparePreviewFace} from './faceMotion.js'
import {applyExpressionWeights,portraitWeights} from './portraitExpressions.js'
import {capturePoses,captureTiles,tileSize} from './expressionSheet.js'
import {viewportResolution} from './graphicsSettings.js'

export async function exportPortrait(model,samples){
 const worker=new Worker(new URL('./portraitTextureWorker.js',import.meta.url),{type:'module'})
 try{
  const textures=new Promise((resolve,reject)=>{
   worker.onmessage=event=>resolve(event.data)
   worker.onerror=()=>reject(Error('Could not create Portrait skin maps.'))
   worker.postMessage(samples)
  })
  // Export the UVs without the low-resolution preview textures. The
  // worker produces the final map set while Three writes the geometry.
  const copy=model.clone()
  const clean=new Map()
  copy.traverse(obj=>{
   const source=obj.material,tag=source?.userData
   if(!tag?.formaAtlas&&!tag?.formaLipSurface)return
   if(!clean.has(source)){
    const mat=source.clone()
    mat.map=mat.normalMap=mat.roughnessMap=null
    clean.set(source,mat)
   }
   obj.material=clean.get(source)
  })
  const [bytes,maps]=await Promise.all([new GLTFExporter().parseAsync(copy,{binary:true}),textures])
  return addSkinMaps(bytes,maps)
 }finally{worker.terminate()}
}

// Keep the neutral body, its optional posed copy and one set of face maps
// together. Changing the camera never needs to rebuild any of them.
export function createBodyPreviewModel(){
 let model,rig,controls,parameters,bakedHeight,samples,triangles=0
 function discard(keepSamples,retained){
  const keep=new Set(),release=new Set()
  retained?.traverse(o=>{if(o.isMesh){keep.add(o.geometry);keep.add(o.material)}})
  function collect(o){
   if(o.isMesh){release.add(o.geometry);release.add(o.material)}
  }
  if(rig){
   rig.children.find(child=>child.isSkinnedMesh)?.skeleton.dispose()
   rig.traverse(collect)
   rig=controls=null
  }
  // The replacement owns these same three textures on a sample match.
  if(samples&&samples!==keepSamples){
   const mat=model.getObjectByName('Head sculpt').material
   for(const map of [mat.map,mat.normalMap,mat.roughnessMap])map.dispose()
  }
  model?.traverse(collect)
  for(const item of release)if(!keep.has(item))item.dispose()
  model=parameters=samples=null
 }
 function replace(next,resize=false){
  const height=parameters&&parameters.detail===next.detail?bakedHeight:next.height
  const replacement=bodyModel({...next,height},resize?model:null)
  // A resized body already holds the UV-mapped head, including the lids.
  const skin=resize?samples:next.detail==='portrait'?previewSkin(replacement,height,{model,samples}):null
  if(skin){previewDiffusion(replacement);previewOptics(replacement)}
  // The posed rig has its own bind weights and must follow the new joints.
  discard(skin,resize?replacement:null)
  model=replacement
  bakedHeight=height
  samples=skin
  triangles=bodyTriangles(model)
 }
 function update(next,expression='neutral',amount=1){
  if(next!==parameters){
   checkBodyMeasurements(next)
   const {height,build,shoulders,skin,hairColor,eyes}=next
   for(const color of [skin,hairColor,eyes])checkColor(color)
   // Only reuse regions when the shape, hairstyle, outfit and detail match.
   // All other settings must also be identical unless explicitly handled here.
   const previous=parameters&&{...parameters,height,build,shoulders,skin,hairColor,eyes}
   const complexion=samples?.complexion&&next.complexion&&parameters.complexion!==next.complexion
   if(complexion)previous.complexion=next.complexion
   if(!updateOutfitColors(model,rig,previous,next))replace(next)
   else{
    if(parameters.eyes!==eyes){
     setEyeColor(model,eyes)
     setEyeColor(rig,eyes)
    }
    if(complexion||parameters.skin!==skin||parameters.hairColor!==hairColor){
     const base=updateBodyTones(model,rig,parameters,next)
     if(complexion)samples=refreshComplexion(model,samples,next.complexion,base)
     else if(base&&samples)retintPreviewSkin(model,samples,base)
     if(rig&&base&&samples)retintLipRim(rig,base)
    }
    if(parameters.build!==build||parameters.shoulders!==shoulders)replace(next,true)
   }
   parameters=next
  }
  const posing=next.detail==='portrait'&&expression!=='neutral'&&amount>0
  if(posing){
   if(!rig){
    const local={...next,height:bakedHeight}
    rig=rigBody(model,local).root
    controls=preparePreviewFace(rig)
    previewDiffusion(rig)
    previewOptics(rig)
   }
   const weights=portraitWeights(expression,amount)
   applyExpressionWeights(controls(weights),weights)
  }
  const scale=next.height/bakedHeight
  model.scale.setScalar(scale)
  rig?.scale.setScalar(scale)
  return posing?rig:model
 }
 function exportModel(settings){
  // The walk and rig pipelines read raw positions. Bake at the requested
  // height once, also covering a click before the last preview frame.
  let neutral=model,atlas=samples
  if(settings!==parameters||settings.height!==bakedHeight){
   neutral=bodyModel(settings)
   atlas=settings.detail==='portrait'?unwrapHead(neutral.getObjectByName('Head sculpt'),settings.height):null
  }
  if(atlas)return exportPortrait(neutral,atlas)
  return new GLTFExporter().parseAsync(neutral,{binary:true})
 }
 return {update,exportModel,dispose:()=>discard(),get samples(){return samples},get parameters(){return parameters},get triangles(){return triangles}}
}

// Rotate the camera, keeping the exported body in the editor's +Z front view.
// `gpu` is {renderer, nodeMaterial} when the preview is drawn with WebGPU.
export function previewBody(canvas,quality='auto',status=()=>{},gpu){
 const renderer=gpu?.renderer??new THREE.WebGLRenderer({canvas,alpha:true,antialias:true})
 const swap=gpu?nodeSwap(gpu.nodeMaterial):null
 const pixelRatio=Math.min(devicePixelRatio,2)
 const resolution=viewportResolution(renderer,quality,draw)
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
 const standard=[key,rim,new THREE.HemisphereLight(0xe7eeff,0xffefe2,1.6)]
 scene.add(ground,...standard)
 const shadowType=renderer.shadowMap.type,toneMapping=renderer.toneMapping
 const focusPoint=new THREE.Vector3()
 const viewport=new THREE.Vector2()
 let photo
 // Only the Portrait generator opts into Photo automatically. The project
 // keeps its current lighting, and the exported GLB contains the body alone.
 function setPortraitLight(enabled){
  if(enabled===!!photo)return
  canvas.classList.toggle('lit-photo',enabled)
  if(enabled){
   scene.remove(...standard)
   photo=createStudioLighting(scene,renderer)
   photo.configure({preset:'photo',exposure:0})
  }else{
   photo.dispose()
   photo=null
   renderer.shadowMap.type=shadowType
   renderer.shadowMap.autoUpdate=true
   renderer.toneMapping=toneMapping
   scene.add(...standard)
  }
 }
 const preview=createBodyPreviewModel()
 const closeup=inspectionPreview(draw,status)
 let angle=.2,pitch=0,view,drag=null,portrait=false,active,pose='neutral',strength=1,rotationFrame
 function draw(side){
  const w=side||canvas.clientWidth,h=side||canvas.clientHeight
  if(!w||!h||!active)return
  // Fine lashes need the full Portrait buffer when resting or saving a sheet.
  resolution.apply(false,photo?2:pixelRatio)
  const {parameters}=preview
  // Reassigning canvas.width clears the drawing buffer even if unchanged.
  // Keep it intact while a slider or pointer updates the same viewport.
  renderer.getSize(viewport)
  if(viewport.x!==w||viewport.y!==h)renderer.setSize(w,h,false)
  const scale=parameters.height/1.78
  const face=photo?Math.max(.181,.149*h/w):Math.max(.205,.17*h/w)
  const frame=portrait&&photo&&!side?faceViews[view]:null
  const half=frame ? .001*scale*frame.half*Math.max(1,.91*h/w):
   portrait?scale*face:Math.max(1.12,1.01*scale,.75*scale*h/w)
  const target=frame ? .001*scale*frame.y:portrait?(photo?1.658:1.65)*scale:parameters.height/2-.01
  Object.assign(camera,{left:-half*w/h,right:half*w/h,top:half,bottom:-half,near:.05,far:12})
  if(frame){
   focusPoint.set((frame.x??0)*.001*scale,target,frame.z*.001*scale)
   camera.position.set(Math.sin(angle)*Math.cos(pitch),Math.sin(pitch),Math.cos(angle)*Math.cos(pitch))
   camera.position.multiplyScalar(5).add(focusPoint)
  }else{
   camera.position.set(Math.sin(angle)*5,target+(portrait ? .1 : .48),Math.cos(angle)*5)
   focusPoint.set(0,target,0)
  }
  camera.lookAt(focusPoint)
  camera.updateProjectionMatrix()
  photo?.track(camera,active,portrait?focusPoint:null)
  if(swap)swap.draw(scene,()=>renderer.render(scene,camera))
  else renderer.render(scene,camera)
 }
 function update(next,focus=portrait,expression='neutral',amount=1,redraw=true,inspection){
  if(view!==inspection){
   view=inspection
   angle=faceViews[view]?.yaw??.2
   pitch=faceViews[view]?.pitch??0
  }else if(preview.parameters===next&&expression===pose&&amount===strength&&focus===portrait)return preview.triangles
  if(next.detail!=='portrait')expression='neutral'
  if(redraw&&preview.parameters&&preview.parameters.height!==next.height)resolution.interact()
  const visible=frameStats.time('body rebuild',()=>preview.update(next,expression,amount))
  setPortraitLight(next.detail==='portrait')
  if(active!==visible){
   if(active)scene.remove(active)
   active=visible
   scene.add(active)
  }
  photo?.invalidate()
  portrait=focus;pose=expression;strength=amount
  if(redraw){
   closeup.update(active,view&&portrait?preview.samples:null)
   draw()
  }
  return preview.triangles
 }
 function compare(poses,frames,tiles=new Map()){
  if(!photo||!active||renderer.getContext().isContextLost?.())throw Error('Portrait preview unavailable.')
  resolution.settle()
  const {parameters}=preview
  const original={portrait,pose,strength}
  captureTiles(tiles,poses,frames,parameters,angle,pending=>capturePoses(pending,(key,amount)=>{
   update(parameters,true,key,amount,false,view)
   draw(tileSize/pixelRatio)
  },key=>{
   const target=frames[key]
   target.width=target.height=tileSize
   const ctx=target.getContext('2d')
   const bg=ctx.createRadialGradient(300,216,0,300,216,450)
   bg.addColorStop(0,'#566175')
   bg.addColorStop(1,'#2b3444')
   ctx.fillStyle=bg
   ctx.fillRect(0,0,tileSize,tileSize)
   ctx.drawImage(canvas,0,0,tileSize,tileSize)
  },()=>{
   update(parameters,original.portrait,original.pose,original.strength,false,view)
   draw()
  }))
 }
 const observer=new ResizeObserver(()=>draw())
 observer.observe(canvas)
 canvas.onpointerdown=e=>{canvas.setPointerCapture(e.pointerId);drag={x:e.clientX,y:e.clientY}}
 canvas.onpointermove=e=>{
  if(drag===null)return
  angle-=(e.clientX-drag.x)*(view ? .008 : .014)
  if(view)pitch=Math.min(1.25,Math.max(-1.25,pitch+(e.clientY-drag.y)*.008))
  drag={x:e.clientX,y:e.clientY}
  resolution.interact()
  rotationFrame??=requestAnimationFrame(()=>{rotationFrame=null;draw()})
 }
 canvas.onlostpointercapture=()=>{drag=null}
 return {
  get parameters(){return preview.parameters},
  update,compare,reset(){angle=.2;pitch=0;view=undefined;draw()},
  exportModel:preview.exportModel,
  dispose(){
   cancelAnimationFrame(rotationFrame)
   closeup.dispose()
   resolution.dispose()
   observer.disconnect()
   canvas.onpointerdown=canvas.onpointermove=canvas.onlostpointercapture=null
   photo?.dispose();canvas.classList.remove('lit-photo')
   if(active)scene.remove(active)
   preview.dispose();ground.geometry.dispose();ground.material.dispose();key.shadow.dispose();swap?.dispose();renderer.dispose()
  }
 }
}
