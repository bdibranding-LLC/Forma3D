import test from 'node:test'
import assert from 'node:assert/strict'
import {AnimationMixer,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel,bodyTriangles} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {newAssembly} from '../src/generatedModel.js'
import {localEyes} from '../src/eyeMotion.js'
import {portableContent,portableBlob,previewPortable} from '../src/portableProject.js'
import {walkingBody} from '../src/riggedBody.js'
import {retargetMotion} from '../src/retargetMotion.js'

const portrait={...bodyDefaults,detail:'portrait',hair:'bald'}

test('Portrait keeps facial landmarks and scales both lids through a blink',()=>{
 assert.equal(bodyDefaults.detail,'detailed')
 for(const [head,height] of [['round',1.5],['square',2.1],['tapered',1.78]]){
  const model=bodyModel({...portrait,head,height}),unit=height/1780
  const get=name=>model.getObjectByName(name)
  for(const name of ['Head sculpt','Left ear','Right brow','Upper lip','Lower lip','Left eye','Right iris']){
   const mesh=get(name)
   const {color,normal,position}=mesh.geometry.attributes
   assert.ok(mesh.material.vertexColors&&color.normalized&&color.array instanceof Uint8Array,name)
   assert.equal(color.count,position.count)
   assert.ok(new Set(color.array).size>8)
   assert.ok(position.array.every(Number.isFinite)&&normal.array.every(Number.isFinite))
  }
  assert.equal(get('Head sculpt').material.userData.formaPortrait,'skin-v1')
  const lip=get('Upper lip').geometry
  lip.computeBoundingBox()
  assert.ok(Math.abs(lip.boundingBox.max.y/unit-1598.65235)<.002)
  assert.ok(Math.abs(lip.boundingBox.min.x/unit+24)<.001)
  for(const side of ['Left','Right']){
   const lower=get(side+' lower eyelid').geometry.attributes.position
   const upper=get(side+' upper eyelid').geometry.attributes.position
   function closed(p,i){
    const x=p.getX(i)/unit,y=p.getY(i)/unit
    let result
    localEyes((name,dx,dy,dz)=>{
     if(name==='eyeBlink'+side)result=y+dy
    },'Skin',x,y,true,get(side+' upper eyelid').material.userData.formaEye)
    return result
   }
   for(let i=0;i<=36;i++){
    const overlap=closed(lower,i)-closed(upper,i)
    assert.ok(overlap>=-.001&&overlap<.11,'continuous blink at '+side+' '+i)
   }
   for(const part of ['iris','pupil']){
    const {index,attributes:{position:p}}=get(side+' '+part).geometry
    const a=new Vector3(),b=new Vector3(),c=new Vector3()
    for(let i=0;i<index.count;i+=3){
     a.fromBufferAttribute(p,index.getX(i))
     b.fromBufferAttribute(p,index.getX(i+1))
     c.fromBufferAttribute(p,index.getX(i+2))
     if(b.sub(a).cross(c.sub(a)).z<=0)assert.fail('collapsed or reversed '+part+' triangle '+i)
    }
   }
  }
 }
})

test('a portable Portrait retains Photo lighting, vertex colors and animated facial detail',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class {async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const settings={...portrait,height:1.69,eyes:'#587356'}
 const model=bodyModel(settings)
 const bytes=await new GLTFExporter().parseAsync(model,{binary:true})
 const asset={key:crypto.randomUUID()+'.glb',size:bytes.byteLength}
 const actor=newAssembly([],{provider:'local',stage:3,bodySettings:settings,asset})
 actor.lighting={preset:'photo',exposure:-.2}
 const blob=await portableBlob(portableContent(actor),async()=>bytes)
 const {project}=await previewPortable(blob)
 const file=project.files[0]
 assert.match(file.name,/body portrait/)
 assert.deepEqual(file.bodySettings,settings)
 assert.deepEqual(project.lighting,actor.lighting)
 const walk=await walkingBody(bytes,settings)
 const ready=await new GLTFLoader().parseAsync(walk,'')
 assert.equal(bodyTriangles(ready.scene),bodyTriangles(model))
 const neutral={eyeBlinkLeft:0,jawOpen:0}
 const take=await retargetMotion(walk,{...file,walkCycle:true},{body:false,frames:[null,null,null],
  duration:1,fps:3,face:[neutral,{eyeBlinkLeft:1,jawOpen:.65},neutral]})
 const {scene,animations}=await new GLTFLoader().parseAsync(take,'')
 const mixer=new AnimationMixer(scene)
 mixer.clipAction(animations[0]).play()
 mixer.setTime(1/3)
 const seen=new Set()
 scene.traverse(m=>{
  const part=m.material?.name
  if(!['Skin','Lips','Iris','Brows','Pupil'].includes(part))return
  const {position,color}=m.geometry.attributes
  assert.ok(m.isSkinnedMesh&&color.normalized&&color.count===position.count)
  if(part==='Skin')assert.equal(m.material.userData.formaPortrait,'skin-v1')
  if(part==='Lips')assert.equal(m.material.userData.formaPortrait,'lip-v1')
  if(part==='Pupil'){
   const index=m.morphTargetDictionary.eyeBlinkLeft
   assert.ok(m.morphTargetInfluences[index]>.99)
   const dz=m.geometry.morphAttributes.position[index]
   assert.ok(dz.array.some(v=>v<-.007*settings.height/1.78),'Portrait blink clears the curved eye')
  }
  seen.add(part)
 })
 assert.equal(seen.size,5)
 assert.ok(scene.getObjectByName('OralInterior'))
})
