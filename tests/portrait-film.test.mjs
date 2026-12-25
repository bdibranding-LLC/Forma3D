import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {deflateSync} from 'node:zlib'
import {AnimationMixer} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults,filmDefaults,filmRecord} from '../src/bodyOptions.js'
import {createBodyPreviewModel} from '../src/bodyPreview.js'
import {character} from '../src/model.js'
import {portableContent} from '../src/portableProject.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {addSkinMaps,separateSkinMaps} from '../src/portraitGLB.js'
import {walkingBody} from '../src/riggedBody.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {sceneDynamics} from '../src/sceneDynamics.js'
import {addInstance,sceneProject} from '../src/sceneModel.js'
import {cameraRecord} from '../src/sceneCameras.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {defaultMovie} from '../src/cyclesMovie.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 test.after(()=>{delete globalThis.FileReader})
}
const legacy={...bodyDefaults,detail:'portrait'}
const film={...filmDefaults,beard:'short',maturity:.8,sweat:.75}
const setup={...legacy,film}
const head=root=>root.getObjectByName('Head sculpt')
const attr=(root,name)=>root.getObjectByName(name).geometry.attributes

test('film parameters bounded and preserved in a portable character without unknown fields',()=>{
 assert.deepEqual(filmRecord({}),filmDefaults)
 for(const invalid of [{beard:'__proto__'},{sweat:Infinity},{asymmetry:-1.1},{strands:-.1},{maturity:null},[]])
  assert.throws(()=>filmRecord(invalid),/film/)
 const person=character('Film')
 const body={key:crypto.randomUUID()+'.glb',type:'glb',kind:'Body',stage:3,enabled:true,name:'Actor.glb',
  scale:1,position:[0,0,0],rotation:[0,0,0],generatedBy:'local',bodySettings:{...setup,film:{...film,other:'private'}}}
 person.files=[body]
 assert.deepEqual(portableContent(person).project.files[0].bodySettings,setup)
 body.bodySettings.film.strands=15
 assert.throws(()=>portableContent(person),/film/)
})

test('film sculpt changes tissue and hand contours while preserving speech contacts',()=>{
 const base=bodyModel(legacy),sculpt=bodyModel(setup)
 for(const name of ['Head sculpt','Left ear','Neck','Left arm','Right palm','Upper lip','Right index finger']){
  const a=attr(base,name).position,b=attr(sculpt,name).position
  assert.ok(b.array.every(Number.isFinite))
  assert.ok(b.count>a.count||a.array.some((n,i)=>Math.abs(n-b.array[i])>1e-5),name)
 }
 const top=attr(sculpt,'Upper lip').position,bottom=attr(sculpt,'Lower lip').position
 for(let i=0;i<61;i++)assert.deepEqual(top.array.slice(i*3,i*3+3),bottom.array.slice(i*3,i*3+3))
 const strands=attr(sculpt,'Hair'),original=attr(base,'Hair')
 assert.ok(strands.position.count>original.position.count+20000)
 assert.equal(strands.uv.count,strands.position.count)
 assert.equal(strands._forma_flex.count,strands.position.count)
 assert.ok(strands._forma_flex.array.every(n=>n>=0&&n<=1))
 const start=246*18+1
 assert.ok(strands._forma_flex.array.subarray(0,start).every(n=>n===0))
 for(let i=start;i<strands.position.count;i+=10){
  assert.equal(strands._forma_flex.getX(i),0)
  assert.equal(strands._forma_flex.getX(i+1),0)
  assert.ok(strands._forma_flex.getX(i+8)>=strands._forma_flex.getX(i+6))
 }
 assert.ok(strands._forma_flex.array.some(n=>n>.025))
 assert.equal(sculpt.getObjectByName('Hair').material.userData.formaFilmFiber,1)
})

test('film skin uses stable pigment and vessel fields with separate sweat relief and shine',()=>{
 const model=bodyModel(setup),samples=unwrapHead(head(model),setup.height)
 const bake=change=>skinMaps({...samples,film:{...samples.film,...change}},512)
 const damp=bake({}),dry=bake({sweat:0}),light=bake({freckles:0}),veins=bake({vascularity:0})
 const deltas=(a,b)=>a.reduce((sum,x,i)=>sum+Math.abs(x-b[i]),0)
 assert.ok(deltas(damp.diffuse,light.diffuse)>1000)
 assert.ok(deltas(damp.diffuse,veins.diffuse)>300)
 assert.ok(deltas(damp.normal,dry.normal)>1000)
 let glossy=0
 for(let i=0;i<damp.surface.length;i+=4){
  if(dry.surface[i+1]>damp.surface[i+1]+25)glossy++
  assert.equal(damp.surface[i+2],0)
 }
 assert.ok(glossy>500)
 assert.deepEqual(bake({}).diffuse,damp.diffuse)
})

test('film preview invalidates the right maps, recolours the beard and keeps the brow rig',t=>{
 const preview=createBodyPreviewModel()
 t.after(()=>preview.dispose())
 const first=preview.update(setup),original=head(first).material.map
 const next={...setup,film:{...film,sweat:0}}
 const dry=preview.update(next),texture=head(dry).material.map
 assert.ok(texture!==original)
 const lighter={...next,film:{...next.film,strands:.2},hairColor:'#b17a42'}
 const neutral=preview.update(lighter)
 assert.ok(head(neutral).material.map===texture)
 assert.equal(neutral.getObjectByName('Left beard').material.color.getHex(),0xb17a42)
 const rig=preview.update({...lighter,hairColor:'#885522'},'smile')
 const beard=rig.children.find(m=>m.material?.name==='Beard')
 assert.equal(beard.material.color.getHex(),0x885522)
 assert.ok(beard.morphTargetDictionary.mouthSmileLeft!=null)
 assert.ok(rig.getObjectByName('OralInterior'))
})

