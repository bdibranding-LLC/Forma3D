import test from 'node:test'
import assert from 'node:assert/strict'
import {Group,Quaternion,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {OBJExporter} from 'three/addons/exporters/OBJExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyDefaults} from '../src/bodyOptions.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {fitArms,armSolver} from '../src/armRig.js'
import {armAsset} from '../src/armAssets.js'
import {armSettings,armPresets,setPose,samplePose} from '../src/slatePoses.js'
import {digits} from '../src/slateDigits.js'
import {armTarget,armProject,updateArms} from '../src/armProjects.js'
import {motionSources,character} from '../src/model.js'
import {newAssembly} from '../src/generatedModel.js'
import {sceneProject,addInstance} from '../src/sceneModel.js'
import {portableBlob,portableContent,previewPortable} from '../src/portableProject.js'
import {scanHasHands,scanDefaults,loopSeconds} from '../src/scanPerformance.js'
import {scanProjects,replacePerformance} from '../src/scanPeople.js'
import {previewArms,paintScan,scanDraft} from '../src/scanPreview.js'
import {walkPlayback} from '../src/walkPlayback.js'
import {readMotionGLB} from '../src/motionGLB.js'
import {inspectMotionRig,performanceClip} from '../src/retargetMotion.js'
import {previewDriver} from '../src/performancePreview.js'
import {readRig} from '../src/choreographyRig.js'
import {applyDrive} from '../src/drive.js'
import {scenePlayback} from '../src/sceneBuild.js'
import {detailFocus} from '../src/scanDetail.js'

const settings={...bodyDefaults,detail:'game',height:1.83,shoulders:1.08,build:1.14}
const asset=bytes=>({key:crypto.randomUUID()+'.glb',size:bytes.byteLength})
const serialize=root=>new GLTFExporter().parseAsync(root,{binary:true})
const custom={gesture:'custom',...armPresets.palm}
const point={gesture:'point'}
const right=setPose(custom,120,{...custom,index:92})
const value={body:'walk',hands:{Right:right,Left:point}}
const at=(fit,settings,t=2)=>{
 const result={}
 armSolver(fit,settings)(t,(bone,q,key)=>{result[key]=q})
 return result
}
const close=(a,b,epsilon=1e-5)=>assert(a.clone().normalize().angleTo(b.clone().normalize())<epsilon)
function reader(t){
 if(globalThis.FileReader)return
 globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
 t.after(()=>{delete globalThis.FileReader})
}

test('Juniper upgrades a mouth-enabled wrist-only project without changing the expression or old asset',()=>{
 const motion={...scanDefaults,expression:'concern',mouth:'laugh'}
 const project=scanProjects('Juniper',21,motion).actor,file=project.files[0]
 delete file.fingerRig
 assert.equal(scanHasHands(file),false)
 const patch=replacePerformance(project,null,file.key,asset(new Uint8Array(23)),motion)
 assert.equal(scanHasHands(patch.files[0]),true)
 assert.deepEqual(patch.files[0].scanMotion,motion)
 assert.equal(file.fingerRig,undefined)
 assert.notEqual(file.key,patch.active)
 const slate=scanProjects('Slate',21,motion).actor.files[0]
 delete slate.fingerRig
 assert.equal(scanHasHands(slate),true)
})

test('both sides of every local build support all 30 independently weighted digit joints',()=>{
 for(const [height,build,shoulders] of [[1.5,.8,1.2],[2.1,1.2,.8]]){
  const opt={...settings,height,build,shoulders}
  const {root}=rigBody(bodyModel(opt),opt)
  const mesh=root.getObjectByName('Body')
  const weighted=new Set()
  const {skinIndex,skinWeight}=mesh.geometry.attributes
  for(let i=0;i<skinIndex.count;i++)for(let k=0;k<4;k++){
   if(skinWeight.getComponent(i,k)>.2)weighted.add(mesh.skeleton.bones[skinIndex.getComponent(i,k)].name)
  }
  const fit=fitArms(root)
  assert.equal(fit.joints.size,36)
  const hands={Left:custom,Right:custom},base=at(fit,{body:'idle',hands})
  for(const side of ['Left','Right'])for(const digit of digits){
   const changed={...custom,[digit.toLowerCase()]:92}
   const pose=at(fit,{body:'idle',hands:{...hands,[side]:changed}})
   for(const key in pose){
    if(key.startsWith(side+'Hand'+digit)){
     assert(weighted.has(key),key)
     assert(base[key].angleTo(pose[key])>.01,key)
    }else assert.deepEqual(pose[key],base[key])
   }
  }
  for(const part of ['arm','fingers']){
   const mixed=at(fit,{body:'walk',hands:{Right:{...right,part}}})
   const auto=at(fit,{body:'walk'})
   const forced=at(fit,{body:'walk',hands:{Right:right}})
   for(const key in mixed){
    const overridden=key.startsWith('Right')&&/Hand.+/.test(key)===(part==='fingers')
    assert.deepEqual(mixed[key],(overridden?forced:auto)[key])
   }
  }
 }
})

test('wrist keys allow lateral motion on top of automatic arms, including keys saved before tilt existed',()=>{
 const old={...custom,gesture:'custom'}
 delete old.tilt
 const tilted={...old,tilt:24}
 const hand=setPose(old,120,tilted)
 assert.equal(samplePose(hand,60).tilt,12)
 assert.equal(samplePose(hand,120).tilt,24)
 assert.equal(samplePose(hand,300).tilt,12)
 const {root}=rigBody(bodyModel(settings),settings)
 const fit=fitArms(root)
 for(const part of ['hand','wrist']){
  const motion={body:'walk',hands:{Left:{...hand,part}}}
  assert.deepEqual(armSettings(motion),motion)
  const baked=at(fit,motion),baseline=at(fit,{body:'walk'})
  const straight=at(fit,{...motion,hands:{Left:{...old,part}}})
  for(const key in baked){
   if(key==='LeftHand'){
    assert(Math.abs(baked[key].angleTo(straight[key])-24*Math.PI/180)<1e-5)
   }else assert.deepEqual(baked[key],straight[key],key)
   if(key.startsWith('Right')||key==='LeftUpperArm'||(part==='wrist'&&/^LeftHand.+/.test(key)))
    assert.deepEqual(baked[key],baseline[key],key)
  }
  if(part==='hand')assert(baked.LeftHandIndex1.angleTo(baseline.LeftHandIndex1)>.03)
  assert.deepEqual(at(fit,motion,0),at(fit,motion,8))
 }
})

test('rotated and scaled rigs use their own arm axes and palms',()=>{
 const {root}=rigBody(bodyModel(settings),settings)
 const a=at(fitArms(root),value)
 root.rotation.set(.53,-1.1,.22)
 root.scale.setScalar(.01)
 const b=at(fitArms(root),value)
 for(const key in a)close(a[key],b[key])
})

test('generated walk, native preparation and saved performance keep distinct skeleton contracts',async t=>{
 reader(t)
 const bytes=await serialize(bodyModel(settings))
 const standard=readMotionGLB(await walkingBody(bytes,settings)).json
 const adapter=readMotionGLB(await walkingBody(bytes,settings,{native:true})).json
 assert.equal(adapter.skins[0].joints.length,22)
 assert.equal(standard.skins[0].joints.length,52)
 const fingers=standard.animations[0].channels.filter(c=>/Hand.+/.test(standard.nodes[c.target.node].name))
 assert.equal(fingers.length,30)
})

test('auto-rig fits all fingers on a static GLB or OBJ without repositioning the source',async t=>{
 reader(t)
 const model=bodyModel(settings)
 for(const type of ['glb','obj']){
  const bytes=type==='glb'?await serialize(model):new TextEncoder().encode(new OBJExporter().parse(model)).buffer
  const copy=bytes.slice(0)
  const file={type,kind:'Body',name:'Visitor.'+type,enabled:true}
  const output=await armAsset({file,bytes,value:{...value,body:'idle'}})
  assert.deepEqual(bytes,copy)
  assert.deepEqual(inspectMotionRig(output,file).handSides,['Left','Right'])
  const {scene,animations}=await new GLTFLoader().parseAsync(output,'')
  const used=new Set()
  scene.traverse(m=>{
   if(!m.isSkinnedMesh)return
   const {skinWeight,skinIndex}=m.geometry.attributes
   for(let i=0;i<skinWeight.count;i++){
    let sum=0
    for(let j=0;j<4;j++){
     const w=skinWeight.getComponent(i,j),id=skinIndex.getComponent(i,j)
     if(w>.25&&id>=22)used.add(m.skeleton.bones[id])
     sum+=w
    }
    assert(Math.abs(sum-1)<1e-5)
   }
  })
  assert.equal(used.size,30)
  const armChannels=animations[0].tracks.filter(t=>/Hand|UpperArm|LowerArm/.test(t.name))
  assert.equal(armChannels.length,36)
  const chest=animations[0].tracks.find(t=>t.name==='Chest.quaternion')
  assert.notDeepEqual(chest.values.slice(0,4),chest.values.slice(240,244))
  assert.deepEqual(chest.values.slice(0,4),chest.values.slice(-4))
 }
})

test('a saved loop can be keyed again, previewed, driven and shared without altering the original or other actor',async t=>{
 reader(t)
 const bytes=await serialize(bodyModel(settings))
 const project=newAssembly([],{provider:'local',stage:3,bodySettings:settings,asset:asset(bytes)})
 const file=armTarget(project),data=await armAsset({file,bytes,value})
 const edit=armProject([project],project,file,asset(data),value)
 const body=armTarget(edit)
 assert.equal(edit.stage,5)
 assert.equal(body.armMotion.hands.Right.keys[0].frame,120)
 assert.equal(loopSeconds(body),8)
 assert.deepEqual(motionSources(edit,{}),[[body.key,body.name]])
 assert.equal(file.walkCycle,undefined)
 const changed={...value,hands:{...value.hands,Right:{gesture:'fist'}}}
 const update=await armAsset({file:body,bytes:data,value:changed})
 assert(Math.abs(update.byteLength-data.byteLength)<2048)
 const a=readMotionGLB(data),b=readMotionGLB(update)
 assert.deepEqual(a.json.skins,b.json.skins)
 assert.deepEqual(a.json.meshes,b.json.meshes)
 assert.deepEqual(b.json.asset.extras.armMotion,changed)
 const stage=sceneProject('Two')
 for(const x of [-.6,.6])Object.assign(stage,addInstance(stage,edit,[x,0,0]))
 const [one,two]=stage.instances
 const patch=updateArms(stage,one.id,body.key,asset(update),changed)
 assert.equal(patch.instances[1],two)
 assert.equal(armTarget(two.project).key,body.key)
 assert.deepEqual(armTarget(patch.instances[0].project).armMotion,changed)
 const edited={...stage,...patch}
 assert.equal(scenePlayback(edited).duration,8)
 const blob=await portableBlob(portableContent(edited),f=>new Uint8Array(f.key===body.key?data:update))
 const archive=await previewPortable(blob)
 assert.deepEqual(archive.project.instances.map(i=>armTarget(i.project).armMotion),[changed,value])
 const {scene:root,animations}=await new GLTFLoader().parseAsync(data,'')
 root.animations=animations
 const player=walkPlayback(root)
 player.seek(2)
 const get=k=>root.getObjectByName(k),key='RightHandIndex2'
 const q=get(key).quaternion.clone(),other=get('LeftHand').quaternion.clone()
 const stop=previewArms(body,one.id,{...value,hands:{...value.hands,Right:custom}})
 assert.equal(scanDraft(false),null)
 const draft=scanDraft(true)
 assert.equal(draft.itemId,one.id)
 assert.throws(()=>paintScan(draft,root,2,()=>{
  assert(get(key).quaternion.angleTo(q)>1)
  assert(get('LeftHand').quaternion.equals(other))
  throw Error('test paint')
 }),/test paint/)
 assert(get(key).quaternion.equals(q))
 stop()
 assert.equal(scanDraft(true),null)
 assert(detailFocus('RightHand',root,1).span>.2)
 const subject=new Group().add(root)
 const rig=readRig(subject)
 applyDrive({root:subject,item:one},rig,[{time:0,position:[0,0,0],yaw:0,pace:1.4,phase:.1,crouch:0,air:0}],2,()=>{})
 close(q,get(key).quaternion)
 close(other,get('LeftHand').quaternion)
 player.dispose()
})

test('recording a face-only take keeps body, wrist and individual finger keys on the same clock',()=>{
 const {root}=rigBody(bodyModel(settings),settings)
 const file={armMotion:value,bodySettings:settings}
 const capture={body:false,frames:[null,null,null,null,null],face:Array(5).fill({jawOpen:.4}),duration:2.5,fps:2}
 const clip=performanceClip(root,capture,{file,source:'local',settings})
 const pose=previewDriver(root,{body:true},undefined,undefined,file)
 for(const t of [2,.5,1,0,2]){
  pose({time:t})
  for(const key of ['LeftHand','RightHandIndex2','LeftUpperLeg']){
   const q=clip.tracks.find(track=>track.name===key+'.quaternion').createInterpolant().evaluate(t)
   close(new Quaternion().fromArray(q),root.getObjectByName(key).quaternion)
  }
 }
})

test('imported named rigs preserve skinning, hand framing and keyed edits through GLB reload',async t=>{
 reader(t)
 for(const style of ['mixamo','blender']){
  const {root}=rigBody(bodyModel(settings),settings)
  function alias(key){
   if(style==='mixamo')return 'mixamorig:'+key.replace('UpperArm','Arm').replace('LowerArm','ForeArm')
    .replace('UpperLeg','UpLeg').replace('LowerLeg','Leg')
   const side=key.match(/^(Left|Right)/)?.[0]
   if(!side)return 'DEF-'+key.toLowerCase()
   const name=key.slice(side.length).toLowerCase().replace(/^hand(\w+)(\d)$/,'f_$1.0$2')
    .replace('lowerarm','forearm').replace('upperarm','upper_arm').replace('upperleg','thigh').replace('lowerleg','shin')
   return 'DEF-'+name+'.'+side[0]
  }
  root.traverse(o=>{if(o.isBone)o.name=alias(o.name)})
  const bytes=await serialize(root),file={kind:'Body',type:'glb'}
  const settingsForClip={...value,body:'idle'}
  const output=await armAsset({bytes,file,value:settingsForClip})
  const {json}=readMotionGLB(output)
  const original=readMotionGLB(bytes).json
  assert.deepEqual(json.skins,original.skins)
  assert.deepEqual(json.meshes,original.meshes)
  const {scene,animations}=await new GLTFLoader().parseAsync(output,'')
  scene.animations=animations
  const player=walkPlayback(scene)
  player.seek(0)
  const bone=scene.getObjectByName(alias('RightHandIndex2').replace(/[:.]/g,''))
  const before=bone.quaternion.clone()
  player.seek(2)
  assert(before.angleTo(bone.quaternion)>1,style)
  for(const side of ['Left','Right'])assert(detailFocus(side+'Hand',scene,1).span>.2)
  player.dispose()
 }
})

test('invalid hand poses, missing source walks and unrelated object projects cannot claim arm controls',()=>{
 for(const hands of [{Right:{gesture:'custom',...armPresets.rest,pinky:105}},
   {Left:{gesture:'unknown'}},{Right:{...custom,keys:[{frame:480,...armPresets.fist}]}}]){
  assert.equal(armSettings({body:'idle',hands}),null)
 }
 assert.equal(armTarget({...character('Not an actor','brandon'),mode:'object'}),undefined)
 const user=character('Studio','brandon')
 assert(armTarget(user).studio)
 assert.throws(()=>armProject([],user,armTarget(user),asset(new Uint8Array(4)),{body:'native'}))
})
