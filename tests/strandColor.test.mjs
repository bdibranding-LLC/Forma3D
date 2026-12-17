import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { Color, Mesh, MeshStandardMaterial, ShaderLib } from 'three'
import { createHairDye } from '../src/strandColor.js'

function bind(dye, key, name) {
  const mesh = new Mesh(undefined, new MeshStandardMaterial({vertexColors:true}))
  mesh.name = name
  const original = mesh.material.onBeforeCompile
  dye.attach(key, mesh)
  if (original === mesh.material.onBeforeCompile) return null
  const shader = {uniforms:{},fragmentShader:ShaderLib.standard.fragmentShader}
  mesh.material.onBeforeCompile(shader)
  return shader
}

test('[library] only trusted studio hair meshes and catalog grooms get a dye shader', () => {
  const dye = createHairDye()
  const data = readFileSync(new URL('../public/studio/brandon.glb', import.meta.url))
  const gltf = JSON.parse(data.subarray(20,20+data.readUInt32LE(12)))
  const matched = []
  for (const node of gltf.nodes) {
    const shader = bind(dye, 'brandon', node.name)
    if (shader) {
      matched.push(node.name)
      const primitive = gltf.meshes[node.mesh].primitives[0]
      assert.ok(primitive.attributes.COLOR_0 !== undefined)
      assert.equal(shader.uniforms.fiberBase.value, node.name === 'Hair_4' ? .013 : .033)
    }
    assert.equal(bind(dye, 'custom.glb', node.name),null)
  }
  assert.deepEqual(matched,['Hair_1','Hair_2','Hair_3','Hair_4'])
  const {styles} = JSON.parse(readFileSync(new URL('../public/hair/forma-tags.json', import.meta.url)))
  for (const style of styles) {
    const key = 'hair:'+style.root
    assert.equal(bind(dye,key,key).uniforms.fiberBase.value,.038)
  }
  assert.equal(bind(dye,'custom.glb','hair:'+styles[0].root),null)
  assert.equal(bind(dye,'hair:2','Hair_2'),null)
})

test('one live linear dye drives existing strands, later loads and the undercoat, with exact reset',()=>{
  const dye = createHairDye()
  const original = dye.rootTint.value.clone()
  const quick = bind(dye,'brandon','Hair_3')
  const uniforms = quick.uniforms
  assert.equal(uniforms.hasHairDye.value,false)
  assert.match(quick.fragmentShader,/#include <color_fragment>[\s\S]*if \(hasHairDye\)/)
  assert.match(quick.fragmentShader,/dot\(diffuseColor\.rgb/)
  assert.match(quick.fragmentShader,/hairDye \* variation/)
  dye.set('#ff8040')
  assert.equal(uniforms.hasHairDye.value,true)
  assert.ok(uniforms.hairDye.value.equals(new Color('#ff8040')))
  assert.ok(!dye.rootTint.value.equals(original))
  const key = 'hair:ca25b92d87e3741f'
  const imported = bind(dye,key,key)
  assert.equal(imported.uniforms.hairDye,uniforms.hairDye)
  dye.set('#000000')
  assert.equal(uniforms.hasHairDye.value,true)
  assert.equal(imported.uniforms.hairDye.value.getHex(),0)
  assert.equal(dye.rootTint.value.getHex(),0)
  dye.set(null)
  assert.equal(uniforms.hasHairDye.value,false)
  assert.ok(dye.rootTint.value.equals(original))
  dye.set('invalid')
  assert.equal(uniforms.hasHairDye.value,false)
})
