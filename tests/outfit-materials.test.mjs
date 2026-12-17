import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Texture } from 'three'
import { bindOutfitMaterials, applyOutfitColors } from '../src/outfitMaterials.js'
import { bindGarment, displayGarment } from '../src/garmentPreview.js'
import { setFootwear } from '../src/footwear.js'

const neutral = {position:[0,0,0], rotation:[0,0,0], scale:1}
const top = {kind:'Top', type:'glb', stage:3, name:'Jacket and shirt - Brandon.glb'}
const wrap = (...meshes) => new Group().add(new Group().add(...meshes))
const named = (object, name) => Object.assign(object, {name})
const dyed = (base, hex) => base.clone().multiply(new Color(hex))

test('separates jacket and shirt sharing a material without recoloring zipper or changing fabric', () => {
  const fabric = new MeshStandardMaterial({
    color:0xd9d7d6, map:new Texture(), normalMap:new Texture(), roughness:.74,
    transparent:true, opacity:.47,
  })
  const original = fabric.color.clone()
  const piece = name => named(new Mesh(new BoxGeometry(),fabric),name)
  const zipper = piece('jacket04_Zipper_0')
  const jacket = piece('primitive_0'), sleeve = piece('primitive_1')
  const shirt = piece('shirt01_Shirt_M_0')
  const group = wrap(zipper,named(new Group().add(jacket,sleeve),'jacket04_Layer_2_0'),shirt)
  bindOutfitMaterials(group,top)
  assert.notEqual(jacket.material,shirt.material)
  assert.equal(jacket.material,sleeve.material)
  const resolved = jacket.material
  const colors = {shirt:'#009875',jacket:'#cc7120'}
  for (let i=0;i<10;i++) applyOutfitColors(group, colors)
  assert.deepEqual(jacket.material.color,dyed(original,colors.jacket))
  assert.deepEqual(shirt.material.color,dyed(original,colors.shirt))
  assert.deepEqual(zipper.material.color,original)
  for (const key of ['map','normalMap','roughness','transparent','opacity'])
    assert.equal(resolved[key],fabric[key])
  applyOutfitColors(group,{jacket:'#123456'})
  assert.equal(jacket.material,resolved)
  assert.deepEqual(jacket.material.color,dyed(original,'#123456'))
  assert.deepEqual(shirt.material.color,original)
  applyOutfitColors(group)
  assert.deepEqual(jacket.material.color,original)
})

test('tints multi-material trousers while keeping the button material intact', () => {
  const pants = new MeshStandardMaterial({name:'Pants_M'})
  const button = new MeshStandardMaterial({name:'buttons'})
  const node = new Mesh(new BoxGeometry(),[pants,button])
  const group = wrap(node)
  bindOutfitMaterials(group,{kind:'Trousers',name:'Pants - Brandon.glb',stage:3,type:'glb'})
  applyOutfitColors(group,{pants:'#2c4862'})
  assert.equal(node.material[0],pants)
  assert.equal(node.material[1],button)
  assert.deepEqual(pants.color,new Color('#2c4862'))
  assert.deepEqual(button.color,new Color(0xffffff))
  applyOutfitColors(group,{pants:'invalid'})
  assert.deepEqual(pants.color,new Color(0xffffff))
})

test('the source shoe and the mirrored pair share tint and reset across placement modes', () => {
  const shoe = new Mesh(new BoxGeometry(.1,.1,.3),new MeshStandardMaterial())
  const group = wrap(shoe)
  bindOutfitMaterials(group,{kind:'Footwear',name:'Untsssho00215ed.glb',stage:3,type:'glb'})
  applyOutfitColors(group,{shoes:'#af1122'})
  setFootwear(group,neutral)
  const pair = group.children[1].children.map(foot => foot.children[0])
  for (const mesh of pair) assert.deepEqual(mesh.material.color,new Color('#af1122'))
  applyOutfitColors(group,{shoes:'#2c4e5d'})
  for (const mesh of pair) assert.deepEqual(mesh.material.color,new Color('#2c4e5d'))
  setFootwear(group,null)
  assert.deepEqual(shoe.material.color,new Color('#2c4e5d'))
  applyOutfitColors(group,{})
  setFootwear(group,neutral)
  for (const mesh of pair) assert.deepEqual(mesh.material.color,new Color(0xffffff))
})

test('fitted poses keep the source hierarchy color assignment after flattening', async () => {
  const geo = new BoxGeometry()
  geo.morphTargetsRelative = true
  geo.morphAttributes.position = ['Forma_T','Forma_Relaxed','Forma_Rest'].map(name =>
    named(geo.attributes.position.clone(),name))
  const layer = new Mesh(geo,new MeshStandardMaterial())
  const group = wrap(named(new Group().add(layer),'jacket04_Jacket_M_0'))
  bindOutfitMaterials(group,top)
  await bindGarment(group,'top',new AbortController().signal)
  applyOutfitColors(group,{jacket:'#824901',shirt:'#ae0fc2'})
  for (const pose of ['a','relaxed','t']) {
    displayGarment(group,pose,neutral)
    assert.deepEqual(group.children[1].material.color,new Color('#824901'))
  }
  applyOutfitColors(group)
  assert.deepEqual(group.children[1].material.color,new Color(0xffffff))
})
