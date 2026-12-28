import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Vector3} from 'three'
import {sculptFor,faceSettings,validSculpt} from '../src/sculpt.js'
import {syncFaceHair} from '../src/eyeGroom.js'
import {toggleMustache} from '../src/facialHair.js'

function preview(){
 const entry={group:new Group()}
 return (sculpt={},options={})=>{
   const p={source:'brandon',relaxedLips:true,matchedLips:true,beard:'full',...options,sculpt}
   syncFaceHair(entry,sculptFor(p),p)
   return entry.eyeHair.meshes
 }
}
const pos=mesh=>mesh.geometry.attributes.position.array
function center(mesh,i){
 const p=mesh.geometry.attributes.position, v=new Vector3()
 for(let j=0;j<5;j++)v.add(new Vector3().fromBufferAttribute(p,i*5+j))
 return v.multiplyScalar(200)
}

test('lid roots move with spacing and stay fixed under length and density changes',()=>{
 const show=preview(),m=show()
 const root=center(m.upper,0),tip=center(m.upper,7),original=pos(m.upper).slice()
 show({lashLength:85,lashDensity:100,lashColor:'#433512'})
 assert.ok(center(m.upper,0).distanceTo(root)<.001)
 assert.ok(center(m.upper,7).distanceTo(root)>tip.distanceTo(root)*1.40)
 assert.equal(m.lower.material.color.getHexString(),'433512')
 show({eyeSpacing:100})
 assert.ok(Math.abs(Math.abs(root.x-center(m.upper,0).x)-3.5)<.002)
 show()
 assert.deepEqual(pos(m.upper),original)
})

test('brow hairs follow the forehead and all new hair layers can be hidden',()=>{
 const show=preview(),m=show()
 const original=pos(m.brows).slice()
 show({browHeight:65,browTilt:30,browThickness:-60})
 assert.notDeepEqual(pos(m.brows),original)
 show({browDensity:0,lashDensity:0},{beard:'shaved'})
 for(const mesh of Object.values(m))assert.equal(mesh.visible,false)
 show()
 assert.deepEqual(pos(m.brows),original)
})

test('mustache thickness selects the correct skin and never revives an absent mustache',()=>{
 const show=preview(),m=show({mustacheThickness:100})
 const count=m.mustache.userData.strandCount
 assert.ok(count>1000)
 const r=center(m.mustache,0),distance=()=>r.distanceTo(new Vector3().fromBufferAttribute(m.mustache.geometry.attributes.position,0).multiplyScalar(1000))
 const thick=distance()
 show({mustacheThickness:25})
 assert.equal(m.mustache.userData.strandCount,Math.round(.25*count))
 assert.ok(distance()<thick*.6)
 for(const [options,key] of [[{beardColor:'#feeada'},'mustacheBare'],[{matchedLips:false},'mustachePrevious'],[{beard:'stubble',relaxedLips:false},'mustacheBarePrevious']]){
   show({mustacheThickness:72},options)
   const on=Object.entries(m).filter(([k,v])=>k.startsWith('mustache')&&v.visible)
   assert.equal(on.length,1)
   assert.equal(on[0][0],key)
   assert.ok(pos(m[key]).every(Number.isFinite))
 }
 show({mustacheThickness:100},toggleMustache({beard:'full'},false))
 assert.equal(Object.entries(m).some(([k,v])=>k.startsWith('mustache')&&v.visible),false)
 show({mustacheThickness:0})
 assert.equal(m.mustache.visible,false)
 assert.equal(faceSettings({source:'brandon',sculpt:{mustacheThickness:0}}).sculpt.mustacheThickness,0)
 assert.equal(sculptFor({}).mustacheThickness,55)
 for(const bad of [-1,101,1.5,null,'85'])assert.equal(validSculpt({mustacheThickness:bad}),false)
})

test('bent face hair carries the bounds three.js would compute',()=>{
 const show=preview()
 for(const sculpt of [{},{headWidth:60,eyeOpening:-40,browHeight:80,lipWidth:50,neckLength:30}]){
  const meshes=show(sculpt)
  for(const mesh of Object.values(meshes)){
   const {boundingBox:box,boundingSphere:sphere}=mesh.geometry
   const bent={min:box.min.toArray(),max:box.max.toArray(),center:sphere.center.toArray(),radius:sphere.radius}
   mesh.geometry.computeBoundingBox()
   mesh.geometry.computeBoundingSphere()
   const {boundingBox:b,boundingSphere:s}=mesh.geometry
   assert.deepEqual(bent,{min:b.min.toArray(),max:b.max.toArray(),center:s.center.toArray(),radius:s.radius})
   assert.ok(bent.radius>0)
  }
 }
})
