import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,BoxGeometry,Group,Mesh,MeshStandardMaterial} from 'three'
import {copyBounds,copyCount,maxCopies,modifierCopies,newModifier,modifierTypes,validModifiers} from '../src/modifiers.js'
import {createObjectPreview} from '../src/objectPreview.js'

// A box from x 0..2, y 0..1, z -1..1.
const box={min:[0,0,-1],max:[2,1,1]}
const close=(a,b)=>assert.ok(a.every((n,i)=>Math.abs(n-b[i])<1e-9),a+' vs '+b)

test('every new modifier is valid and an empty stack leaves the model alone',()=>{
 for(const type of modifierTypes)assert.ok(validModifiers([newModifier(type)]),type)
 assert.deepEqual(modifierCopies([],box),[{scale:[1,1,1],offset:[0,0,0]}])
 assert.deepEqual(modifierCopies(undefined,box),[{scale:[1,1,1],offset:[0,0,0]}])
})

test('a pattern places copies edge to edge plus the gap',()=>{
 const copies=modifierCopies([{type:'pattern',axis:'x',count:3,gap:.5}],box)
 assert.deepEqual(copies.map(c=>c.offset[0]),[0,2.5,5])
 close(copyBounds(copies,box).max,[7,1,1])
})

test('a mirror reflects across the chosen edge and can replace the original',()=>{
 const both=modifierCopies([{type:'mirror',axis:'x',at:'min',keep:true}],box)
 assert.equal(both.length,2)
 assert.deepEqual(both[1],{scale:[-1,1,1],offset:[0,0,0]})
 close(copyBounds(both,box).min,[-2,0,-1])
 const flipped=modifierCopies([{type:'mirror',axis:'x',at:'center',keep:false}],box)
 assert.equal(flipped.length,1)
 close(copyBounds(flipped,box).min,[0,0,-1])
 close(copyBounds(flipped,box).max,[2,1,1])
})

test('order matters: stretching before a pattern spaces the copies wider',()=>{
 const stretch={type:'stretch',size:[2,1,1]},pattern={type:'pattern',axis:'x',count:2,gap:0}
 const first=copyBounds(modifierCopies([stretch,pattern],box),box)
 const last=copyBounds(modifierCopies([pattern,stretch],box),box)
 close(first.max,[8,1,1])
 close(last.max,[8,1,1])
 const gap={...pattern,gap:1}
 close(copyBounds(modifierCopies([stretch,gap],box),box).max,[9,1,1])
 close(copyBounds(modifierCopies([gap,stretch],box),box).max,[10,1,1])
})

test('align moves the whole result, and a step that is off is skipped',()=>{
 const stack=[{type:'pattern',axis:'x',count:2,gap:0},{type:'align',x:'center',y:'max'}]
 const area=copyBounds(modifierCopies(stack,box),box)
 close(area.min,[-2,-1,-1])
 close(area.max,[2,0,1])
 assert.equal(modifierCopies([{...stack[0],off:true}],box).length,1)
 assert.equal(copyCount([{...stack[0],off:true}]),1)
})

test('bad stacks are refused',()=>{
 const pattern={type:'pattern',axis:'x',count:32,gap:0}
 assert.equal(copyCount([pattern,pattern]),1024)
 assert.ok(copyCount([pattern,pattern])>maxCopies)
 for(const bad of [[],[pattern,pattern],[{type:'twist'}],[{type:'stretch',size:[0,1,1]}],[{type:'align'}],
  [{type:'pattern',axis:'x',count:1.5,gap:0}],[{type:'mirror',axis:'w',at:'min',keep:true}],[{type:'stretch',size:[1,1,1],extra:1}],
  Array(9).fill({type:'stretch',size:[1,1,1]}),'stretch',null])assert.equal(validModifiers(bad),false,JSON.stringify(bad))
})

test('the preview draws one model per copy and removes them again',()=>{
 const group=new Group()
 const mesh=new Mesh(new BoxGeometry(2,1,2).translate(1,.5,0),new MeshStandardMaterial())
 group.add(mesh)
 const preview=createObjectPreview(group)
 const count=()=>{let n=0;group.traverse(node=>{if(node.isMesh)n++});return n}
 const part={position:[0,0,0],rotation:[0,0,0],scale:1}
 preview.update(part)
 assert.equal(count(),1)
 const modifiers=[{type:'pattern',axis:'x',count:3,gap:0},{type:'mirror',axis:'z',at:'max',keep:true}]
 preview.update({...part,objectEdits:{modifiers}})
 assert.equal(count(),6)
 assert.equal(preview.copies(),6)
 group.updateMatrixWorld(true)
 const area=new Box3().setFromObject(group)
 close(area.min.toArray(),[0,0,-1])
 close(area.max.toArray(),[6,1,3])
 let shared=0
 group.traverse(node=>{if(node.isMesh&&node.geometry===mesh.geometry)shared++})
 assert.equal(shared,6)
 preview.update({...part,objectEdits:{modifiers:[modifiers[0]]}})
 assert.equal(count(),3)
 preview.update(part)
 assert.equal(count(),1)
 preview.dispose()
})

test('the exported GLB holds every copy, and mirrored copies keep their front faces',async()=>{
 const {OBJLoader}=await import('three/addons/loaders/OBJLoader.js')
 const {GLTFLoader}=await import('three/addons/loaders/GLTFLoader.js')
 const {exportObjectGLB}=await import('../src/objectExport.js')
 const {objectProject}=await import('../src/objectModel.js')
 const {Triangle,Vector3}=await import('three')
 const had=globalThis.FileReader
 globalThis.FileReader??=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 try{
  const modifiers=[{type:'pattern',axis:'x',count:2,gap:1},{type:'mirror',axis:'x',at:'min',keep:true}]
  const file={name:'Tile.obj',kind:'Prop',key:crypto.randomUUID()+'.obj',type:'obj',enabled:true,objectEdits:{modifiers}}
  const models={loadModel:()=>new Group().add(new OBJLoader().parse('v 0 0 0\nv 1 0 0\nv 0 1 0\nf 1 2 3')),disposeModel(){}}
  const bytes=await exportObjectGLB({...objectProject('Demo'),files:[file]},{},models)
  const {scene}=await new GLTFLoader().parseAsync(bytes.buffer,'')
  scene.updateMatrixWorld(true)
  const meshes=[]
  scene.traverse(node=>{if(node.isMesh)meshes.push(node)})
  assert.equal(meshes.length,4)
  const area=new Box3().setFromObject(scene)
  close(area.min.toArray(),[-3,0,0])
  close(area.max.toArray(),[3,1,0])
  for(const mesh of meshes){
   const g=mesh.geometry,pt=i=>new Vector3().fromBufferAttribute(g.attributes.position,g.index?g.index.getX(i):i).applyMatrix4(mesh.matrixWorld)
   const normal=new Triangle(pt(0),pt(1),pt(2)).getNormal(new Vector3())
   assert.ok(normal.z*Math.sign(mesh.matrixWorld.determinant())>.99,'a copy faces backwards')
  }
 }finally{if(!had)delete globalThis.FileReader}
})
