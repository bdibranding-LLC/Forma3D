// Build portable, editable portraits with the same generator, skin maps,
// scene packager and Cycles job format used by Forma3D.
import assert from 'node:assert/strict'
import {mkdir,readFile,writeFile} from 'node:fs/promises'
import {join,resolve} from 'node:path'
import {deflateSync} from 'node:zlib'
import {unzipSync} from 'fflate'
import {PerspectiveCamera,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {portraitMapSize} from '../src/bodyOptions.js'
import {portraitNames,portraitPerson} from '../src/portraitPeople.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {addSkinMaps} from '../src/portraitGLB.js'
import {character} from '../src/model.js'
import {portableContent,portableBlob,previewPortable} from '../src/portableProject.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {shotFor} from '../src/director.js'
import {outdoorDefaults,cinemaDefaults} from '../src/atmosphereSettings.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {lensFov} from '../src/directorCamera.js'

const [, , name,output,...flags]=process.argv
assert(portraitNames.includes(name)&&output,'Use node tools/portrait_study.mjs '+portraitNames.join('|')+' outputFolder [--final]')
const mira=name==='Mira'||name==='Rowan',folder=resolve(output,name),final=flags.includes('--final')
await mkdir(join(folder,'Characters'),{recursive:true})
await mkdir(join(folder,'Assets'),{recursive:true})
const path=file=>join(folder,file)
globalThis.FileReader??=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
const settings=portraitPerson(name)
const size=final?portraitMapSize:1024
const actor=character(name),key=crypto.randomUUID()+'.glb'
const glb=name+'.glb'
let bytes
if(flags.includes('--reuse')){
 const cache=JSON.parse(await readFile(path('body.json'),'utf8'))
 assert.deepEqual(cache,{settings,size})
 bytes=Uint8Array.from(await readFile(path(glb))).buffer
}else{
 const body=bodyModel(settings)
 const params=unwrapHead(body.getObjectByName('Head sculpt'),settings.height)
 const images=encodeSkinMaps(skinMaps(params,size,{rgb:true}),deflateSync)
 const raw=await new GLTFExporter().parseAsync(body,{binary:true})
 bytes=addSkinMaps(raw,images)
 await writeFile(path(glb),new Uint8Array(bytes))
 await writeFile(path('body.json'),JSON.stringify({settings,size}))
}
actor.files=[{key,name:glb,type:'glb',kind:'Body',stage:3,enabled:true,size:bytes.byteLength,position:[0,0,0],
 rotation:[0,0,0],scale:1,generatedBy:'local',bodySettings:settings}]
actor.active=key
actor.stage=3
const scene=sceneProject(name+' Portrait'),room=environmentProject('Studio','room')
Object.assign(room.environment,{width:7,depth:4,wallColor:mira?'#5D493F':'#344D55',window:false,door:false})
for(const project of [actor,room])Object.assign(scene,addInstance(scene,project,[0,0,0]))
const s=settings.height/1.78,sign=mira?-1:1,lens=65
const target=[0,1.652*s,.07*s],eye=new Vector3(.031*s*sign,1.659*s,.088*s)
scene.cameraViews=[[.31*sign,1.722,1.138],[-.11*sign,1.68,1.105]].map((point,i)=>{
 const position=point.map(x=>x*s)
 const camera=new PerspectiveCamera()
 camera.position.fromArray(position)
 camera.lookAt(...target)
 return cameraRecord({position,quaternion:camera.quaternion.toArray(),target,width:1024,height:1280,fov:lensFov(lens)},i?'Close':'Portrait')
})
scene.director={fps:24,shots:scene.cameraViews.map((v,i)=>({...shotFor(v.id),seconds:i?1:2,move:i?'cut':'smooth',
 focus:eye.distanceTo(new Vector3(...v.position)),aperture:21}))}
const lamp=(x,y,z,color,power,radius=.075)=>({position:[x*sign*s,y*s,z*s],end:[0,0,0],color,power,radius,endPower:power,moving:false})
scene.atmosphere={...outdoorDefaults,enabled:true,sky:true,hour:0,fog:0,clouds:.2,
 lights:[lamp(-.53,2.02,.79,'#FFE9DF',mira?3.9:6.9,.31),lamp(.89,1.73,.6,'#ADC8FF',mira?.8:1.16,.42),
 lamp(.43,2.09,-.62,mira?'#FFD090':'#FFCC92',4.2,.21),lamp(-.16,1.52,-1.48,mira?'#FFBF84':'#8BD6FF',1.7)],
 cinema:{...cinemaDefaults,enabled:true,lens,handheld:0,distortion:0,grain:.15,grade:'neutral',vignette:.34,ev:0}}
for(const [project,file] of [[actor,name],[scene,name+'-Portrait']]){
 const blob=await portableBlob(portableContent(project),async()=>new Uint8Array(bytes))
 const check=await previewPortable(blob)
 assert.equal(check.entries.length,1)
 assert.equal(check.project.name,project.name)
 await writeFile(path(file+'.forma3d'),new Uint8Array(await blob.arrayBuffer()))
}
const {blob,manifest}=await buildScenePackage(scene,{revision:crypto.randomUUID(),read:async id=>{assert.equal(id,key);return bytes}})
const files=unzipSync(new Uint8Array(await blob.arrayBuffer()))
for(const file of ['Scene.forma.json',...manifest.assets.map(a=>a.file)])await writeFile(path(file),files[file])
const render={width:final?1024:480,height:final?1280:600,first:0,last:0,shutter:0,quality:final?'final':'standard',samples:final?128:24}
await writeFile(path('job.json'),JSON.stringify({render,output:folder}))
console.log(name,bytes.byteLength,size,manifest.assets.length,'assets',manifest.frameCount,'frames')
