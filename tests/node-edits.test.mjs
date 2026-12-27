import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import * as THREE from 'three'
import {addNodeEdit,nodeEdits,copyNodeEdits} from '../src/nodeEdits.js'
import {createHairDye} from '../src/strandColor.js'
import {lightUniforms,prepareLighting} from '../src/studioLighting.js'
import {prepareMeshyReference} from '../src/meshyReferenceMaterial.js'
import {scalpShading} from '../src/scalpShading.js'

const standard=options=>new THREE.MeshStandardMaterial(options)

test('node edits are listed per material, copied to clones on request, and need a known stage',()=>{
 const a=standard(),b=standard(),edit={stage:'map',color:(t,rgb)=>rgb}
 assert.deepEqual(nodeEdits(a),[])
 addNodeEdit(a,edit)
 assert.deepEqual(nodeEdits(a),[edit])
 assert.deepEqual(nodeEdits(a.clone()),[],'clone() alone does not carry the list')
 copyNodeEdits(a,b)
 addNodeEdit(b,{stage:'dye'})
 assert.equal(nodeEdits(b).length,2)
 assert.equal(nodeEdits(a).length,1,'the copy is independent')
 assert.throws(()=>addNodeEdit(a,{stage:'late'}),/Unknown shader stage/)
})

test('the builder runs edits in shader order: by stage, newest first within a stage',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const source=standard({name:'Head',map:new THREE.Texture(),vertexColors:true}),order=[]
 const mark=(stage,name,parts)=>addNodeEdit(source,{stage,
  ...(parts.includes('c')&&{color:(t,rgb,shared)=>{order.push('color '+name);shared.seen=name;return rgb}}),
  ...(parts.includes('r')&&{roughness:(t,value,shared)=>{order.push('rough '+name+' shared '+shared.seen);return value}}),
  ...(parts.includes('n')&&{normal:(t,mapped,surface)=>{order.push('normal '+name);return t.mix(mapped,surface,.5)}})})
 mark('color','hairline','cr');mark('map','cheek','crn');mark('dye','dye','c');mark('map','lip','crn')
 const material=nodeMaterial(source)
 assert.deepEqual(order,['color lip','color cheek','color hairline','color dye',
  'rough lip shared lip','rough cheek shared cheek','rough hairline shared hairline','normal lip','normal cheek'])
 assert.equal(material.isMeshStandardNodeMaterial,true)
 assert.equal(material.name,'Head')
 assert.equal(material.map,source.map)
 assert.ok(material.colorNode&&material.roughnessNode&&material.normalNode)
 assert.equal(material.vertexColors,false,'vertex colours are multiplied inside the colour node instead')
 assert.equal(source.vertexColors,true,'the WebGL material is untouched')
})

test('a material with no edits becomes a plain node material, and cloth keeps its sheen',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const plain=nodeMaterial(standard({name:'Shoe',vertexColors:true}))
 assert.equal(plain.colorNode,null)
 assert.equal(plain.vertexColors,true)
 const cloth=nodeMaterial(new THREE.MeshPhysicalMaterial({sheen:.025}))
 assert.equal(cloth.isMeshPhysicalNodeMaterial,true)
 assert.equal(cloth.sheen,.025)
})

test('hair, beard, reference skin and scalp shading each describe a WebGPU version that builds',async()=>{
 const {nodeMaterial}=await import('../src/nodeMaterials.js')
 const mesh=(name,options={})=>{const m=new THREE.Mesh(new THREE.SphereGeometry(1,8,6),standard({name,...options}));m.name=name;return m}
 const dye=createHairDye(),hair=mesh('Hair_1',{vertexColors:true})
 dye.attach('brandon',hair)
 dye.attach('upload.glb',mesh('Hair_2'))
 assert.equal(nodeEdits(hair.material).length,1)
 assert.ok(nodeMaterial(hair.material).colorNode)

 const group=new THREE.Group(),beard=mesh('Beard',{vertexColors:true}),under=mesh('BeardUndercoat')
 group.add(beard,under)
 prepareLighting(group,true,lightUniforms(),createHairDye())
 assert.deepEqual(nodeEdits(beard.material).map(e=>e.stage),['color','dye'])
 assert.deepEqual(nodeEdits(under.material).map(e=>e.stage),['dye'])
 assert.ok(nodeMaterial(beard.material).colorNode)

 const reference=mesh('Head_Meshy',{map:new THREE.Texture(),normalMap:new THREE.Texture()}),holder=new THREE.Group()
 reference.geometry.setAttribute('_skin_cleanup',new THREE.BufferAttribute(new Float32Array(reference.geometry.attributes.position.count*2),2))
 holder.add(reference)
 prepareMeshyReference(holder)
 const skin=nodeMaterial(reference.material)
 assert.ok(skin.colorNode&&skin.normalNode)
 assert.equal(skin.roughnessNode,null)

 const head=mesh('Head',{map:new THREE.Texture()}),original=head.material
 addNodeEdit(original,{stage:'map',color:(t,rgb)=>rgb})
 const scalp=scalpShading(head,dye,new THREE.Matrix4())
 scalp.apply(new Float32Array([0,1.6,0]))
 assert.notEqual(head.material,original)
 assert.deepEqual(nodeEdits(head.material).map(e=>e.stage),['map','color'],'the shaded copy keeps the edits of the original')
 const shaded=nodeMaterial(head.material)
 assert.ok(shaded.colorNode&&shaded.roughnessNode)
 scalp.dispose()
 assert.equal(head.material,original)
})

// A new onBeforeCompile on a studio material would silently do nothing under
// WebGPU. Each file that edits a shader must say how it is handled.
test('every file that edits a WebGL shader is either ported to nodes or listed as still to do',()=>{
 const ported=['cheekShading.js','lowerLip.js','meshyReferenceMaterial.js','strandColor.js','scalpShading.js','studioLighting.js','irisColor.js']
 const pending=['piercingPreview.js','portraitDiffusion.js','portraitInspect.js','portraitOptics.js','weatherSurfaces.js','Motion.jsx']
 const found=readdirSync(new URL('../src/',import.meta.url)).filter(name=>/\.jsx?$/.test(name)&&
  /\.onBeforeCompile\s*=/.test(readFileSync(new URL('../src/'+name,import.meta.url),'utf8')))
 assert.deepEqual(found.sort(),[...ported,...pending].sort())
 for(const name of ported.filter(name=>name!=='irisColor.js'))
  assert.match(readFileSync(new URL('../src/'+name,import.meta.url),'utf8'),/addNodeEdit\(/,name)
})
