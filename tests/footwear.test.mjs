import {test} from 'node:test'
import assert from 'node:assert/strict'
import {Box3,BoxGeometry,Group,Mesh,SkinnedMesh,Vector3} from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'
import {setFootwear} from '../src/footwear.js'

const neutral = {position:[0,0,0], rotation:[0,0,0], scale:1}
const close = (a,b) => assert.ok(Math.abs(a-b)<1e-5, a+' vs '+b)
function shoes() {
  const group = new Group(), source = new Group()
  for (const side of [-1,1]) {
    const shoe = new Mesh(new BoxGeometry(.12,.16,.31).translate(side*.159,-.92,.044))
    shoe.position.set(side*6,4,-1)
    shoe.rotation.x=1.6*side
    source.add(shoe)
  }
  group.add(source)
  return group
}
function checkPair(group, adjustment=neutral){
  group.updateMatrixWorld(true)
  const [source,pair]=group.children
  assert.equal(source.visible,false)
  assert.equal(pair.children.length,2)
  pair.children.forEach((foot,i)=>{
    const sign=i?-1:1
    const b=new Box3().setFromObject(foot)
    const c=b.getCenter(new Vector3()),size=b.getSize(new Vector3())
    close(b.min.y,.000216+adjustment.position[1])
    close(c.x,sign*(.1844+.002605*adjustment.scale)+adjustment.position[0])
    close(c.z,.001+.09246*adjustment.scale+adjustment.position[2])
    close(size.z,.331211*adjustment.scale)
    close(size.y,.16/.31*size.z)
  })
}
test('display transforms do not pull a local shoe pair off the feet',()=>{
  const group=shoes(), saved=group.children[0].children[0].position.clone()
  setFootwear(group,neutral)
  checkPair(group)
  const change={...neutral,scale:.95,position:[.01,.002,-.03]}
  setFootwear(group,change)
  checkPair(group,change)
  setFootwear(group,neutral)
  checkPair(group)
  assert.equal(group.children.length,2)
  setFootwear(group,null)
  assert.ok(group.children[0].visible && !group.children[1].visible)
  assert.deepEqual(group.children[0].children[0].position,saved)
})
test('joined pairs split at the center and a single shoe gets mirrored',()=>{
  for(const joined of [true,false]){
    const group=shoes(), source=group.children[0]
    const pieces=source.children.map(shoe=>shoe.geometry)
    source.clear().add(new Mesh(joined?mergeGeometries(pieces):pieces[1]))
    setFootwear(group,neutral)
    checkPair(group)
    const [left,right]=group.children[1].children
    assert.equal(left.children[0].matrix.determinant()>0,true)
    assert.equal(right.children[0].matrix.determinant()>0,joined)
  }
})
test('rigged imports stay available for manual placement',()=>{
  const group=new Group().add(new Group().add(new SkinnedMesh(new BoxGeometry())))
  assert.throws(()=>setFootwear(group,neutral),/manual/)
  assert.equal(group.children.length,1)
  assert.equal(group.children[0].visible,true)
})
