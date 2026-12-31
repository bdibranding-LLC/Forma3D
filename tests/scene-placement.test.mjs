import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'
import {bottomY,constrainTransform,floorPoint,frameScene,pickInstance,place,pointerRay,readPlacement,visibleBounds} from '../src/scenePlacement.js'
import {validPlacement} from '../src/sceneModel.js'
import {createObjectPreview} from '../src/objectPreview.js'

const placement = {position:[4,2,-1], rotation:[0,0,90], scale:.5}
const rect = {left:100,top:50,width:800,height:600}

test('moving duplicate sources keeps child transforms and standardizes all gizmo scale handles', () => {
  const root = new THREE.Group()
  const child = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial())
  const pivot = new THREE.Group().add(child)
  root.add(pivot)
  const copy = root.clone()
  const preview = createObjectPreview(pivot)
  preview.update({position:[2,0,0], objectEdits:{spin:'z',pivot:[1,0,0]}})
  place(root,placement)
  assert.deepEqual(readPlacement(root), placement)
  assert.ok(child.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(4,3,-1))<1e-7)
  preview.animate(1500)
  assert.ok(child.getWorldPosition(new THREE.Vector3()).distanceTo(new THREE.Vector3(4.5,3.5,-1))<1e-7)
  assert.deepEqual(copy.position.toArray(), [0,0,0])
  for (const axis of ['X','Y','Z','XYZ']) {
    root.scale[axis[0].toLowerCase()] = 2.5
    constrainTransform(root,axis,placement)
    assert.deepEqual(root.scale.toArray(),[2.5,2.5,2.5])
    assert.ok(validPlacement(readPlacement(root)))
    place(root,placement)
  }
  root.position.x = -1e9
  root.scale.z = -2
  constrainTransform(root,'Z',placement)
  assert.equal(readPlacement(root).position[0], -10000)
  assert.equal(readPlacement(root).scale, .00001)
  root.scale.x = Infinity
  constrainTransform(root,'X',placement)
  assert.deepEqual(readPlacement(root),placement)
})

test('grounding uses the lowest rotated vertex and ignores hidden geometry', () => {
  const geometry = new THREE.BufferGeometry().setFromPoints([
    new THREE.Vector3(1,0,0), new THREE.Vector3(0,1,0), new THREE.Vector3(2,2,0),
  ])
  const root = new THREE.Group().add(new THREE.Mesh(geometry))
  const hidden = new THREE.Mesh(new THREE.BoxGeometry(100,100,100))
  hidden.visible = false
  root.add(hidden)
  place(root, {...placement,rotation:[0,0,45]})
  assert.equal(visibleBounds(root).min.y, 2)
  assert.ok(Math.abs(bottomY(root)-(2+.5*Math.SQRT1_2))<1e-7)
  const instanced = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial(), 2)
  instanced.setMatrixAt(1,new THREE.Matrix4().makeTranslation(0,-8,0))
  assert.equal(bottomY(instanced), -8)
})

test('initial framing applies an instance placement to a skinned mesh exactly once', () => {
  const geometry = new THREE.BoxGeometry(1,1,1)
  const count = geometry.attributes.position.count
  geometry.setAttribute('skinIndex',new THREE.Uint16BufferAttribute(new Uint16Array(count*4),4))
  const weights = new THREE.Float32BufferAttribute(new Float32Array(count*4),4)
  for (let i=0; i<count; ++i) weights.setX(i,1)
  geometry.setAttribute('skinWeight',weights)
  const mesh = new THREE.SkinnedMesh(geometry)
  const joint = new THREE.Bone()
  mesh.add(joint)
  mesh.bind(new THREE.Skeleton([joint]))
  const root = new THREE.Group().add(mesh)
  root.position.set(3,1,0)
  assert.deepEqual(visibleBounds(root).getCenter(new THREE.Vector3()).toArray(), [3,1,0])
  assert.equal(bottomY(root), .5)
})

test('all scene views frame visible content across aspect ratios, including directly overhead', () => {
  const bounds = new THREE.Box3(new THREE.Vector3(-1,-3,-4),new THREE.Vector3(4,6,12))
  for (const aspect of [.55,2]) {
    const camera = new THREE.PerspectiveCamera(35,aspect)
    const controls = new OrbitControls(camera)
    for (const view of ['Fit','Front','Three-quarter','Profile','Back','Top']) {
      frameScene(camera, controls, bounds, view)
      camera.updateMatrixWorld(true)
      for (let i=0; i<8; i++) {
        const corner = new THREE.Vector3(i&1 ? 4 : -1, i&2 ? 6 : -3, i&4 ? 12 : -4).project(camera)
        assert.ok(Math.abs(corner.x)<.85 && Math.abs(corner.y)<.85 && Math.abs(corner.z)<1)
      }
      if (view === 'Top') {
        const hit = floorPoint(pointerRay(camera,rect,500,350).ray)
        assert.ok(new THREE.Vector3(...hit).distanceTo(new THREE.Vector3(1.5,0,4)) < .00001)
      }
    }
  }
  assert.equal(floorPoint(new THREE.Ray(new THREE.Vector3(),new THREE.Vector3(0,0,-1))),null)
  assert.equal(floorPoint(new THREE.Ray(new THREE.Vector3(0,1,0),new THREE.Vector3(0,1,0))),null)
})

test('clicks use the closest visible mesh and clear selection on empty space', () => {
  const camera = new THREE.PerspectiveCamera(35,4/3)
  camera.position.z = 5
  const ray = pointerRay(camera,rect,500,350)
  const entries = new Map()
  for (const [id,z] of [['a',-1],['b',1],['c',3]]) {
    const root = new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial())
    root.position.z = z
    entries.set(id,{root})
  }
  assert.equal(pickInstance(ray,entries),'c')
  entries.get('c').root.visible = false
  assert.equal(pickInstance(ray,entries),'b')
  entries.get('b').root.material.visible = false
  assert.equal(pickInstance(ray,entries),'a')
  assert.equal(pickInstance(pointerRay(camera,rect,150,75),entries),null)
})

test('indexed ground height matches testing every terrain triangle',async()=>{
 const T=await import('three'),{groundHeight}=await import('../src/scenePlacement.js')
 const make=()=>{
  const g=new T.PlaneGeometry(30,26,90,80).rotateX(-Math.PI/2),p=g.attributes.position
  for(let i=0;i<p.count;i++)p.setY(i,Math.sin(p.getX(i)*.7)*1.4+Math.cos(p.getZ(i)*.5)*2.1)
  const mesh=new T.Mesh(g,new T.MeshBasicMaterial());mesh.userData.ground=true
  const root=new T.Group().add(mesh);root.position.set(1,.5,-2);root.updateMatrixWorld(true)
  return {mesh,entries:new Map([['land',{root,item:{project:{mode:'environment'}}}]])}
 }
 const fast=make(),plain=make(),ray=new T.Raycaster(new T.Vector3(),new T.Vector3(0,-1,0))
 let hits=0
 for(let i=0;i<200;i++){
  const x=Math.sin(i*12.9898)*17,z=Math.cos(i*78.233)*15
  ray.ray.origin.set(x,10001,z)
  const want=ray.intersectObject(plain.mesh)[0]?.point.y??0,got=groundHeight([x,0,z],fast.entries)
  assert.ok(Math.abs(got-want)<1e-6,`${got} ${want}`)
  if(want)hits++
 }
 assert.ok(fast.mesh.geometry.boundsTree&&hits>100)
 assert.equal(ray.firstHitOnly,undefined)
})
