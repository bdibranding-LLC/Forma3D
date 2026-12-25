import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync} from 'node:zlib'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {character} from '../src/model.js'
import {portableContent} from '../src/portableProject.js'
import {bodyDefaults,filmDefaults} from '../src/bodyOptions.js'
import {bodyModel} from '../src/bodyModel.js'
import {createBodyPreviewModel} from '../src/bodyPreview.js'
import {rigBody} from '../src/bodyRig.js'
import {preparePreviewFace} from '../src/faceMotion.js'
import {skinMaps} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {addSkinMaps,separateSkinMaps} from '../src/portraitGLB.js'
import {noseShapes,noseRecord,complexionRecord,featureRecord,newPattern,variedNose,variedFeatures} from '../src/portraitOptions.js'

const settings={...bodyDefaults,height:1.65,detail:'portrait',hair:'bald',skin:'#5c382b',
 film:{...filmDefaults,asymmetry:-.45,freckles:.65,sweat:.13},
 nose:noseRecord(noseShapes.broad),complexion:complexionRecord({seed:19475}),
 features:featureRecord({volume:.8,opening:.65,tilt:.81,upper:.93,bow:.85,lower:.76})}
const sample=model=>unwrapHead(model.getObjectByName('Head sculpt'),settings.height)
const maps=['diffuse','normal','surface']

test('facial options are bounded, repeatable and optional in portable bodies',()=>{
 const project=character('Portrait')
 const key=crypto.randomUUID()+'.glb'
 const file={key,name:'Portrait.glb',kind:'Body',type:'glb',scale:1,stage:3,enabled:true,
  generatedBy:'local',position:[0,0,0],rotation:[0,0,0]}
 const roundTrip=bodySettings=>{
  project.files=[{...file,bodySettings}]
  return portableContent(project).project.files[0].bodySettings
 }
 assert.deepEqual(roundTrip(settings),settings)
 const old={...bodyDefaults,detail:'portrait'}
 assert.deepEqual(roundTrip(old),old)
 assert.deepEqual(noseRecord({...noseShapes.soft,custom:'ignore'}),noseShapes.soft)
 for(const value of [-1,1e6,1.5,Infinity,NaN,null,'2']){
  assert.throws(()=>roundTrip({...settings,complexion:{seed:value}}))
 }
 for(const change of [{nose:{tip:1.01}},{nose:{rotation:'-1'}},{features:{tilt:-1.1}},
   {complexion:{pores:-.01}},{complexion:{undertone:1.23}},{features:[]},{nose:'soft'}])
  assert.throws(()=>roundTrip({...settings,...change}))
 for(let i=0;i<40;i++){
  const nose=variedNose(),features=variedFeatures(),seed=newPattern(i)
  assert.deepEqual(noseRecord(nose),nose)
  assert.deepEqual(featureRecord(features),features)
  assert.notEqual(seed,i)
  assert.equal(complexionRecord({seed}).seed,seed)
 }
})

test('nasal patch has two recessed openings, consistent winding and a closed surface',()=>{
 const model=bodyModel(settings),head=model.getObjectByName('Head sculpt')
 const {index,attributes:{position,normal}}=head.geometry
 const count=position.count,edges=new Set(),vertices=new Set()
 assert(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite))
 for(let i=0;i<index.count;i+=3){
  for(let k=0;k<3;k++){
   const a=index.getX(i+k),b=index.getX(i+(k+1)%3)
   if(a===b||a>=count||edges.has(count*a+b))assert.fail('invalid or repeated directed edge')
   vertices.add(a)
   edges.add(count*a+b)
  }
 }
 assert.equal(vertices.size,count)
 for(const edge of edges){
  const a=Math.floor(edge/count),b=edge%count
  if(!edges.has(count*b+a))assert.fail('unpaired patch boundary')
 }
 assert.equal(count-edges.size/2+index.count/3,2)
 const {nasal}=sample(model)
 // Each entrance turns back underneath itself. A dark spot on a continuous
 // height field cannot exhibit that reversal when following the centreline.
 for(const side of [-1,1]){
  let deepest=-1
  for(let i=0;i<nasal.visibility.length;i++)
   if(nasal.visibility[i]<.15&&Math.sign(nasal.points[6*i])===side&&
    (deepest<0||nasal.points[6*i+1]>nasal.points[6*deepest+1]))deepest=i
  assert.ok(deepest>=0)
  let minY=Infinity
  for(let j=1;j<=12;j++)minY=Math.min(minY,nasal.points[6*(deepest+j*nasal.width)+1])
  assert.ok(nasal.points[6*deepest+1]-minY>3)
 }
 assert.ok(nasal.visibility.every(v=>v>0&&v<=1))
})

