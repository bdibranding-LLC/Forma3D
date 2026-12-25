import test from 'node:test'
import assert from 'node:assert/strict'
import {execFile} from 'node:child_process'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import {promisify} from 'node:util'
import {PerspectiveCamera,Quaternion,Vector3} from 'three'
import {unzipSync,strFromU8} from 'fflate'
import {cameraRecord} from '../src/sceneCameras.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {environmentProject} from '../src/environmentModel.js'
import {objectProject} from '../src/objectModel.js'
import {buildSceneInput} from '../src/sceneBuild.js'
import {buildScenePackage} from '../src/scenePackage.js'
import {buildSceneJob} from '../server/app.mjs'

const points=[[0,1,0],[-.3,1.1,.2],[.2,.7,-.1]]
function shot(name,position,width,height,fov){
 const camera=new PerspectiveCamera(fov,width/height)
 const target=[0,1,0]
 camera.position.fromArray(position)
 camera.lookAt(...target)
 camera.rotateZ(.13)
 camera.updateMatrixWorld()
 const view=cameraRecord({position,target,quaternion:camera.quaternion.toArray(),width,height,fov},name)
 const expected=points.map(p=>{
  const {x,y}=new Vector3(...p).project(camera)
  return [(x+1)/2,(y+1)/2]
 })
 return {view,expected}
}
const shots=[shot('Wide',[3,2,4],1920,1080,45),shot('Close-up',[-1,1.5,2],800,1200,35)]
function fixture(source=environmentProject('Room')){
 const scene=sceneProject('Review')
 Object.assign(scene,addInstance(scene,source))
 scene.cameraViews=shots.map(({view})=>({...view,private:'omit'}))
 return scene
}

test('Unreal scene manifest preserves three projected landmarks and both saved frame dimensions',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const revision=crypto.randomUUID(),{blob}=await buildScenePackage(fixture(),{revision})
 const {cameraViews}=JSON.parse(strFromU8(unzipSync(new Uint8Array(await blob.arrayBuffer()))['Scene.forma.json']))
 assert.equal(cameraViews.length,2)
 for(const [i,{unrealWorld:ue,...view}] of cameraViews.entries()){
  assert.deepEqual(view,shots[i].view)
  const inverse=new Quaternion(...ue.quaternion).invert()
  const tan=Math.tan(ue.horizontalFov*Math.PI/360)
  for(const [j,[x,y,z]] of points.entries()){
   const v=new Vector3(z,-x,y).multiplyScalar(100).sub(new Vector3(...ue.position)).applyQuaternion(inverse)
   assert.ok(v.x>0)
   const [u,w]=shots[i].expected[j]
   assert.ok(Math.abs(.5+.5*v.y/(v.x*tan)-u)<1e-7)
   assert.ok(Math.abs(.5+.5*v.z*view.width/(v.x*tan*view.height)-w)<1e-7)
  }
 }
})

test('Blender receives validated saved cameras without changing a requested still',()=>{
 const scene=fixture(),input=buildSceneInput(scene)
 assert.deepEqual(buildSceneJob(input).cameraViews,shots.map(s=>s.view))
 const render={camera:shots[1].view}
 const still=buildSceneInput(scene,render)
 assert.equal(still.render,render)
 assert.equal(still.cameraViews,undefined)
 assert.equal(buildSceneJob({...input,render}).cameraViews,undefined)
 assert.throws(()=>buildSceneJob({...input,cameraViews:[{...shots[0].view,width:-1}]}),{status:400})
 assert.throws(()=>buildSceneInput({...scene,cameraViews:[...scene.cameraViews,shots[0].view]}),/scene cameras/)
})

if(process.env.FORMA_TEST_BLENDER==='1')test('Blender reopens linked camera scenes at both aspect ratios with the inspection camera active',async t=>{
 const {blenderExecutable,blenderEnvironment}=await import('../server/studio.mjs')
 const dir=await mkdtemp(join(tmpdir(),'forma-camera-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const prop=objectProject('Triangle'),key=crypto.randomUUID()+'.obj'
 prop.files=[{key,kind:'Prop',name:'Triangle.obj',type:'obj',enabled:true,scale:1,position:[0,0,0],rotation:[0,0,0]}]
 await writeFile(join(dir,key),'v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3\n')
 const job=buildSceneJob(buildSceneInput(fixture(prop)),dir,{assets:{}})
 const path=join(dir,'job.json')
 await writeFile(path,JSON.stringify({...job,points,expected:shots.map(s=>s.expected),output:join(dir,'views.blend')}))
 const {stdout}=await promisify(execFile)(blenderExecutable(),[
  '--background','--factory-startup','--disable-autoexec','--offline-mode','--python-exit-code','1',
  '--python',resolve('tests/scene-camera-export.py'),'--',path
 ],{cwd:dir,windowsHide:true,timeout:120000,env:{...blenderEnvironment(),TEMP:dir,TMP:dir}})
 assert.match(stdout,/SCENE CAMERAS OK/)
})
