import test from 'node:test'
import assert from 'node:assert/strict'
import {Color,DoubleSide,Raycaster,Vector3} from 'three'
import {normalizeEnvironment} from '../src/environmentSettings.js'
import {createEnvironment} from '../src/environmentGeometry.js'
import {environmentProject,validEnvironment} from '../src/environmentModel.js'
import {portableBlob,portableContent,previewPortable} from '../src/portableProject.js'

const grove=[[473,425],[531,390],[431,356],[486,309],[522,256],[446,216],[462,532],[530,546]]
const recipe=normalizeEnvironment({kind:'terrain',filmSet:true,canopy:true,seed:41,trees:26,grove,
 width:16,depth:16,relief:2.1,rocks:false,groundColor:'#556735',treeColor:'#456837'})

test('broadleaf trees are optional on film terrain and persist in a portable project',async()=>{
 assert.equal(recipe.canopy,true)
 assert(validEnvironment(recipe))
 for(const other of [{kind:'room'},{filmSet:false},{canopy:'true'},{canopy:false}]){
  assert(!Object.hasOwn(normalizeEnvironment({...recipe,...other}),'canopy'))
 }
 const project=environmentProject('Grove','terrain')
 project.environment=recipe
 const saved=await portableBlob(portableContent(project))
 assert.deepEqual((await previewPortable(saved)).project.environment,recipe)
 const normal=createEnvironment({...recipe,canopy:false,trees:2,grove:[]})
 assert(normal.getObjectByName('Firs'))
 assert(!normal.getObjectByName('Canopy'))
})

test('curved leaves and bark share two batches with bounded geometry and editable colors',()=>{
 const palette=new Map(),root=createEnvironment(recipe,palette)
 const trees=root.children.filter(m=>m.userData.role==='Trees')
 assert.deepEqual(trees.map(m=>m.name),['Bark','Canopy'])
 assert(trees.reduce((n,m)=>n+m.geometry.index.count/3,0)<150000)
 for(const m of trees){
  const {position,normal,color}=m.geometry.attributes
  assert(position.array.every(Number.isFinite))
  assert(color.array.every(c=>c>=0&&c<=1))
  assert(m.geometry.index.array.every(i=>i<position.count))
  for(let i=0;i<normal.count;i++){
   assert(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5)
  }
 }
 const leaves=trees[1],{uv,position,color}=leaves.geometry.attributes
 assert.equal(leaves.material.side,DoubleSide)
 assert.equal(uv.count,position.count)
 assert(uv.array.every(v=>v>=0&&v<=1))
 assert(uv.array.some(v=>v>.5))
 const old=color.array.slice(),treeColor='#8FAC3A'
 for(const update of palette.get('treeColor'))update(new Color(treeColor))
 assert(!old.every((v,i)=>v===color.array[i]))
 const fresh=createEnvironment({...recipe,treeColor}).getObjectByName('Canopy').geometry.attributes
 assert.deepEqual(fresh.position.array,position.array)
 assert.deepEqual(fresh.color.array,color.array)
})

test('the middle of the grove stays open from both sides at portrait height',()=>{
 const trees=createEnvironment(recipe).children.filter(m=>m.userData.role==='Trees')
 for(const pos of [[.165,1.581,1.62],[-.69,1.595,1.37],[-.27,1.75,1.79],[.72,1.69,1.43]]){
  const start=new Vector3(...pos)
  for(const x of [-.09,0,.09]){
   const axis=new Vector3(x,pos[1]-.04,.09).sub(start)
   const distance=axis.length()
   const ray=new Raycaster(start,axis.normalize(),0,distance)
   assert.equal(ray.intersectObjects(trees).length,0)
  }
 }
})
