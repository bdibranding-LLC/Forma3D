import test from 'node:test'
import assert from 'node:assert/strict'
import * as THREE from 'three'
import {necklaceDefaults as defaults} from '../src/wardrobe.js'
import {applyNecklaceFinish,buildNecklace,describeNecklace,fitPendant,pendantTransform} from '../src/necklaceMesh.js'

// A sloping chest plane with a known distance along the solver's diagonal.
function chest(q){
  const panel=new THREE.Mesh(new THREE.PlaneGeometry(.26,.38))
  panel.rotation.x=-Math.PI/4
  panel.position.set(0,1.52+q/2-.135,q/2+.135)
  panel.updateMatrixWorld(true)
  return panel
}

test('measures closed chain length and preserves attachment when sliding the pendant',()=>{
  const surfaces={shirt:[chest(.03)]}
  for(const position of [-30,0,30]){
    let y=Infinity
    for(const length of [58,65,75]){
      const result=describeNecklace({...defaults,length,position},surfaces)
      assert.equal(result.warning,'')
      const points=result.points.map(p=>new THREE.Vector3(...p))
      const actual=points.reduce((sum,p,i)=>sum+p.distanceTo(points[(i+1)%points.length]),0)
      assert.ok(Math.abs(length/100-actual)<.00025)
      assert.ok(Math.abs(result.bail[0]-position*.001)<1e-6)
      assert.ok(result.bail[1]<y)
      y=result.bail[1]
      assert.ok(result.points.some(p=>p.every((v,i)=>v===result.bail[i])))
      assert.ok(result.points.some(([,y,z])=>y>1.52&&z<-.06))
    }
  }
  const short=describeNecklace({...defaults,length:42},surfaces)
  assert.match(short.warning,/shortest fit/)
  assert.equal(short.length,short.minimumLength)
  assert.ok(short.length>.42)
})

test('follows the centred neck at both sides while keeping the original nape offset',()=>{
  for(const width of [2,4,8]){
    const {points}=describeNecklace({...defaults,width})
    const sides=points.filter(([,y,z])=>y>1.52&&Math.abs(z)<1e-7)
    assert.equal(sides.length,2)
    assert.ok(sides[0][0]>.069)
    assert.ok(Math.abs(sides[0][0]+sides[1][0])<1e-7)
    const nape=points.reduce((a,b)=>a[2]<b[2]?a:b)
    assert.ok(Math.abs(nape[0]+.005)<1e-7)
  }
})

test('samples the selected contact layer and refreshes transformed and re-posed surfaces',()=>{
  const surfaces={shirt:[chest(.03)],jacket:[chest(.05)],skin:[chest(.01)]}
  function gap(surface='shirt',clearance=2){
    const {bail:[,y,z]}=describeNecklace({...defaults,surface,clearance},surfaces)
    return y+z-1.52
  }
  const initial=gap()
  assert.ok(gap('skin')<initial-.018)
  assert.ok(gap('jacket')>initial+.018)
  assert.ok(Math.abs(gap('shirt',10)-initial-.008*Math.SQRT2)<1e-5)
  const [panel]=surfaces.shirt
  panel.position.z+=.015
  panel.updateMatrixWorld(true)
  assert.ok(Math.abs(gap()-initial-.015)<1e-5)
  panel.geometry.translate(0,0,.01)
  assert.ok(Math.abs(gap()-initial-.015-.01*Math.SQRT2)<1e-5)
})

test('each link is a separate indexed island, and stone and metal edits reuse the geometry',()=>{
  const group=buildNecklace({...defaults,length:75,width:2})
  assert.deepEqual(group.children.map(c=>c.name),['Chain','Bail','Bezel','Stone'])
  const [chain,bail,bezel,stone]=group.children,geometry=chain.geometry
  const starts=group.userData.linkStarts
  assert.equal(starts[0],0)
  assert.equal(starts.length%2,0)
  const count=geometry.attributes.position.count
  assert.equal(count,starts.length*starts[1])
  assert.ok(starts.length>300)
  for(let i=0;i<geometry.index.count;i+=3){
    const [a,b,c]=geometry.index.array.subarray(i,i+3)
    assert.ok(Math.max(a,b,c)<count)
    assert.equal(Math.floor(a/starts[1]),Math.floor(b/starts[1]))
    assert.equal(Math.floor(a/starts[1]),Math.floor(c/starts[1]))
  }
  applyNecklaceFinish(group,{...defaults,bezel:'#8899aa',stone:'#224411',metal:'#bbaa33',roughness:.42})
  assert.equal(chain.geometry,geometry)
  assert.equal(chain.material.color.getHex(),0xbbaa33)
  assert.equal(chain.material.roughness,.42)
  assert.equal(bail.material.color.getHex(),0x8899aa)
  assert.equal(bezel.material.color.getHex(),0x8899aa)
  assert.equal(stone.material.color.getHex(),0x224411)
})

test('generated shapes use finite world-space vertices and a hidden pendant leaves only links',()=>{
  for(const shape of ['disc','oval','bar']){
    const n={...defaults,shape,width:8,size:34,clearance:0,length:42}
    const group=buildNecklace(n)
    for(const mesh of group.children){
      assert.ok(mesh.geometry.attributes.position.array.every(Number.isFinite))
      assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite))
      assert.ok(mesh.matrix.equals(new THREE.Matrix4()))
    }
    const plain=buildNecklace({...n,pendant:false})
    assert.deepEqual(plain.children.map(m=>m.name),['Chain'])
  }
})

test('the imported loop lands on the bail with identical preview and Blender transforms',()=>{
  const n={...defaults,shape:'import',loopX:25,loopY:20,turn:-60}
  const group=buildNecklace(n)
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(2,5,1))
  mesh.position.set(1,2.5,0)
  const wrapper=new THREE.Group().add(mesh)
  const matrix=pendantTransform(group,[0,0,-.5],[2,5,.5])
  const pivot=new THREE.Vector3(1.5,4,0)
  assert.ok(pivot.applyMatrix4(matrix).distanceTo(group.userData.mount)<1e-9)
  const geometry=mesh.geometry,material=mesh.material,color=material.color.clone()
  for(let i=0;i<2;i++){
    fitPendant(group,wrapper)
    assert.equal(wrapper.parent,group)
    assert.equal(mesh.geometry,geometry)
    assert.ok(wrapper.matrix.elements.every((v,j)=>Math.abs(v-matrix.elements[j])<1e-9))
    assert.ok(Math.abs(wrapper.scale.y*5-.018)<1e-9)
  }
  applyNecklaceFinish(group,n)
  assert.equal(mesh.material,material)
  assert.ok(mesh.material.color.equals(color))
  assert.throws(()=>pendantTransform(group,[1,1,1],[2,1,2]),/measurable height/)
})
