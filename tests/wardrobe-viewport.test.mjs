import test from 'node:test'
import assert from 'node:assert/strict'
import { BoxGeometry, Color, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three'
import { bindGarment, displayGarment } from '../src/garmentPreview.js'
import { bindOutfitMaterials, applyOutfitColors, applyOutfitVisibility, collectTopSurfaces } from '../src/outfitMaterials.js'

const top = {kind:'Top', name:'Jacket and shirt - Brandon.glb'}
const named = (node,name) => Object.assign(node,{name})
const grouped = (...meshes) => new Group().add(new Group().add(...meshes))
const collect = group => {
  const surfaces = {shirt:[],jacket:[]}
  collectTopSurfaces(group,surfaces)
  return surfaces
}

test('the fitted shirt, jacket and undyed hardware retain independent ownership through every pose', async () => {
  const fabric = new MeshStandardMaterial()
  function part(name) {
    const geometry = new BoxGeometry(.1,.2,.3)
    geometry.morphTargetsRelative = true
    geometry.morphAttributes.position = ['Forma_T','Forma_Relaxed','Forma_Rest'].map((name,i) => {
      const attr = named(geometry.attributes.position.clone(),name)
      for (let k=0;k<attr.count;k++) attr.setXYZ(k,0,(i+1)*.1,0)
      return attr
    })
    return named(new Mesh(geometry,fabric),name)
  }
  const sourceShirt = part('shirt01_Shirt_M_0')
  const hoodie = named(new Group().add(part('primitive_0')), 'Jacket_Fleece')
  const group = grouped(sourceShirt,hoodie,part('Zipper_Teeth'),part('Jacket_Drawcord'))
  bindOutfitMaterials(group,top)
  await bindGarment(group,'top',new AbortController().signal)
  const [source,shirt,shell,zipper,cord] = group.children
  const fit = {position:[0,1.3,0],rotation:[0,0,0],scale:1}
  for (const [pose,dy] of [['a',0],['relaxed',.2],['t',.1],['a',0]]) {
    displayGarment(group,pose,fit)
    applyOutfitVisibility(group,['jacket'])
    applyOutfitColors(group,{shirt:'#111111',jacket:'#002299'})
    assert.deepEqual(collect(group),{shirt:[shirt],jacket:[]})
    assert.equal(source.visible,false)
    assert.equal(shirt.material.visible,true)
    assert.equal(zipper.material.visible,false)
    assert.equal(cord.material.visible,false)
    assert.equal(shell.material.visible,false)
    assert.ok(Math.abs(shirt.geometry.attributes.position.getY(0)-.1-dy)<1e-6)
    assert.ok(Math.abs(new Vector3().setFromMatrixPosition(shirt.matrixWorld).y-1.3)<1e-6)
    applyOutfitVisibility(group,['shirt'])
    assert.deepEqual(collect(group),{shirt:[],jacket:[shell,zipper,cord]})
    assert.deepEqual(shell.material.color,new Color('#002299'))
    assert.deepEqual(zipper.material.color,new Color('#ffffff'))
    applyOutfitVisibility(group)
    assert.deepEqual(collect(group),{shirt:[shirt],jacket:[shell,zipper,cord]})
    assert.deepEqual(shirt.material.color,new Color('#111111'))
  }
  assert.equal(sourceShirt.geometry.attributes.position.version,0)
})

test('manual placements respect mixed material slots and mesh children without mutating inputs', () => {
  const jacket = new MeshStandardMaterial({name:'Jacket_Hood'})
  const trim = new MeshStandardMaterial({name:'Zipper_Track'})
  const shirt = new MeshStandardMaterial({name:'Tee'})
  const child = named(new Mesh(new BoxGeometry(),shirt),'shirt')
  const parent = new Mesh(new BoxGeometry(),[jacket,trim,shirt])
  const group = grouped(parent.add(child))
  bindOutfitMaterials(group,top)
  const hidden = Object.freeze(['jacket'])
  applyOutfitVisibility(group,hidden)
  assert.deepEqual(parent.material.map(m=>m.visible),[false,false,true])
  assert.equal(child.visible,true)
  assert.equal(parent.visible,true)
  const shirtOnly = collect(group)
  assert.equal(shirtOnly.jacket.length,0)
  assert.equal(shirtOnly.shirt[0].geometry.index.count,6)
  assert.equal(shirtOnly.shirt[0].geometry.attributes.position,parent.geometry.attributes.position)
  assert.equal(shirtOnly.shirt[1],child)
  applyOutfitVisibility(group,[])
  assert.ok(parent.material.every(m=>m.visible))
  const all = collect(group)
  assert.equal(all.shirt[0],shirtOnly.shirt[0])
  assert.equal(all.jacket[0].geometry.index.count,12)
  assert.equal(parent.geometry.index.count,36)
  assert.deepEqual(hidden,['jacket'])
})

test('a hidden top layer never makes an originally invisible material visible', () => {
  const material = new MeshStandardMaterial({name:'Jacket_Rib',visible:false})
  const group = grouped(new Mesh(new BoxGeometry(),material))
  bindOutfitMaterials(group,top)
  applyOutfitVisibility(group,['jacket'])
  applyOutfitVisibility(group)
  assert.equal(material.visible,false)
  assert.deepEqual(collect(group),{shirt:[],jacket:[]})
})

test('only the authored hoodie pair gets reversible shirt-only ease, without moving the front or UVs', async () => {
  const shirtName='shirt01_Shirt_M_0'
  function authored(name) {
    const geometry=new BoxGeometry(.3,.44,.26)
    geometry.translate(0,1.25,.015)
    geometry.attributes.position.setXYZ(0,0,1.48,.08)
    geometry.morphTargetsRelative=true
    geometry.morphAttributes.position=['Forma_T','Forma_Relaxed','Forma_Rest'].map(name=>{
      const delta=geometry.attributes.position.clone()
      delta.array.fill(0)
      return named(delta,name)
    })
    return named(new Mesh(geometry,new MeshStandardMaterial()),name)
  }
  const fit={position:[0,0,0],rotation:[0,0,0],scale:1}
  for (const jacket of ['Jacket_Fleece','UnrelatedTop']) {
    const source=authored(shirtName)
    const group=grouped(source,authored(jacket))
    const original=source.geometry.attributes.position.array.slice()
    await bindGarment(group,'top',new AbortController().signal)
    const {position,uv}=group.children[1].geometry.attributes
    for(const pose of ['a','t','relaxed','rest']) {
      displayGarment(group,pose,fit)
      assert.deepEqual(position.array,original)
      displayGarment(group,pose,fit,['jacket'])
      if (jacket==='Jacket_Fleece') assert.notDeepEqual(position.array,original)
      else assert.deepEqual(position.array,original)
      assert.deepEqual(position.array.slice(0,3),original.slice(0,3))
      assert.equal(uv,source.geometry.attributes.uv)
      displayGarment(group,pose,fit)
      assert.deepEqual(position.array,original)
      assert.deepEqual(source.geometry.attributes.position.array,original)
    }
  }
})
