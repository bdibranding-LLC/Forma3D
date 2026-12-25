import {test} from 'node:test'
import assert from 'node:assert/strict'
import {BoxGeometry,Color,Mesh,MeshStandardMaterial,PerspectiveCamera,Scene,Vector3} from 'three'
import {cinemaDefaults,outdoorDefaults,atmosphereRecord,surfaceWater} from '../src/atmosphereSettings.js'
import {surfaceWeather} from '../src/weatherSurfaces.js'
import {atmosphere} from '../src/atmosphere.js'
import {directCamera,lensFov} from '../src/directorCamera.js'
import {environmentGLB} from '../src/environmentExport.js'
import {createEnvironment} from '../src/environmentGeometry.js'
import {environmentDefaults,normalizeEnvironment} from '../src/environmentSettings.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {encodeTile,decodeTile,maxTileBytes} from '../src/localTiles.js'
import {scanBytes} from '../src/scanLibrary.js'
import {cameraCuts,shotFor} from '../src/director.js'
import {previewPortable,portableBlob,portableContent} from '../src/portableProject.js'
import {sceneProject} from '../src/sceneModel.js'
import {movieFrames} from '../src/cyclesMovie.js'

const cinema={...cinemaDefaults,enabled:true,lens:50,handheld:.4,ev:.5}
const rain={...outdoorDefaults,enabled:true,response:true,breeze:4,weather:'rain',cinema}

test('projects keep their camera and wetness settings on disk and reject impossible numbers',async()=>{
 assert.deepEqual(atmosphereRecord(outdoorDefaults),outdoorDefaults)
 const scene=sceneProject('Rain')
 scene.atmosphere=rain
 const reopened=await previewPortable(await portableBlob(portableContent(scene)))
 assert.deepEqual(reopened.project.atmosphere,rain)
 for(const values of [{lens:1},{grade:'undefined'},{ev:4},{vignette:NaN},{distortion:2},{handheld:-1}]){
  assert.throws(()=>atmosphereRecord({...rain,cinema:{...cinema,...values}}))
 }
 assert.throws(()=>atmosphereRecord({...rain,breeze:Infinity}))
 assert.equal(movieFrames(scene),24*rain.seconds)
 assert.equal(surfaceWater(rain,0),0)
 assert(surfaceWater(rain,2)<surfaceWater(rain,8))
 assert.equal(surfaceWater(rain,8),surfaceWater(rain,32))
 assert.equal(surfaceWater({...rain,weather:'snow'},2),0)
})

test('handheld direction is repeatable when scrubbing and the saved framing stays editable',()=>{
 const camera=new PerspectiveCamera(),target=new Vector3()
 const views=[{id:'one',target:[0,1,0],position:[0,1,2],quaternion:[0,0,0,1],fov:37}]
 const cuts=cameraCuts({cameraViews:views,director:{fps:24,shots:[shotFor('one')]}})
 function at(t,c){
  const pose=directCamera(camera,target,views,cuts,new Map(),t,c)
  return [pose.fov,...camera.position.toArray(),...camera.quaternion.toArray()]
 }
 const after=at(1,cinema)
 assert.equal(after[0],lensFov(50))
 assert(Math.abs(after[0]-22.9)<.1)
 assert.notDeepEqual(at(.1,cinema),after)
 assert.deepEqual(at(1,cinema),after)
 assert.deepEqual(at(1),[37,0,1,2,0,0,0,1])
})

test('weather composes with material hooks and releases them when the effect stops',()=>{
 const m=new MeshStandardMaterial({name:'Window glass'})
 const mesh=new Mesh(new BoxGeometry(),m),weather=surfaceWeather()
 const original=m.onBeforeCompile=s=>{s.previous=true},cache=m.customProgramCacheKey
 weather.update(mesh,rain,2)
 const shader={uniforms:{},vertexShader:'#include <project_vertex>',fragmentShader:'#include <normal_fragment_maps>'}
 m.onBeforeCompile(shader)
 assert(shader.previous)
 assert.match(shader.fragmentShader,/screenUV/)
 assert.equal(shader.uniforms.wetFilm.value,surfaceWater(rain,2))
 weather.update(mesh,rain,4)
 assert.equal(shader.uniforms.wetTime.value,4)
 weather.update(mesh,outdoorDefaults,5)
 assert.equal(m.onBeforeCompile,original)
 assert.equal(m.customProgramCacheKey,cache)
 m.dispose();mesh.geometry.dispose()
})

test('directional shadows follow the current framing and switch off at night',()=>{
 const scene=new Scene(),renderer={shadowMap:{enabled:true}}
 const weather=atmosphere(scene,()=>{},renderer,new Vector3(60,0,-8))
 const camera=new PerspectiveCamera()
 weather.sample(rain,1,camera)
 const sun=scene.getObjectByProperty('isDirectionalLight',true)
 assert(sun.castShadow&&renderer.shadowMap.needsUpdate)
 assert.equal(sun.target.position.x,60)
 assert(Math.abs(sun.position.distanceTo(sun.target.position)-32)<1e-5)
 weather.sample({...rain,hour:0},2,camera)
 assert(!sun.castShadow)
 weather.dispose()
 assert.equal(scene.children.length,0)
})

for(const kind of ['terrain','room'])test('film set exports embedded scans and preserves tint changes in '+kind,async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings=normalizeEnvironment({...environmentDefaults[kind],width:10,depth:10,trees:3,filmSet:true})
 const key=kind==='room'?'floorColor':'groundColor',mesh=kind==='room'?'Oak planks':'Meadow'
 const palette=new Map(),preview=createEnvironment(settings,palette)
 const shade='#BBFD33'
 for(const apply of palette.get(key))apply(new Color(shade))
 const edited=createEnvironment({...settings,[key]:shade})
 const tint=s=>s.getObjectByName(mesh).geometry.attributes.color.array
 assert.deepEqual(tint(preview),tint(edited))
 assert(tint(edited).every(v=>v>=0&&v<=1))
 const {json,bin}=readMotionGLB((await environmentGLB(settings)).buffer)
 assert.equal(json.images.length,4)
 const mat=json.materials.find(m=>m.name===mesh)
 assert(mat.normalTexture&&mat.occlusionTexture&&mat.pbrMetallicRoughness.metallicRoughnessTexture)
 for(const image of json.images){
  const view=json.bufferViews[image.bufferView]
  assert.equal(view.byteOffset%4,0)
  assert.equal(image.mimeType,'image/jpeg')
  assert.equal(bin[view.byteOffset],255)
  assert.equal(bin[view.byteOffset+1],216)
  assert.equal(image.uri,undefined)
 }
})

test('local tile transport preserves all four 2K maps and only loads catalogued files',async()=>{
 const n=2048**2
 const tile={kind:'soil',name:'Forest floor',size:2048,scale:2.1,color:new Uint8Array(3*n),
   normal:new Uint8Array(3*n),roughness:new Uint8Array(n),ao:new Uint8Array(n)}
 tile.ao[n-1]=76
 const bytes=encodeTile(tile)
 assert(bytes.length<=maxTileBytes)
 assert.equal(decodeTile(bytes).ao[n-1],76)
 await assert.rejects(scanBytes('other','ao'))
 await assert.rejects(scanBytes('soil','other'))
})
