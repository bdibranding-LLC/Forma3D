import test from 'node:test'
import assert from 'node:assert/strict'
import {Box3,Color,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {character,exportParts} from '../src/model.js'
import {attachGenerated,newAssembly} from '../src/generatedModel.js'
import {checkAsset} from '../server/app.mjs'

const bounds=model=>new Box3().setFromObject(model,true)
const size=model=>bounds(model).getSize(new Vector3())

test('local bodies contain finite triangles in Y-up metre scale',()=>{
 for(const settings of [undefined,{height:1.5,build:.8,shoulders:.8},{height:2.1,build:1.2,shoulders:1.2}]){
  const model=bodyModel(settings)
  assert.ok(model.isGroup)
  const {x,y,z}=size(model)
  assert.ok(Math.abs(y-(settings?.height??1.78))<.001,'body height '+y)
  assert.ok(Math.abs(bounds(model).min.y)<.001,'feet should meet the ground')
  assert.ok(x>.3&&x<2.5&&z>.1&&z<1,'body width and depth '+[x,z])
  let triangles=0
  model.traverseVisible(mesh=>{
   if(!mesh.isMesh)return
   const {index,attributes}=mesh.geometry
   const count=index?.count??attributes.position.count
   assert.equal(count%3,0)
   for(const attribute of Object.values(attributes))assert.ok(attribute.array.every(Number.isFinite))
   if(index)assert.ok(index.array.every(i=>Number.isInteger(i)&&i>=0&&i<attributes.position.count))
   triangles+=count/3
  })
  assert.ok(triangles>0)
 }
})

test('invalid local body measurements and colors are rejected',()=>{
 for(const value of [{height:Infinity},{build:.79},{shoulders:1.21},{shirt:'red'},{skin:'#ffffff00'}])
  assert.throws(()=>bodyModel(value),/body measurements|color/)
})

test('creating a character from a template and regenerating preserve earlier work',()=>{
 const template=character('Forma body','brandon')
 const before=structuredClone(template)
 const job={provider:'local',stage:3,asset:{key:crypto.randomUUID()+'.glb',size:842},bodySettings:{height:1.82}}
 const created=newAssembly([template],job)
 assert.deepEqual(template,before)
 assert.notEqual(created.id,template.id)
 assert.equal(created.name,'Forma body 2')
 assert.equal(created.source,'import')
 assert.equal(created.files[0].bodySettings.height,1.82)
 const replacement={...job,asset:{key:crypto.randomUUID()+'.glb',size:954},bodySettings:{height:1.64}}
 const next={...created,...attachGenerated(created,replacement)}
 assert.equal(created.files[0].enabled,true)
 assert.equal(next.files.length,2)
 assert.equal(next.files[0].enabled,false)
 assert.equal(next.active,replacement.asset.key)
 assert.deepEqual(exportParts(next).map(f=>f.key),[replacement.asset.key])
 assert.equal(next.files[1].bodySettings.height,1.64)
})

// Measure rendered vertices in world space, independent of mesh names and
// whether controls deform positions directly or transform whole body parts.
function spread(settings,lower,upper){
 const model=bodyModel(settings),box=bounds(model),point=new Vector3()
 let sum=0,count=0
 model.traverseVisible(mesh=>{
  if(!mesh.isMesh)return
  const position=mesh.geometry.attributes.position
  for(let i=0;i<position.count;i++){
   point.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
   const height=(point.y-box.min.y)/(box.max.y-box.min.y)
   if(height<lower||height>upper)continue
   sum+=point.x**2+point.z**2
   count++
  }
 })
 assert.ok(count>0)
 return Math.sqrt(sum/count)
}

test('build and shoulders independently change the upper body geometry',()=>{
 assert.ok(spread({build:1.2},.5,.8)>spread({build:.8},.5,.8))
 assert.ok(spread({shoulders:1.2},.7,.86)>spread({shoulders:.8},.7,.86))
})

test('the body exports as an importable GLB with the selected shirt and skin colors',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {
   async readAsArrayBuffer(blob){
    this.result=await blob.arrayBuffer()
    this.onloadend()
   }
  }
  t.after(()=>{delete globalThis.FileReader})
 }
 const colors={shirt:'#176db7',skin:'#bc8057'}
 const data=Buffer.from(await new GLTFExporter().parseAsync(bodyModel(colors),{binary:true}))
 checkAsset('glb',data)
 const json=JSON.parse(data.toString('utf8',20,20+data.readUInt32LE(12)))
 const used=new Set(json.meshes.flatMap(m=>m.primitives.map(p=>p.material)))
 const painted=Array.from(used,i=>json.materials[i]?.pbrMetallicRoughness?.baseColorFactor)
  .filter(Boolean).map(rgba=>'#'+new Color().fromArray(rgba).getHexString())
 for(const color of Object.values(colors))assert.ok(painted.includes(color),'missing material '+color)
})

test('surface normals match normals recomputed from the scaled triangles',()=>{
 for(const detail of ['detailed','game']){
  const body=bodyModel({detail,height:1.92,build:1.1})
  for(const name of ['Left joggers','Right palm','Left thumb','Right sleeve trim']){
   const mesh=body.getObjectByName(name),own=mesh.geometry.attributes.normal.array
   const again=mesh.geometry.clone()
   again.computeVertexNormals()
   const want=again.attributes.normal.array
   assert.equal(own.length,want.length)
   for(let i=0;i<own.length;i++)assert.ok(Math.abs(own[i]-want[i])<1e-3,`${detail} ${name} normal ${i}`)
  }
 }
})
