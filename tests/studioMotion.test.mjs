import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,Bone,BufferGeometry,Float32BufferAttribute,Group,Matrix4,Mesh,MeshStandardMaterial,
 Skeleton,SkinnedMesh,Uint16BufferAttribute,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bindStudio,studioMotion} from '../src/studioMotion.js'
import {normalizeBrandonWalk} from '../src/brandonWalkRig.js'
import {makeGroom} from '../src/denseGroom.js'
import {createHairDye} from '../src/strandColor.js'
import {studioFibers} from '../src/studioFibers.js'

function surface(name,points){
 const g=new BufferGeometry()
 g.setAttribute('position',new Float32BufferAttribute(points,3))
 g.setIndex([0,1,2])
 g.computeVertexNormals()
 const mesh=new Mesh(g,new MeshStandardMaterial({color:'#233e42'}))
 mesh.name=name
 return mesh
}
const studio={source:'brandon',pose:'relaxed'}
function preview(){
 const models=new Group()
 models.add(surface('Arms',[.255,.91,.048,.253,.913,.048,.259,.911,.048]),
  surface('Shirt',[.159,.99,0,.205,1.232,.01,.12,1.32,.02]),
  surface('Head',[0,1.601,.021,.007,1.606,.021,.016,1.609,.02]),
  surface('Hair_1',[0,1.69,0,.02,1.69,0,0,1.72,0]))
 models.getObjectByName('Hair_1').visible=false
 models.position.set(2,3,4)
 models.rotation.y=1.2
 models.scale.setScalar(1.5)
 return models
}
function frame(raised){
 const f=Array.from({length:33},()=>[0,0,0,1])
 for(const i of [0,1]){
  const s=i?-1:1,dy=raised&&!i ? .25 : -.25
  f[11+i]=[s*.19,.47,0,1]
  f[13+i]=[s*.24,.47+dy,.01,1]
  f[15+i]=[s*.29,.47+2*dy,.04,1]
  f[23+i]=[s*.11,0,0,1]
  f[25+i]=[s*.14,-.43,.03,1]
  f[27+i]=[s*.19,-.88,0,1]
 }
 return f
}

test('Studio copies use the selected pose and retain the character coordinates and visible look',()=>{
 for(const [pose,x] of [['a',.5559],['t',.7085],['relaxed',.255]]){
  const models=preview(),before=models.getObjectByName('Arms')
  const root=bindStudio({...studio,pose},models)
  const arms=root.getObjectByName('Studio_Arms')
  assert.equal(root.getObjectByName('Studio_Hair_1'),undefined)
  assert.ok(Math.abs(root.getObjectByName('LeftHand').getWorldPosition(new Vector3()).x-x)<1e-6)
  assert.equal(arms.skeleton.bones.length,52)
  assert.deepEqual(arms.geometry.attributes.position.array,before.geometry.attributes.position.array)
  assert.ok(arms.material.color.equals(before.material.color))
  assert.equal(before.geometry.attributes.skinWeight,undefined)
  assert.notEqual(arms.material,before.material)
  root.traverse(mesh=>{
   if(!mesh.isSkinnedMesh)return
   const {skinIndex,skinWeight}=mesh.geometry.attributes
   assert.ok(skinIndex.array.every(i=>i<52))
   for(let i=0;i<skinWeight.count;i++){
    const weights=skinWeight.array.slice(i*4,i*4+4)
    assert.ok(weights.every(w=>w>=0)&&Math.abs(weights.reduce((a,b)=>a+b)-1)<1e-6)
   }
  })
 }
})

test('saved Studio GLB raises the arm and sleeve together without pulling up the shirt hem',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {
   async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 const capture={frames:[frame(false),frame(true)],fps:2,duration:1}
 const bytes=await studioMotion(studio,capture,null,new AbortController().signal,preview())
 const {scene,animations}=await new GLTFLoader().parseAsync(bytes,'')
 assert.deepEqual(animations.map(a=>a.name),['Video motion'])
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 const y=(name,i)=>scene.getObjectByName(name).getVertexPosition(i,new Vector3()).y
 const sample=time=>{
  mixer.setTime(time)
  scene.updateMatrixWorld(true)
  return [y('Studio_Arms',0),y('Studio_Shirt',1),y('Studio_Shirt',0)]
 }
 const start=sample(0),end=sample(.5)
 assert.ok(end[0]-start[0]>.9)
 assert.ok(end[1]-start[1]>.3)
 assert.ok(Math.abs(end[2]-start[2])<1e-5)
 await assert.rejects(studioMotion(studio,capture,null,AbortSignal.abort(),preview()),{name:'AbortError'})
})

test('portable facial fibers retain visible dyed guides and open into triangles',()=>{
 const dye=createHairDye()
 dye.set('#ff0000')
 const model=makeGroom('BeardFibers',{low:[.012,1.58,.11],size:[.02,.02,.02],strands:2,points:4,
  chunks:[{
   positions:new Uint16Array([0,0,0,0,0,0,0,3000,0,0,3000,0,0,0,0,0,0,0,0,5000,0,0,5000,0]),
   vectors:new Int8Array(Array(8).fill([0,127,0,90]).flat()),
   colors:new Uint8Array(Array(8).fill([120,100,85,65]).flat()),
   bindings:new Uint16Array([0,0,0,0,0,1023,0,1023,1,0,1,0,1,1023,1,1023]),
   indices:new Uint16Array([0,1,2,1,3,2,4,5,6,5,7,6]),motion:6
  }]},dye)
 model.children[0].material.uniforms.visibleGuides.value=1
 const {geometry}=studioFibers(model,{})
 assert.equal(geometry.index.count,6)
 const {position,color}=geometry.attributes
 assert.ok(position.array.every(Number.isFinite))
 assert.notEqual(position.getX(0),position.getX(1))
 assert.ok(color.getX(0)>0&&color.getY(0)===0)
})

test('flat Brandon walk twist weights fold into their anatomical joint, retaining bind scale',()=>{
 const root=new Group()
 const names=['spine',...Array.from({length:6},(_,i)=>'spine.00'+(i+1))]
 for(const side of ['L','R']){
  for(const name of ['shoulder','upper_arm','forearm','hand','thigh','shin','foot','toe']){
   names.push(name+'.'+side)
   if(['upper_arm','forearm','thigh','shin'].includes(name))names.push(name+'.'+side+'.001')
  }
 }
 const bones=names.map((name,i)=>{
  const b=new Bone()
  b.userData.name='DEF-'+name
  b.position.set(i*.03,.1*i,.012)
  root.add(b)
  return b
 })
 root.updateMatrixWorld(true)
 const mesh=new SkinnedMesh(new BufferGeometry(),new MeshStandardMaterial())
 mesh.geometry.setAttribute('position',new Float32BufferAttribute([.44,1.186,.075],3))
 mesh.geometry.setAttribute('skinWeight',new Float32BufferAttribute([.25,.75,0,0],4))
 mesh.geometry.setAttribute('skinIndex',new Uint16BufferAttribute([8,9,0,0],4))
 mesh.bind(new Skeleton(bones),new Matrix4())
 root.add(mesh)
 normalizeBrandonWalk(root)
 const {skinWeight,skinIndex}=mesh.geometry.attributes
 assert.equal(mesh.skeleton.bones[skinIndex.getX(0)].name,'LeftUpperArm')
 assert.equal(skinWeight.getX(0),1)
 assert.ok(mesh.getVertexPosition(0,new Vector3()).distanceTo(new Vector3(.44,1.186,.075))<1e-6)
})
