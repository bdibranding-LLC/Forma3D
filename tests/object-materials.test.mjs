import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Color,Group} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {validMaterialOverrides,readMaterialNames,replaceMaterialTexture} from '../src/objectMaterials.js'
import {createObjectPreview} from '../src/objectPreview.js'
import {objectProject,editMaterial,addTexturedCopy} from '../src/objectModel.js'
import {activeProject,editProject,travel} from '../src/versions.js'
import {included,setPart} from '../src/model.js'
import {checkAsset} from '../server/app.mjs'
import {cleanupMaterialMap} from '../server/modelCleanup.mjs'
import {attachImport} from '../src/importCleanup.js'
import {describeProject} from '../server/mcp-projects.mjs'

const scout=await readFile('examples/Scout.glb')
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAAAAABWESUoAAAAEklEQVR4nGNgGAWjYBSMAuwAAAQgAAGGsz1EAAAAAElFTkSuQmCC','base64')
const edits={color:'#345678',roughness:.12,metalness:0,emissive:'#aaaa22',intensity:3}
const prop=()=>({key:crypto.randomUUID()+'.glb',name:'Scout.glb',kind:'Prop',type:'glb',stage:4,size:scout.length,enabled:true})

test('only bounded GLB slot overrides can be saved or described to MCP',()=>{
 assert.equal(validMaterialOverrides({'0':edits,'120':{metalness:1,intensity:8}}),true)
 for(const value of [undefined,null,[],{},[edits],{0:{}},{'1.5':edits},{'02':edits},{'-1':edits},{toString:edits},
   {0:{texture:'C:/private.png'}},{0:{emissive:'#ff0'}},{0:{color:['#dddddd']}},{0:{intensity:8.01}},
   {0:{metalness:-.2}},{0:{roughness:'1'}},{0:{roughness:NaN}},Object.fromEntries(Array.from({length:257},(_,i)=>[i,edits]))])
  assert.equal(validMaterialOverrides(value),false)
 const project={...objectProject('Test'),files:[{...prop(),objectEdits:{materials:{0:edits}}}]}
 const describe=()=>describeProject({revision:1},project).settings.parts[0]
 assert.deepEqual(describe().objectEdits.materials,{0:edits})
 project.files[0].type='obj'
 assert.equal(describe().invalidEdits,true)
 project.files[0].type='glb'
 project.files[0].objectEdits.materials[0]={color:'invalid'}
 assert.equal(describe().invalidEdits,true)
})

test('source indices match shared meshes and keep per-slot edits, highlighting and reset independent',async()=>{
 const model=await new GLTFLoader().parseAsync(Uint8Array.from(scout).buffer,'')
 const preview=createObjectPreview(new Group().add(model.scene),model.parser)
 assert.deepEqual(preview.slots.map(item=>item.name),readMaterialNames(scout))
 const meshes=[]
 model.scene.traverse(node=>{if(node.isMesh)meshes.push(node)})
 const selected=meshes.filter(node=>preview.pick(node)==='0')
 assert.ok(selected.length>1)
 const other=meshes.find(node=>preview.pick(node)==='1')
 const base=other.material.color.clone()
 const before=selected[0].material.clone()
 const global={color:'#80ff00',roughness:.8}
 preview.update({objectEdits:{...global,materials:{0:edits}}})
 for(const mesh of selected){
  assert.equal(mesh.material.color.getHexString(),'345678')
  assert.equal(mesh.material.roughness,.12)
  assert.equal(mesh.material.metalness,0)
  assert.equal(mesh.material.emissive.getHexString(),'aaaa22')
  assert.equal(mesh.material.emissiveIntensity,3)
 }
 assert.equal(other.material.roughness,.8)
 assert.equal(other.material.color.getHex(),base.multiply(new Color(global.color)).getHex())
 preview.flash('0',()=>{})
 assert.equal(selected[0].material.color.getHex(),0x51fff8)
 preview.flash(null,()=>{})
 assert.equal(selected[0].material.color.getHexString(),'345678')
 preview.update({})
 for(const key of ['color','roughness','metalness','emissive','emissiveIntensity'])
  assert.deepEqual(selected[0].material[key],before[key])
 preview.dispose()
})

