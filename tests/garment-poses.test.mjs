import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bindGarment,displayGarment} from '../src/garmentPreview.js'

const names=['Forma_Relaxed','Forma_Rest','Forma_T']
const neutral={position:[0,0,0],rotation:[0,0,0],scale:1}
const vec=values=>new THREE.Float32BufferAttribute(values,3)
const coords=[0,0,0, 1,0,0, 0,1,0]
const deltas=[[0,0,1, 0,0,1, 0,0,1],[0,1,0, 0,1,0, 0,1,0],[1,0,0, 1,0,0, 1,0,0]]
const bind=group=>bindGarment(group,'top',new AbortController().signal)

function piece(pos=vec(coords)) {
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',pos)
  geometry.setAttribute('uv',new THREE.Float32BufferAttribute([0,0, 1,0, 0,1],2))
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=deltas.map((array,i)=>{
    const attr=vec(array)
    attr.name=names[i]
    return attr
  })
  return new THREE.Mesh(geometry,new THREE.MeshStandardMaterial())
}

function wrap(...meshes){
  return new THREE.Group().add(new THREE.Group().add(...meshes))
}

test('reads the glTF target names, applies deltas before transforms and refreshes normals',async()=>{
  // Build a self-contained, non-indexed glTF primitive, including arbitrary target order.
  const bytes=Buffer.from(new Float32Array([coords,...deltas].flat()).buffer)
  const asset={
    asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],
    nodes:[{mesh:0,translation:[.5,2,3],scale:[2,3,4]}],
    meshes:[{extras:{targetNames:names},primitives:[{attributes:{POSITION:0},
      targets:[1,2,3].map(POSITION=>({POSITION}))}]}],
    buffers:[{byteLength:bytes.length}],
    bufferViews:[0,1,2,3].map(i=>({buffer:0,byteOffset:i*36,byteLength:36})),
    accessors:[coords,...deltas].map((_,bufferView)=>({bufferView,componentType:5126,count:3,type:'VEC3',
      min:[0,0,0],max:[1,1,1]}))
  }
  const json=JSON.stringify(asset)
  const header=Buffer.from(json.padEnd(Math.ceil(json.length/4)*4))
  const length=28+header.length+bytes.length
  const words=(...values)=>Buffer.from(new Uint32Array(values).buffer)
  const glb=Buffer.concat([words(0x46546c67,2,length,header.length,0x4e4f534a),header,
    words(bytes.length,0x004e4942),bytes])
  const {scene}=await new GLTFLoader().parseAsync(glb.buffer.slice(glb.byteOffset,glb.byteOffset+length),'')
  const group=new THREE.Group().add(scene)
  await bind(group)
  assert.equal(scene.visible,false)
  const g=group.children[1].geometry
  for(const [pose,expected] of Object.entries({t:[2.5,2,3],relaxed:[.5,2,7],rest:[.5,5,3],a:[.5,2,3]})){
    displayGarment(group,pose,neutral)
    assert.deepEqual([...g.attributes.position.array.slice(0,3)],expected)
    assert.deepEqual(g.boundingBox.min.toArray(),expected)
    assert.equal(g.attributes.normal.getZ(0),1)
  }
  assert.deepEqual([...scene.children[0].geometry.attributes.position.array],coords)
})

test('preserves per-primitive poses, material, UVs, mirror winding and user adjustments',async()=>{
  const a=piece(), b=piece(a.geometry.attributes.position)
  a.scale.x=b.scale.x=-1
  b.geometry.morphAttributes.position[2].setX(0,4)
  const group=await bind(wrap(a,b))
  displayGarment(group,'t',{position:[1,2,3],scale:2,rotation:[0,0,90]})
  const [,first,second]=group.children
  assert.equal(first.geometry.attributes.position.getX(0),-1)
  assert.equal(second.geometry.attributes.position.getX(0),-4)
  assert.equal(first.geometry.attributes.normal.getZ(0),1)
  assert.equal(first.material,a.material)
  assert.equal(first.geometry.attributes.uv,a.geometry.attributes.uv)
  const pivot=new THREE.Vector3(0,1.25,.015)
  assert.ok(group.localToWorld(pivot.clone()).distanceTo(pivot.add(new THREE.Vector3(1,2,3)))<1e-6)
})

test('ordinary uploads, incomplete sets and foreign targets use the existing fitter',async t=>{
  let calls=0
  const prior=Object.getOwnPropertyDescriptor(globalThis,'Worker')
  t.after(()=>{if(prior)Object.defineProperty(globalThis,'Worker',prior);else delete globalThis.Worker})
  globalThis.Worker=class {
    postMessage({positions,slot}){
      calls++
      assert.equal(slot,'top')
      this.onmessage({data:{a:positions}})
    }
    terminate(){}
  }
  for(const bad of [null,{Forma_T:0},{Forma_Relaxed:0,Forma_Rest:1,Forma_T:2,Other:3}]){
    const mesh=piece()
    mesh.morphTargetDictionary=bad
    const group=await bind(wrap(piece(),mesh))
    displayGarment(group,'a',neutral)
    assert.equal(group.children.length,3)
  }
  assert.equal(calls,3)
})

test('rejects malformed authored geometry before hiding the original',async()=>{
  for(const invalid of [vec([0,0,0]),vec([NaN,...coords.slice(1)])]){
    const mesh=piece()
    mesh.geometry.morphAttributes.position[1]=invalid
    const group=wrap(mesh)
    await assert.rejects(bind(group),/Invalid Forma garment pose/)
    assert.equal(group.children[0].visible,true)
    assert.equal(group.children.length,1)
  }
})
