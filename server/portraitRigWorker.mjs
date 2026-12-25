import {workerData,parentPort} from 'node:worker_threads'
import {join} from 'node:path'
import {deflateSync} from 'node:zlib'
import {readFile,writeFile} from 'node:fs/promises'
import {LoadingManager} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {compactFaceTargets} from '../src/motionGLB.js'
import {separateSkinMaps} from '../src/portraitGLB.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {corneaHLSL,moistureHLSL} from '../src/portraitOptics.js'

globalThis.FileReader??=class {
 async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
}
const {folder,settings}=workerData
const input=await readFile(join(folder,'source.glb'))
const {geometry,images}=separateSkinMaps(input.buffer.slice(input.byteOffset,input.byteOffset+input.length))
const manager=new LoadingManager().setURLModifier(()=>{throw Error('Use embedded Portrait geometry.')})
const {scene}=await new GLTFLoader(manager).parseAsync(geometry,'')
const head=scene.getObjectByName('Head_sculpt')
if(!head?.isMesh)throw Error('Missing Portrait head.')
// Pre-atlas bodies retain the original 2K layout and vertex-coloured lids.
const maps=images??encodeSkinMaps(skinMaps(unwrapHead(head,settings.height),2048),deflateSync)
const optical=new Set()
scene.traverse(obj=>{
 if(obj.geometry?.attributes.uv&&obj.material?.userData.formaOptics==='eye-v1')optical.add(obj.material.name)
})
if(images&&['Iris','Pupil','Sclera'].every(name=>optical.has(name))){
 await writeFile(join(folder,'Cornea.hlsl'),corneaHLSL,{flag:'wx'})
 await writeFile(join(folder,'TearFilm.hlsl'),moistureHLSL,{flag:'wx'})
}
const names=['T_Face_BaseColor','T_Face_Normal','T_Face_ORM']
for(const [i,name] of names.entries())await writeFile(join(folder,name+'.png'),maps[i],{flag:'wx'})
const hair=scene.getObjectByName('Hair')
if(!!hair!==(settings.hair!=='bald'))throw Error('Check the selected hairstyle.')
if(hair){
 // Keep the continuous scalp cap for binding. Only the groom carries the
 // strands. This layout is shared with the original Portrait exporter.
 const g=hair.geometry,faces=8610*3,vertices=4429
 if(!g.index||g.index.count<=faces||g.index.array.subarray(0,faces).some(i=>i>=vertices)||
  g.index.array.subarray(faces).some(i=>i<vertices))throw Error('Unknown hair layout.')
 g.setIndex(Array.from(g.index.array.subarray(0,faces)))
 for(const [key,attr] of Object.entries(g.attributes)){
  const copy=attr.clone()
  copy.array=copy.array.slice(0,vertices*copy.itemSize)
  copy.count=vertices
  g.setAttribute(key,copy)
 }
 hair.material.name='Scalp'
}
const {root}=rigBody(scene,settings)
// Use the same relative controls and dental geometry as an animated take.
// Blender imports positions for its shape keys and computes their normals.
const animated=prepareFace(root,'local',settings)
if(!animated.some(mesh=>mesh.name==='OralInterior'))throw Error('Missing Portrait expression rig.')
for(const mesh of animated)delete mesh.geometry.morphAttributes.normal
const data=compactFaceTargets(await new GLTFExporter().parseAsync(root,{binary:true}))
await writeFile(join(folder,'rig.glb'),new Uint8Array(data),{flag:'wx'})
parentPort.postMessage({hair:!!hair})
