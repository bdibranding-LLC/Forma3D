import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyChoices,bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {newAssembly,walkingProject} from '../src/generatedModel.js'

const bounds=mesh=>new Box3().setFromObject(mesh,true)

test('offline choices preserve old defaults and reject malformed options',()=>{
 const legacy=bodyModel()
 const current=bodyModel(bodyDefaults)
 for(const [i,mesh] of legacy.children.entries()){
  assert.equal(mesh.name,current.children[i].name)
  assert.deepEqual(mesh.geometry.attributes.position.array,current.children[i].geometry.attributes.position.array)
  assert.ok(mesh.material.color.equals(current.children[i].material.color))
 }
 for(const key of Object.keys(bodyChoices))
  assert.throws(()=>bodyModel({[key]:'toString'}),/style/)
 for(const key of ['hairColor','eyes','pants'])
  assert.throws(()=>bodyModel({[key]:'red'}),/color/)
})

test('head silhouettes differ while mouth landmarks stay aligned for speech',()=>{
 const widths=new Set()
 for(const head of Object.keys(bodyChoices.head)){
  const model=bodyModel({head}),p=model.getObjectByName('Head sculpt').geometry.attributes.position
  let jaw=0
  for(let i=0;i<p.count;i++)if(Math.abs(p.getY(i)-1.585)<.001)jaw=Math.max(jaw,p.getX(i))
  assert.ok(jaw>.04&&jaw<.08)
  widths.add(Math.round(jaw*1000))
  const lip=bounds(model.getObjectByName('Upper lip')).getSize(new Vector3())
  assert.ok(Math.abs(lip.x-.048)<1e-6)
 }
 assert.equal(widths.size,Object.keys(bodyChoices.head).length)
})

test('each haircut changes the actual head geometry, independent of hair color',()=>{
 const signatures=new Set()
 for(const hair of Object.keys(bodyChoices.hair)){
  const model=bodyModel({hair,hairColor:'#885522'})
  const parts=model.children.filter(o=>o.material.color.getHexString()==='885522')
  if(hair==='bald'){
   assert.equal(parts.length,0)
   continue
  }
  assert.ok(parts.length)
  const box=new Box3()
  for(const part of parts)box.union(bounds(part))
  signatures.add([...box.min,...box.max].map(n=>Math.round(n*1000)).join(','))
  assert.ok(box.max.y>=1.779&&box.max.y<1.9)
 }
 assert.equal(signatures.size,Object.keys(bodyChoices.hair).length-1)
})

test('outfit pieces follow their own limbs and never bind to the skull',()=>{
 for(const outfit of Object.keys(bodyChoices.outfit)){
  const settings={outfit,height:1.5,build:1.2,shoulders:.8,hair:'bald',pants:'#ffffff'}
  const body=bodyModel(settings),{root}=rigBody(body,settings)
  const mesh=root.getObjectByName('Body')
  const {position,skinIndex,skinWeight}=mesh.geometry.attributes
  const fabricBones=new Set()
  for(const {start,count,materialIndex} of mesh.geometry.groups){
   const material=mesh.material[materialIndex]
   assert.ok(material.color.toArray().every(c=>c>=0&&c<=1))
   if(!['Jersey','Ribbed edges','Raglan panels','Reflective tape','Knee panels','Seams'].includes(material.name))continue
   for(let k=start;k<start+count;k++){
    const i=mesh.geometry.index.getX(k)
    for(let j=0;j<4;j++)if(skinWeight.getComponent(i,j)>0)
     fabricBones.add(mesh.skeleton.bones[skinIndex.getComponent(i,j)].name)
   }
  }
  assert.ok(!fabricBones.has('Head'))
  for(const side of ['Left','Right']){
   assert.ok(fabricBones.has(side+'UpperArm')&&fabricBones.has(side+'UpperLeg'))
   assert.equal(fabricBones.has(side+'LowerArm'),['crew','jacket'].includes(outfit))
  }
  assert.equal(!!body.getObjectByName('Left cargo pocket'),outfit==='utility')
  assert.equal(!!body.getObjectByName('Standing collar'),outfit==='jacket')
  for(const attr of [position,mesh.geometry.attributes.normal,skinWeight])
   assert.ok(attr.array.every(Number.isFinite))
 }
})

test('offline appearance and materials survive project save and a GLB walk round trip',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {
   async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings={...bodyDefaults,head:'square',hair:'bun',outfit:'jacket',eyes:'#638374',hairColor:'#532d1c',pants:'#664b38'}
 const original=await new GLTFExporter().parseAsync(bodyModel(settings),{binary:true})
 const asset=data=>({key:crypto.randomUUID()+'.glb',size:data.byteLength})
 const project=newAssembly([],{provider:'local',stage:3,bodySettings:settings,asset:asset(original)})
 const saved=JSON.parse(JSON.stringify(project))
 const bytes=await walkingBody(original,saved.files[0].bodySettings)
 const walk=walkingProject([saved],saved,saved.files[0],asset(bytes))
 assert.deepEqual(walk.files[0].bodySettings,settings)
 const {scene,animations}=await new GLTFLoader().parseAsync(bytes,'')
 assert.equal(animations.length,1)
 const colors=new Set()
 scene.traverse(o=>{if(o.isSkinnedMesh)colors.add('#'+o.material.color.getHexString())})
 for(const key of ['shirt','skin','eyes','hairColor','pants'])assert.ok(colors.has(settings[key]),key)
})