async function fixture(){
 const model=bodyModel(setup)
 const samples=unwrapHead(head(model),setup.height)
 const images=encodeSkinMaps(skinMaps(samples,128),deflateSync)
 const bytes=await new GLTFExporter().parseAsync(model,{binary:true})
 return {images,bytes:addSkinMaps(bytes,images)}
}
test('Cycles receives only the approved eye marker and keeps the original iris tint and UVs',async()=>{
 const actor=character('Portrait'),scene=sceneProject('Portrait lighting')
 actor.files=[{name:'Portrait.glb',kind:'Body',type:'glb',key:crypto.randomUUID()+'.glb',enabled:true}]
 Object.assign(scene,addInstance(scene,actor,[0,0,0]))
 scene.cameraViews=[cameraRecord({position:[0,1.65,1.4],target:[0,1.65,0],quaternion:[0,0,0,1],
  width:1280,height:720,fov:20},'Close-up')]
 const {json,bin}=readMotionGLB((await fixture()).bytes)
 const iris=json.materials.find(m=>m.name==='Iris')
 iris.extras.private='PRIVATE'
 json.materials.find(m=>m.name==='Jersey').extras={formaOptics:'PRIVATE'}
 const model=writeMotionGLB(json,[bin],bin.length)
 const {blob}=await buildScenePackage(scene,{revision:crypto.randomUUID(),cycles:defaultMovie,read:async()=>model})
 const meta=new DataView(await blob.slice(0,12).arrayBuffer()).getUint32(8,true)
 const {json:out}=readMotionGLB(await blob.slice(12+meta).arrayBuffer())
 assert.doesNotMatch(JSON.stringify(out),/PRIVATE/)
 assert.deepEqual(out.materials.filter(m=>m.extras?.formaOptics).map(m=>m.name).sort(),['Iris','Pupil','Sclera'])
 for(const [i,m] of out.materials.entries())if(m.extras?.formaOptics){
  assert.deepEqual(m.extras,{formaOptics:'eye-v1'})
  assert.deepEqual(m.pbrMetallicRoughness,json.materials[i].pbrMetallicRoughness)
  for(const mesh of out.meshes)for(const p of mesh.primitives)
   if(p.material===i)assert(Number.isInteger(p.attributes.TEXCOORD_0))
 }
})

test('film beard follows the jaw and scalp mobility survives the walk, face take and GLB reload',async()=>{
 const {images,bytes}=await fixture()
 const walk=await walkingBody(bytes,setup)
 const file={generatedBy:'local',walkCycle:true,bodySettings:setup}
 const take=await retargetMotion(walk,file,{body:false,duration:1,fps:3,frames:[null,null,null],
  face:[{jawOpen:0},{jawOpen:.7,eyeBlinkLeft:1},{jawOpen:0}]})
 for(const source of [walk,take]){
  const data=separateSkinMaps(source)
  assert.deepEqual(data.images,images)
  const {scene,animations}=await new GLTFLoader().parseAsync(data.geometry,'')
  let hair,beard
  scene.traverse(o=>{
   if(o.material?.name==='Close crop')hair=o
   if(o.material?.name==='Beard')beard=o
  })
  assert.equal(hair.material.userData.formaFilmFiber,1)
  assert.ok(hair.geometry.attributes._forma_flex.array.some(n=>n>.025))
  assert.ok(beard.isSkinnedMesh)
  const dynamics=sceneDynamics(),rest=hair.geometry
  const options={enabled:true,hair:true,wind:6,direction:40,damping:.65,gravity:9.81,collisions:true}
  dynamics.apply([{root:scene,item:{project:{}}}],.1,options,()=>{})
  const {position:p,_forma_flex:flex}=hair.geometry.attributes
  let mobile=0,pinned=0
  for(const i of new Set(rest.index.array)){
   const distance=Math.abs(p.getX(i)-rest.attributes.position.getX(i))
   if(flex.getX(i)===0){
    assert.equal(distance,0)
    pinned++
   }else if(distance>.0001)mobile++
  }
  assert.ok(mobile>5000&&pinned>5000)
  dynamics.clear()
  assert.ok(hair.geometry===rest)
  if(source!==take)continue
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  mixer.setTime(1/3)
  const i=beard.morphTargetDictionary.jawOpen
  assert.ok(Math.abs(beard.morphTargetInfluences[i]-.7)<1e-5)
  assert.ok(beard.geometry.morphAttributes.position[i].array.some(n=>n<-.012))
 }
})

if(process.env.FORMA_TEST_BLENDER==='1')test('Blender imports film highlights, mapped sweat, strand UVs and the extended groom',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 const folder=await mkdtemp(join(tmpdir(),'forma-film-'))
 t.after(()=>rm(folder,{recursive:true,force:true}))
 const path=join(folder,'Film.glb')
 await writeFile(path,new Uint8Array((await fixture()).bytes))
 const {stdout}=await promisify(execFile)(blenderExecutable(),[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/portrait-film.py'),'--',path
 ],{cwd:folder,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:folder,TMP:folder}})
 assert.match(stdout,/FILM SURFACES OK/)
})
