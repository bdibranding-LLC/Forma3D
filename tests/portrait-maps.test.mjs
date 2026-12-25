import test from 'node:test'
import assert from 'node:assert/strict'
import {deflateSync,inflateSync} from 'node:zlib'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {AnimationMixer} from 'three'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {unwrapHead} from '../src/portraitAtlas.js'
import {skinMaps,rows,columns} from '../src/skinMaps.js'
import {encodeSkinMaps} from '../src/skinPNG.js'
import {addSkinMaps,separateSkinMaps} from '../src/portraitGLB.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {walkingBody} from '../src/riggedBody.js'
import {retargetMotion} from '../src/retargetMotion.js'

const settings={...bodyDefaults,detail:'portrait',height:1.86,hair:'bald'}
const headOf=model=>model.getObjectByName('Head sculpt')

test('the UV seam stays behind the ears, keeping the nose centered and all ring triangles local',()=>{
 const head=headOf(bodyModel(settings))
 unwrapHead(head,settings.height)
 const {uv,position,normal,color}=head.geometry.attributes
 assert.equal(color,undefined)
 assert.equal(position.count,uv.count)
 assert.equal(normal.count,uv.count)
 assert.equal(uv.getX(0),.5)
 assert.equal(uv.getY(0),1)
 assert.equal(uv.getY(rows*columns),0)
 for(let j=0;j<=rows;j++){
  const left=columns*j+columns/2,right=columns*(rows+1)+2+j
  assert.equal(uv.getX(left),0)
  assert.equal(uv.getX(right),1)
  assert.ok(position.getZ(left)<position.getZ(columns*j))
  for(const attr of [normal,position])for(let c=0;c<3;c++)assert.equal(attr.getComponent(left,c),attr.getComponent(right,c))
 }
 const indices=head.geometry.index.array
 for(let i=0;i<columns*rows*6;i+=3){
  const a=uv.getX(indices[i]),b=uv.getX(indices[i+1]),c=uv.getX(indices[i+2])
  if(Math.max(a,b,c)-Math.min(a,b,c)>.004)assert.fail('triangle crosses head '+i)
 }
})

test('moving eyelids sample their own socket in the facial atlas and share the skin finish',()=>{
 for(const [head,height] of [['round',1.5],['tapered',2.1]]){
  const model=bodyModel({...settings,head,height}),face=headOf(model)
  unwrapHead(face,height)
  const ring=face.geometry.attributes.position
  for(const side of ['Left','Right'])for(const part of ['upper','lower']){
   const lid=model.getObjectByName(side+' '+part+' eyelid')
   assert.equal(lid.material,face.material)
   const {position,uv,color,normal}=lid.geometry.attributes
   assert.equal(color,undefined)
   assert.equal(uv.count,position.count)
   for(let i=0;i<uv.count;i++){
    const x=uv.getX(i)*columns-columns/2,y=(1-uv.getY(i))*rows
    const k=Math.floor(x),j=Math.floor(y),u=x-k,v=y-j
    const a=j*columns+(k+columns)%columns
    for(const c of [0,1]){
     const sample=b=>ring.getComponent(b,c)*(1-u)+ring.getComponent(b+1,c)*u
     const projected=sample(a)*(1-v)+sample(a+columns)*v
     assert.ok(Math.abs(projected-position.getComponent(i,c))<1e-6)
    }
    assert.ok(Math.abs(Math.hypot(normal.getX(i),normal.getY(i),normal.getZ(i))-1)<1e-5)
   }
  }
 }
})

test('rolling the UV seam carries the pigment, pore normals and surface finish with the skin',()=>{
 const samples=unwrapHead(headOf(bodyModel(settings)),settings.height)
 const n=256,original=skinMaps(samples,n)
 const rotated=new Float32Array(samples.points.length)
 const half=3*columns
 for(let row=0;row<=rows;row++){
  const begin=row*2*half,mid=begin+half,end=mid+half
  rotated.set(samples.points.subarray(mid,end),begin)
  rotated.set(samples.points.subarray(begin,mid),mid)
 }
 const moved=skinMaps({...samples,points:rotated},n)
 for(const key of ['diffuse','normal','surface']){
  const pixels=moved[key]
  for(let y=0;y<n;y++){
   const begin=y*n*4,mid=begin+n*2,end=begin+n*4
   assert.deepEqual(pixels.subarray(begin,mid),original[key].subarray(mid,end))
   assert.deepEqual(pixels.subarray(mid,end),original[key].subarray(begin,mid))
  }
 }
})

test('Studio skin finish spreads cheek and nose highlights while retaining fine relief',()=>{
 const dark={...settings,head:'round',skin:'#5c382b',hair:'curls'}
 const samples=unwrapHead(headOf(bodyModel(dark)),dark.height)
 const n=512,maps=skinMaps(samples,n),pts=samples.points
 function patch(x,y){
  let total=0,sum=0,square=0,slope=0
  for(let j=0;j<n;j++)for(let i=0;i<n;i++){
   const col=Math.floor(((i+.5)/n+.5)%1*columns)
   const row=Math.floor((1-(j+.5)/n)*rows),v=6*(row*columns+col)
   if(pts[v+2]<40||(pts[v]-x)**2+(pts[v+1]-y)**2>49)continue
   const k=(j*n+i)*4,r=maps.surface[k+1]/255
   total++;sum+=r;square+=r*r
   slope+=Math.hypot(maps.normal[k]-127.5,maps.normal[k+1]-127.5)
  }
  assert.ok(total>200)
  const mean=sum/total
  return {mean,variation:Math.sqrt(square/total-mean*mean),slope:slope/total}
 }
 const forehead=patch(-20,1696),nose=patch(1,1638),cheek=patch(29,1633),chin=patch(-9,1567)
 // The Studio skin has a broader highlight over the cheeks and nose.
 assert.ok(nose.mean>.60&&nose.mean<.66&&nose.mean+.012<cheek.mean)
 assert.ok(cheek.mean>.64&&cheek.mean<.71)
 assert.ok(forehead.mean>.52&&forehead.mean<.58&&chin.mean>.53&&chin.mean<.59)
 for(const region of [forehead,nose,cheek,chin]){
  assert.ok(region.variation>.002&&region.variation<.026)
  assert.ok(region.slope>.8&&region.slope<6)
 }
})

