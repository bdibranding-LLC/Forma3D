import {LoadingManager} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {measureGait} from './armGait.js'
import {animateArms} from './armClip.js'
import {localWalker} from './armProjects.js'
import {rigBody} from './bodyRig.js'
import {readHumanoid,rigGLB} from './humanoidRig.js'
import {fitImportedHands} from './importHands.js'
import {handRig,prepareFingers} from './fingerMotion.js'
import {addSkinMaps,separateSkinMaps} from './portraitGLB.js'
import {compactFaceTargets,readMotionGLB,readSkeleton} from './motionGLB.js'

const complete=root=>['Left','Right'].every(side=>handRig(root,side)?.chains.every(c=>c.length>=2))

async function studioSkin(project,models,signal){
 const [{bindStudio},{prepareFace}]=await Promise.all([import('./studioMotion.js'),import('./faceMotion.js')])
 // The artist can start a build while the high-resolution model and
 // wardrobe are streaming. Never bind an incomplete Studio preview.
 const start=performance.now()
 let group=models()
 while(!group&&performance.now()-start<30000){
  await new Promise(resolve=>setTimeout(resolve,100))
  signal?.throwIfAborted()
  group=models()
 }
 signal?.throwIfAborted()
 const root=bindStudio(project,group)
 prepareFace(root,'studio',project)
 return compactFaceTargets(await exportSkin(root))
}
function exportSkin(root){
 // Newly bound Forma skins are already in scene coordinates.
 return new GLTFExporter().parseAsync(root.children,{binary:true})
}

async function prepareSkin(bytes,file){
 const json=file.type==='glb'?readMotionGLB(bytes).json:null
 const rigged=json?.skins?.length>0
 if(rigged&&complete(readSkeleton(json).root))return bytes
 if(!rigged&&!localWalker(file)){
  const source=await readHumanoid(bytes,file.type)
  return rigGLB(source)
 }
 const {geometry,images}=file.bodySettings?.detail==='portrait'?separateSkinMaps(bytes):{geometry:bytes}
 const manager=new LoadingManager().setURLModifier(url=>{
  if(!/^(blob:|data:)/i.test(url))throw Error('Choose a self-contained GLB.')
  return url
 })
 const {scene,animations}=await new GLTFLoader(manager).parseAsync(geometry,'')
 if(file.rigSource==='brandon'){
  const {normalizeBrandonWalk}=await import('./brandonWalkRig.js')
  const transfer=measureGait(scene,animations[0])
  normalizeBrandonWalk(scene)
  const gait=transfer(scene)
  prepareFingers(scene,'brandon',file.bodySettings)
  const {prepareFace}=await import('./faceMotion.js')
  prepareFace(scene,'brandon',file.bodySettings)
  return {gait,skin:addSkinMaps(compactFaceTargets(await exportSkin(scene)),images)}
 }else if(localWalker(file)){
  if(!rigged)return addSkinMaps(await exportSkin(rigBody(scene,file.bodySettings).root),images)
  prepareFingers(scene,'local',file.bodySettings)
 }else fitImportedHands(scene)
 return addSkinMaps(await new GLTFExporter().parseAsync(scene,{binary:true}),images)
}

export async function armAsset({bytes,project,file,value,models,signal}){
 signal?.throwIfAborted()
 const source=file.studio?await studioSkin(project,models,signal):await prepareSkin(bytes,file)
 signal?.throwIfAborted()
 return animateArms(source.skin??source,value,localWalker(file)?file.bodySettings.height:undefined,source.gait)
}
