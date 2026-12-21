import {parentPort,workerData} from 'node:worker_threads'
import {DoubleSide,Group,LoadingManager,Texture} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {OBJLoader} from 'three/addons/loaders/OBJLoader.js'
import {exportObjectGLB} from '../src/objectExport.js'
import {environmentGLB} from '../src/environmentExport.js'

// Keep Three's browser compatibility shims confined to this short-lived
// worker. Data URIs are the only allowed requests, even for nested resources.
const read=globalThis.fetch
globalThis.fetch=(input,init)=>{
 const request=new Request(input,init)
 if(!request.url.startsWith('data:'))throw Error('External resource')
 return read(request)
}
globalThis.ProgressEvent??=class {constructor(type,detail){this.type=type;Object.assign(this,detail)}}
globalThis.FileReader??=class {
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}

// No canvas is needed to embed the source images. Keep GLTFLoader's sampler,
// texture-coordinate and material logic, replacing only the image decoder.
function embeddedImages(parser){
 const sources=new Map()
 parser.loadImageSource=async index=>{
  if(!sources.has(index)){
   const image=parser.json.images[index]
   let bytes
   if(image.bufferView!==undefined)bytes=Buffer.from(await parser.getDependency('bufferView',image.bufferView))
   else if(typeof image.uri==='string'&&/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/i.test(image.uri))
    bytes=Buffer.from(image.uri.slice(image.uri.indexOf(',')+1),'base64')
   let mimeType
   if(bytes?.subarray(0,8).toString('hex')==='89504e470d0a1a0a')mimeType='image/png'
   if(bytes?.subarray(0,3).toString('hex')==='ffd8ff')mimeType='image/jpeg'
   if(bytes?.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP')mimeType='image/webp'
   if(!mimeType||image.mimeType&&image.mimeType!==mimeType)throw Error('Unsupported embedded image')
   sources.set(index,{bytes,mimeType})
  }
  const image=sources.get(index)
  const texture=new Texture(image)
  texture.userData.mimeType=image.mimeType
  return texture
 }
 // GLTFLoader normally turns missing textures into null. Fail the full
 // handoff instead of silently dropping a referenced map.
 const load=parser.loadTextureImage.bind(parser)
 parser.loadTextureImage=async(...args)=>{
  const texture=await load(...args)
  if(!texture)throw Error('Invalid texture')
  return texture
 }
 return {name:'FormaEmbeddedImages'}
}

function imagePlugin(writer){
 const images=new Map()
 // A single override of a packed map requires rewriting one color channel.
 // Only the browser exporter has a canvas to do this without losing the other.
 writer.buildMetalRoughTextureAsync=async(metal,rough)=>{
  if(metal!==rough)throw Object.assign(Error('Packed material needs a canvas'),{code:'PACKED_MATERIAL'})
  return metal
 }
 writer.processImage=(image,format,flipY)=>{
  if(flipY||!image?.bytes)throw Error('Texture needs pixel conversion')
  if(!images.has(image)){
   const def={mimeType:image.mimeType}
   const index=(writer.json.images??=[]).push(def)-1
   images.set(image,index)
   writer.pending.push(writer.processBufferViewImage(new Blob([image.bytes])).then(view=>{def.bufferView=view}))
  }
  return images.get(image)
 }
 return {}
}

async function loadModel(key,signal,pose,lip,onParser){
 const bytes=workerData.models.get(key)
 let root
 if(key.endsWith('.obj')){
  root=new OBJLoader().parse(new TextDecoder().decode(bytes))
  root.traverse(node=>{
   if(node.isMesh)for(const material of [node.material].flat()){
    material.side=DoubleSide
    if(!material.vertexColors)material.color.set(0xb3becb)
   }
  })
 }else{
  const manager=new LoadingManager().setURLModifier(uri=>{
   if(!uri.startsWith('data:'))throw Error('External resource')
   return uri
  })
  const model=await new GLTFLoader(manager).register(embeddedImages).parseAsync(bytes,'')
  onParser(model.parser)
  root=model.scene
 }
 root.traverse(object=>{if(object.isLight)object.visible=false})
 return new Group().add(root)
}

const {project,options,environment}=workerData
const bytes=environment?await environmentGLB(environment):
 await exportObjectGLB(project,options,{loadModel,imagePlugin,disposeModel(){}})
parentPort.postMessage(bytes,[bytes.buffer])
