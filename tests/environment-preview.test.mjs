import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createEnvironment} from '../src/environmentGeometry.js'
import {environmentAssembly} from '../src/environmentPreview.js'

function meshes(root){
 const result=[]
 root.updateMatrixWorld(true)
 root.traverse(mesh=>{if(mesh.isMesh)result.push(mesh)})
 return result
}

for(const start of [
 {kind:'terrain',width:80,depth:80,seed:36,trees:120},
 {kind:'terrain',trees:0,rocks:false},
 {kind:'room',doorLeaf:true},
 {kind:'room',window:false,door:false}
]){
 test('live finish edits preserve meshes and match a fresh environment '+JSON.stringify(start),t=>{
  const view=environmentAssembly({invalidate(){}},()=>{})
  t.after(()=>view.dispose())
  const update=(environment,wire=false)=>view.update({project:{environment},wire})
  update(start)
  const initial=meshes(view.models).map(m=>m.geometry)
  const versions=initial.map(g=>g.attributes.color.version)
  update({...start,treeColor:'#000000'})
  meshes(view.models).forEach(({geometry:g,name},i)=>assert.equal(g.attributes.color.version,versions[i]+(name==='Firs'?1:0)))
  for(const [i,hex] of ['#FFFFFF','#000000','#34735B','#AA0022','#FFCC88'].entries()){
   const options={...start,treeColor:hex,groundColor:hex,floorColor:hex,wallColor:hex,
    trimColor:i%2?'#DA9F0E':'#88BBDD',doorAngle:i*22}
   update(options,i%2===1)
   const preview=meshes(view.models),expected=meshes(createEnvironment(options))
   assert.equal(preview.length,expected.length)
   preview.forEach((node,j)=>{
    const ref=expected[j]
    assert.equal(node.name,ref.name)
    assert.ok(node.geometry===initial[j])
    assert.equal(node.material.wireframe,i%2===1)
    assert.deepEqual(node.matrixWorld.elements,ref.matrixWorld.elements)
    assert.deepEqual(node.geometry.attributes.color.array,ref.geometry.attributes.color.array,node.name)
    ref.geometry.dispose()
    ref.material.dispose()
   })
  }
  let disposed=0
  for(const g of initial)g.addEventListener('dispose',()=>disposed++)
  update({...start,width:13})
  assert.equal(disposed,initial.length)
  const old=initial.map(g=>g.attributes.color.version)
  update({...start,width:13,treeColor:'#508160',floorColor:'#111111'})
  assert.deepEqual(initial.map(g=>g.attributes.color.version),old)
 })
}
