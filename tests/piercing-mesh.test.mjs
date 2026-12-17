import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import * as THREE from 'three'
import {readHeads} from './read-heads.mjs'
import {bodyFile} from '../src/poses.js'
import {applySculpt} from '../src/liveSculpt.js'
import {centered,newPiercing,validPiercing} from '../src/piercings.js'
import {buildPiercing,pickPiercing} from '../src/piercingMesh.js'

const V=THREE.Vector3
const expected={
  lobe:[81,1609,14],helix:[92,1648,-11],nostril:[15,1614,120],
  septum:[0,1607,124],brow:[45,1664,102],lip:[13,1579,112],navel:[0,1079,141]
}

function torso(pose){
  const bytes=readFileSync(new URL('../public'+bodyFile(pose),import.meta.url))
  const size=bytes.readUInt32LE(12),doc=JSON.parse(bytes.subarray(20,20+size))
  const part=doc.meshes[doc.nodes.find(n=>n.name==='Torso').mesh].primitives[0]
  function attr(id,n){
    const a=doc.accessors[id],v=doc.bufferViews[a.bufferView]
    const Type={5126:Float32Array,5125:Uint32Array,5123:Uint16Array}[a.componentType]
    return new THREE.BufferAttribute(new Type(bytes.buffer,bytes.byteOffset+28+size+(v.byteOffset||0)+(a.byteOffset||0),n*a.count).slice(),n)
  }
  const geo=new THREE.BufferGeometry()
  geo.setIndex(attr(part.indices,1))
  geo.setAttribute('position',attr(part.attributes.POSITION,3))
  geo.setAttribute('normal',attr(part.attributes.NORMAL,3))
  return new THREE.Mesh(geo)
}

function pair(site,style='stud'){
  return {...newPiercing(site,style),side:centered(site)?'center':'both'}
}

function surfacePoint(mesh,anchor){
  const {index,attributes}=mesh.geometry
  const point=new V()
  anchor.weights.forEach((w,i)=>point.addScaledVector(
    new V().fromBufferAttribute(attributes.position,index.getX(anchor.triangle*3+i)),w))
  return mesh.localToWorld(point)
}

test('all 18 head surfaces and three torso poses carry the same landmarks through live sculpt and reset',()=>{
  for(const pose of ['a','relaxed','t']){
    const body=torso(pose)
    for(const preset of ['previous','relaxed','matched']){
      const group=readHeads(pose,preset),entry={group}
      const inputs={earHeight:61,earSize:-51,lipWidth:100,lipHeight:28,craniumWidth:65,noseWidth:24,browHeight:50}
      for(const sculpt of [{},inputs,{}]){
        applySculpt(entry,{sculpt})
        for(const head of group.children){
          for(const [site,location] of Object.entries(expected)){
            const settings=pair(site,'import')
            const result=buildPiercing(settings,{head,body})
            assert.equal(result.children.length,centered(site)?1:2)
            for(const mount of result.children){
              const {anchor}=mount.userData
              const skin=site==='navel'?body:head
              const location3=new V(...location)
              if(anchor.side==='right')location3.x*=-1
              const displacement=mount.position.clone().multiplyScalar(1000).distanceTo(location3)
              assert.ok(displacement<(sculpt.earHeight?13:5),[pose,preset,head.name,site,anchor.side,displacement].join(' '))
              assert.ok(surfacePoint(skin,anchor).distanceTo(mount.position)<1e-8)
              assert.ok(Math.abs(mount.quaternion.length()-1)<1e-7)
              assert.equal(mount.children.length,0)
            }
          }
        }
      }
    }
  }
})