test('native close-up sampling preserves every channel, including seam and pole normals',()=>{
 const samples=sample(bodyModel(settings))
 for(const rgb of [false,true]){
  const n=321,channels=rgb?3:4,full=skinMaps(samples,n,{rgb})
  for(const region of [{x:94,y:96,width:133,height:163},{x:0,y:0,width:12,height:23},
    {x:n-21,y:n-9,width:21,height:9},{x:139,y:188,width:1,height:1}]){
   const crop=skinMaps(samples,n,{region,rgb})
   for(const name of maps)for(let row=0;row<region.height;row++){
    const start=channels*((region.y+row)*n+region.x),stride=channels*region.width
    assert.deepEqual(crop[name].subarray(row*stride,(row+1)*stride),full[name].subarray(start,start+stride))
   }
  }
 }
 assert.throws(()=>skinMaps(samples,96,{region:{x:89,y:0,width:8,height:12}}))
})

test('skin seed, pigment, shine and relief remain independently adjustable in 4K space',()=>{
 const samples=sample(bodyModel(settings))
 const region={x:1832,y:2292,width:432,height:348}
 const bake=(override,base=samples.base)=>skinMaps({...samples,base,complexion:{...samples.complexion,...override}},4096,{region})
 const a=bake({}),b=bake({}),other=bake({seed:42}),gloss=bake({sheen:.99}),flush=bake({flush:.98})
 const smooth=bake({pores:0}),light=bake({},[.69,.43,.33])
 const different=(a,b)=>a.some((n,i)=>n!==b[i])
 for(const layer of maps){
  assert.deepEqual(a[layer],b[layer])
  assert(different(a[layer],other[layer]),layer)
 }
 for(const value of [flush,light]){
  assert(different(a.diffuse,value.diffuse))
  assert.deepEqual(value.normal,a.normal)
  assert.deepEqual(value.surface,a.surface)
 }
 assert.deepEqual(gloss.diffuse,a.diffuse)
 assert.deepEqual(gloss.normal,a.normal)
 assert(different(gloss.surface,a.surface))
 assert(different(a.normal,smooth.normal))
 let dark=0,open=0,relief=0
 for(let i=0;i<a.surface.length;i+=4){
  assert.equal(a.surface[i+2],0)
  assert.equal(a.surface[i+3],255)
  if(a.surface[i]<40)dark++
  if(a.surface[i]===255)open++
  if(a.normal[i]!==smooth.normal[i])relief++
 }
 assert.ok(dark>100&&open>50000,'nasal ambient visibility')
 assert.ok(relief>1500,'distributed relief')
})

test('shade and pattern changes reuse the rig and preserve a fresh 4K export input',()=>{
 const preview=createBodyPreviewModel()
 try{
  const model=preview.update(settings)
  const head=model.getObjectByName('Head sculpt'),lips=model.getObjectByName('Lower lip')
  const {map,normalMap,roughnessMap}=head.material
  assert.equal(lips.material.map,map)
  assert.equal(lips.material.normalMap,normalMap)
  const pose=preview.update(settings,'smile')
  const recolored={...settings,complexion:{...settings.complexion,undertone:.39},skin:'#d19977'}
  const original=normalMap.image.data.slice()
  assert.equal(preview.update(recolored,'smile'),pose)
  assert.deepEqual(normalMap.image.data,original)
  assert.deepEqual(lips.material.userData.formaLipBase,preview.samples.base)
  const changed={...recolored,complexion:{...recolored.complexion,seed:9832}}
  assert.equal(preview.update(changed,'smile'),pose)
  assert.equal(preview.update(changed),model)
  assert.equal(head.material.map,map)
  assert.equal(head.material.roughnessMap,roughnessMap)
  assert(original.some((v,i)=>v!==normalMap.image.data[i]))
  const fresh=sample(bodyModel(changed))
  assert.deepEqual(preview.samples,fresh)
  const maps=skinMaps(fresh,map.image.width)
  assert.deepEqual(map.image.data,maps.diffuse)
  assert.deepEqual(normalMap.image.data,maps.normal)
  assert.deepEqual(roughnessMap.image.data,maps.surface)
 }finally{preview.dispose()}
})