test('PNG skin maps retain the exact sRGB, normal and packed material bytes',()=>{
 const head=headOf(bodyModel(settings))
 const samples=unwrapHead(head,settings.height),n=128
 const maps=skinMaps(samples,n)
 const darker=skinMaps({...samples,base:samples.base.map(v=>.43*v)},n)
 assert.deepEqual(maps.normal,darker.normal)
 assert.deepEqual(maps.surface,darker.surface)
 assert.ok(maps.diffuse[n*2*n]>darker.diffuse[n*2*n])
 const png=encodeSkinMaps(maps,deflateSync)
 for(const [i,raw] of [maps.diffuse,maps.normal,maps.surface].entries()){
  const bytes=Buffer.from(png[i])
  assert.equal(bytes.readUInt32BE(16),n)
  assert.equal(bytes.readUInt32BE(20),n)
  const data=inflateSync(bytes.subarray(41,41+bytes.readUInt32BE(33)))
  let offset=0
  for(let y=0;y<n;y++){
   assert.equal(data[offset++],1)
   for(let x=0;x<n;x++){
    const p=4*(n*y+x)
    for(let j=0;j<3;j++){
     const value=(data[offset++]+(x?raw[p+j-4]:0))&255
     assert.equal(value,raw[p+j])
    }
    if(i===1)assert.ok(raw[p+2]>=200)
    if(i===2){assert.equal(raw[p],255);assert.equal(raw[p+2],0)}
   }
  }
 }
})

test('the same embedded maps and UVs survive the walk and retargeted face',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const model=bodyModel(settings)
 const images=encodeSkinMaps(skinMaps(unwrapHead(headOf(model),settings.height),128),deflateSync)
 const original=addSkinMaps(await new GLTFExporter().parseAsync(model,{binary:true}),images)
 const file={generatedBy:'local',bodySettings:settings,walkCycle:true}
 const walk=await walkingBody(original,settings)
 const take=await retargetMotion(walk,file,{body:false,frames:[null,null,null],duration:1,fps:3,
  face:[{eyeBlinkLeft:0},{eyeBlinkLeft:1,jawOpen:.65,cheekPuff:.7,jawForward:.3,mouthShrugLower:.5},{eyeBlinkLeft:0}]})
 for(const bytes of [original,walk,take]){
  const unpacked=separateSkinMaps(bytes)
  assert.deepEqual(unpacked.images,images)
  const {json}=readMotionGLB(bytes)
  const primitives=json.meshes.flatMap(m=>m.primitives).filter(p=>json.materials[p.material].name==='FaceSkin')
  assert.ok(primitives.length)
  for(const part of primitives){
   const mat=json.materials[part.material]
   assert.equal(mat.normalTexture.index,1)
   assert.equal(mat.pbrMetallicRoughness.metallicRoughnessTexture.index,2)
   assert.equal(mat.pbrMetallicRoughness.baseColorTexture.index,0)
   const uv=json.accessors[part.attributes.TEXCOORD_0]
   assert.equal(uv.count,json.accessors[part.attributes.POSITION].count)
   const tangent=json.accessors[part.attributes.TANGENT]
   assert.equal(tangent.type,'VEC4')
   assert.equal(tangent.count,uv.count)
   const mask=json.accessors[part.attributes._FORMA_SSS]
   assert.equal(mask.type,'SCALAR')
   assert.equal(mask.count,uv.count)
   assert.ok(mask.max[0]>.3&&mask.max[0]<=1)
   if(bytes===original&&uv.count===37*13){
    assert.ok(uv.min[0]>.3&&uv.max[0]<.7)
    assert.ok(uv.max[0]<.5||uv.min[0]>.5)
   }else assert.ok(uv.max[0]>.7&&uv.min[0]<.3)
  }
  if(bytes!==take)continue
  assert.ok(primitives.some(p=>p.targets?.length))
  const {scene,animations}=await new GLTFLoader().parseAsync(unpacked.geometry,'')
  const mixer=new AnimationMixer(scene)
  mixer.clipAction(animations[0]).play()
  const face=scene.getObjectByName('OralInterior')
  assert.equal(face.geometry.attributes._forma_sss,undefined)
  let cheek
  scene.traverse(m=>{if(m.material?.name==='FaceSkin'&&m.morphTargetDictionary?.cheekPuff!=null)cheek=m})
  for(const [time,weight] of [[1/3,1],[2/3,0]]){
   mixer.setTime(time)
   for(const [mesh,key,value] of [[face,'jawForward',.3],[cheek,'cheekPuff',.7],[cheek,'mouthShrugLower',.5]]){
    assert.ok(mesh,key)
    const actual=mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]]
    assert.ok(Math.abs(actual-value*weight)<.00001,key)
   }
  }
 }
})