test('a surface pick round-trips, mirrors around the two actual ear lobes and ignores a forehead click',()=>{
  const head=readHeads('a','previous').children[0]
  head.parent.position.set(.4,.05,-.3)
  head.parent.rotation.y=.45
  const p=pair('lobe')
  const surfaces={head}
  const hit=buildPiercing({...p,y:3},surfaces).children[1]
  const n=new V(0,0,1).applyQuaternion(hit.quaternion)
  const ray=new THREE.Raycaster(hit.position.clone().addScaledVector(n,.025),n.negate())
  const patch=pickPiercing(p,surfaces,ray)
  assert.equal(patch.anchor.side,'right')
  assert.equal(patch.side,'both')
  assert.ok(validPiercing({...p,...patch}))
  const [left,right]=buildPiercing({...p,...patch},surfaces).children
  assert.ok(right.position.distanceTo(hit.position)<1e-6)
  assert.ok(Math.abs(right.position.y-left.position.y)<.001)
  assert.ok(left.position.y>1.660)
  assert.equal(pickPiercing({...p,side:'left'},surfaces,ray).side,'right')
  ray.set(head.localToWorld(new V(0,1.68,.2)),new V(0,0,-1).transformDirection(head.matrixWorld))
  assert.equal(pickPiercing(p,surfaces,ray),null)
})

test('offsets project to edited skin, clearance is in mm and spinning the piece leaves contact unchanged',()=>{
  const surfaces={head:readHeads('t','matched').children[1],body:torso('t')}
  for(const site of Object.keys(expected)){
    const p={...pair(site),x:1.7,y:2.4}
    const saved=structuredClone(p)
    const g=buildPiercing(p,surfaces)
    const raised=buildPiercing({...p,angle:90,clearance:2.3},surfaces)
    for(const [i,m] of g.children.entries()){
      const other=raised.children[i],anchor=m.userData.anchor
      assert.ok(validPiercing({...p,anchor}))
      assert.deepEqual(anchor,other.userData.anchor)
      assert.ok(m.position.distanceTo(surfacePoint(site==='navel'?surfaces.body:surfaces.head,anchor))<1e-7)
      const normal=new V(0,0,1).applyQuaternion(m.quaternion)
      assert.ok(other.position.distanceTo(m.position.clone().addScaledVector(normal,.0023))<1e-7)
      assert.ok(Math.abs(other.quaternion.angleTo(m.quaternion)-Math.PI/2)<1e-6)
    }
    assert.deepEqual(p,saved)
  }
})

test('each generated style has finite geometry and independently selectable stone and metal',()=>{
  const surfaces={head:readHeads('a','previous').children[0],body:torso('a')}
  for(const site of Object.keys(expected)){
    for(const style of ['stud','barbell','hoop']){
      for(const gem of [true,false]){
        const p={...pair(site,style),gem,metal:'#ac7e3c',stone:'#87aaa8',roughness:.42}
        const g=buildPiercing(p,surfaces)
        for(const m of g.children){
          assert.equal(m.children.filter(c=>c.name==='Stone').length,Number(gem))
          for(const part of m.children){
            assert.ok(part.geometry.attributes.position.array.every(Number.isFinite))
            assert.ok(part.geometry.attributes.normal.array.every(Number.isFinite))
            assert.equal(part.material.color.getHexString(),(part.name==='Stone'?p.stone:p.metal).slice(1))
            if(part.name!=='Stone')assert.equal(part.material.roughness,p.roughness)
          }
        }
      }
    }
  }
})

test('default hoop settings leave all crown facets clear of the wire, with the septum seated inside the nose',()=>{
  const surfaces={head:readHeads('a','previous').children[0],body:torso('a')}
  for(const site of Object.keys(expected)){
    const p=pair(site,'hoop')
    const result=buildPiercing(p,surfaces)
    for(const mount of result.children){
      const wire=mount.getObjectByName('Metal'),stone=mount.getObjectByName('Stone')
      if(site==='septum'){
        const depth=p.size*.0005-wire.position.length()
        assert.ok(depth>p.gauge*.0005&&depth<.002)
      }
      const pos=stone.geometry.attributes.position
      const outward=new V(0,0,1).transformDirection(stone.matrixWorld)
      const ray=new THREE.Raycaster(new V(),outward.clone().negate(),0,.04)
      for(let i=0;i<pos.count;i++){
        if(pos.getZ(i)<0)continue
        ray.ray.origin.fromBufferAttribute(pos,i).applyMatrix4(stone.matrixWorld).addScaledVector(outward,.04)
        assert.equal(ray.intersectObject(wire,false).length,0,mount.name)
      }
    }
  }
})