test('slot slider gestures group for undo and reset keeps other material edits',()=>{
 const file=prop()
 const p={...objectProject('Paint'),files:[file]}
 let db={current:p.id,projects:[p]}
 function apply(slot,patch){
  db=editProject(db,p.id,old=>editMaterial(old,file.key,slot,patch),100)
 }
 apply('0',{intensity:.2})
 apply('0',{intensity:.7})
 apply('1',edits)
 assert.deepEqual(activeProject(travel(db)).files[0].objectEdits.materials,{0:{intensity:.7}})
 assert.equal(activeProject(travel(travel(db))),p)
 apply('0',null)
 assert.deepEqual(activeProject(db).files[0].objectEdits.materials,{1:edits})
 apply('1',null)
 assert.deepEqual(activeProject(db).files,[file])
})

test('adding and replacing base color textures makes self-contained reversible copies',()=>{
 const source=Buffer.from(scout)
 const first=replaceMaterialTexture(source,'0',png,'image/png')
 const firstDoc=checkAsset('glb',Buffer.from(first)),original=checkAsset('glb',source)
 assert.deepEqual(source,scout)
 assert.deepEqual(firstDoc.meshes,original.meshes)
 assert.deepEqual(firstDoc.materials.slice(1),original.materials.slice(1))
 const newImage=Buffer.concat([png,Buffer.from('replacement')])
 const second=replaceMaterialTexture(first,'0',newImage,'image/png')
 const output=Buffer.from(second),doc=checkAsset('glb',output)
 const texture=doc.materials[0].pbrMetallicRoughness.baseColorTexture
 const image=doc.images[doc.textures[texture.index].source]
 const view=doc.bufferViews[image.bufferView]
 const start=28+output.readUInt32LE(12)+view.byteOffset
 assert.equal(image.mimeType,'image/png')
 assert.deepEqual(output.subarray(start,start+view.byteLength),newImage)
 assert.equal(doc.textures.length,1)
 assert.equal(doc.images.length,1)
 assert.equal(doc.bufferViews.length,firstDoc.bufferViews.length)
 assert.equal(view.byteOffset,firstDoc.bufferViews.at(-1).byteOffset)
 assert.throws(()=>replaceMaterialTexture(source,'0',png,'image/jpeg'),/PNG/)
 assert.throws(()=>replaceMaterialTexture(source,'9',png,'image/png'),/material/)
 const file={...prop(),objectEdits:{materials:{0:edits}}}
 const p={...objectProject('Paint'),files:[file]}
 for(const bytes of [first,second]){
  Object.assign(p,addTexturedCopy(p,p.active??file.key,{key:prop().key,size:bytes.byteLength}))
  const visible=included(p)
  assert.equal(visible.length,1)
  assert.equal(visible[0].originalKey,file.key)
  assert.deepEqual(visible[0].objectEdits,file.objectEdits)
 }
 assert.deepEqual(included({...p,files:setPart(p,file)}),[file])
})

test('cleanup remaps unique material names and keeps ambiguous edits with the original',()=>{
 const names=values=>values.map(name=>({name}))
 const materialMap=cleanupMaterialMap(names(['Metal','Clay','Metal','Plastic','','Paint']),names(['Clay','Metal','Paint','Paint']))
 assert.deepEqual(materialMap,{1:0})
 const file={...prop(),objectEdits:{roughness:.8,materials:{0:edits,1:{intensity:2}}}}
 const p={...objectProject('Paint'),files:[file]}
 const copy=attachImport(p,file,{materialMap,asset:prop()})
 assert.deepEqual(copy.files[1].objectEdits,{roughness:.8,materials:{0:{intensity:2}}})
 assert.deepEqual(copy.files[0].objectEdits,file.objectEdits)
})
