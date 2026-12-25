import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {PerspectiveCamera,Vector3,Vector4} from 'three'
import {scanPeople,scanProjects} from '../src/scanPeople.js'
import {isScanPortrait} from '../src/scanPortrait.js'
import {portableContent,portableEstimate} from '../src/portableProject.js'
import {directCamera} from '../src/directorCamera.js'
import {cameraCuts,directorDuration} from '../src/director.js'
import {focusLens} from '../src/scanFocus.js'
import {readMotionGLB} from '../src/motionGLB.js'

for(const [name,id] of Object.entries(scanPeople)){
 test(name+' keeps the embedded artwork, shading, and CC BY credit in a portable scan',async()=>{
  const file=await readFile(new URL('../src/scans/'+id+'.glb',import.meta.url))
  const {json:g,bin}=readMotionGLB(file.buffer.slice(file.byteOffset,file.byteOffset+file.length))
  assert.match(g.asset.copyright,/Digital Reality Lab.*CC BY 4\.0/)
  assert.ok(g.asset.copyright.includes(id))
  assert.equal(g.images.length,1)
  assert.equal(g.images[0].mimeType,'image/jpeg')
  assert.equal(g.images[0].uri,undefined)
  for(const v of g.bufferViews)assert(v.byteOffset%4===0&&v.byteOffset+v.byteLength<=bin.length)
  const [body,locks]=g.meshes.map(m=>m.primitives[0])
  const {POSITION,_FORMA_ROUGHNESS,_FORMA_SKIN}=body.attributes
  assert.equal(g.accessors[POSITION].min[1],0)
  assert(g.accessors[body.indices].count>2999000)
  for(const a of [_FORMA_ROUGHNESS,_FORMA_SKIN])assert.equal(g.accessors[a].count,g.accessors[POSITION].count)
  assert.equal(g.materials[body.material].extras.formaPortrait,'scan-v1')
  assert(g.accessors[locks.indices].count>100000)
  const {actor,scene}=scanProjects(name,file.length)
  assert(isScanPortrait(scene))
  assert.equal(scene.instances[0].project.files[0].key,actor.active)
  assert(scene.instances[1].project.environment.canopy)
  for(const project of [actor,scene]){
   const content=portableContent(project)
   assert.equal(content.files.size,1)
   assert.equal(portableEstimate(content).blocked,false)
  }
  scene.instances[0].enabled=false
  assert(!isScanPortrait(scene))
 })

 test(name+' keeps the near eye in focus on both moving cameras',()=>{
  const {scene}=scanProjects(name,500)
  const cuts=cameraCuts(scene),camera=new PerspectiveCamera(),target=new Vector3()
  const near=name==='Juniper'?[[.020,1.586,.097],[-.036,1.586,.088]]:[[-.032,1.7,.102],[.039,1.7,.097]]
  assert.equal(directorDuration(scene),4)
  for(let f=0;f<96;f++){
   const pose=directCamera(camera,target,scene.cameraViews,cuts,new Map(),f/24,scene.atmosphere.cinema)
   const point=new Vector3(...near[Number(f>=48)])
   const distance=-point.clone().applyMatrix4(camera.matrixWorldInverse).z
   assert(Math.abs(distance-pose.focus)<.004)
   const lens=focusLens(camera,pose,1080,new Vector4())
   assert(Math.abs((1/distance-lens.z)*lens.w)<.15)
   assert(Math.abs((1/5-lens.z)*lens.w)>10)
  }
 })
}
test('unrelated projects retain their normal opening view',()=>{
 assert.throws(()=>scanProjects('Unknown',123))
 assert(!isScanPortrait({instances:[]}))
})