test('lip height cannot move the eyelid reference, and speech separates the lip rims',()=>{
 const model=bodyModel(settings)
 sample(model)
 const {root}=rigBody(model,settings)
 const pose=preparePreviewFace(root)
 const meshes=[...pose({eyeBlinkLeft:1,eyeBlinkRight:1,jawOpen:.45,lipAperture:1})]
 const face=meshes.find(m=>m.material.name==='FaceSkin'),p=face.geometry.attributes.position
 const xyz=(attr,i)=>[attr.getX(i),attr.getY(i),attr.getZ(i)].join(',')
 const ids=new Map()
 const unit=settings.height/1780
 for(let i=0;i<p.count;i++)if(p.getY(i)>1643*unit&&p.getZ(i)>.04)ids.set(xyz(p,i),i)
 for(const side of ['Left','Right']){
  const delta=face.geometry.morphAttributes.position[face.morphTargetDictionary['eyeBlink'+side]]
  const upper=model.getObjectByName(side+' upper eyelid').geometry.attributes.position
  const lower=model.getObjectByName(side+' lower eyelid').geometry.attributes.position
  for(let i=0;i<=36;i++){
   const a=ids.get(xyz(upper,i)),b=ids.get(xyz(lower,i))
   const overlap=(p.getY(b)+delta.getY(b)-p.getY(a)-delta.getY(a))/unit
   const forward=(p.getZ(b)+delta.getZ(b)-p.getZ(a)-delta.getZ(a))/unit
   assert.ok(overlap>-.001&&overlap<.11&&Math.abs(forward)<.01,side+' column '+i)
  }
 }
 const lips=meshes.find(m=>m.material.name==='Lips')
 const jaw=lips.geometry.morphAttributes.position[lips.morphTargetDictionary.jawOpen]
 const centers=[]
 for(let i=0;i<jaw.count;i++){
  const attr=lips.geometry.attributes.position
  if(Math.abs(attr.getX(i))<unit*.01&&Math.abs(attr.getY(i)/unit-1592.8)<.01)centers.push(jaw.getY(i)/unit)
 }
 assert.equal(centers.length,2)
 assert.ok(Math.abs(centers[1]-centers[0])>14)
 assert.ok(root.getObjectByName('OralRim'))
})

test('face, lids and lips share three map images across separation and reattachment',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const model=bodyModel(settings)
 const images=encodeSkinMaps(skinMaps(sample(model),127,{rgb:true}),deflateSync)
 const raw=await new GLTFExporter().parseAsync(model,{binary:true})
 const glb=addSkinMaps(raw,images)
 const split=separateSkinMaps(glb)
 assert.deepEqual(split.images,images)
 const clean=readMotionGLB(split.geometry).json
 assert.ok(!clean.images&&!clean.textures)
 for(const m of clean.materials)assert.ok(!m.normalTexture&&!m.occlusionTexture&&!m.pbrMetallicRoughness?.baseColorTexture)
 for(const bytes of [glb,addSkinMaps(split.geometry,split.images)]){
  const {json}=readMotionGLB(bytes)
  assert.equal(json.images.length,3)
  const materials=json.materials.filter(m=>['FaceSkin','Lips'].includes(m.name))
  assert.equal(materials.length,2)
  for(const mat of materials){
   assert.equal(mat.normalTexture.index,1)
   assert.equal(mat.pbrMetallicRoughness.baseColorTexture.index,0)
   assert.equal(mat.pbrMetallicRoughness.metallicRoughnessTexture.index,2)
   if(mat.name==='FaceSkin')assert.equal(mat.occlusionTexture.index,2)
   else assert.deepEqual(mat.extras.formaFeatures,settings.features)
  }
  for(const part of json.meshes.flatMap(m=>m.primitives))
   if(materials.includes(json.materials[part.material])){
    const a=part.attributes
    assert.equal(json.accessors[a.TANGENT].count,json.accessors[a.TEXCOORD_0].count)
   }
 }
})
