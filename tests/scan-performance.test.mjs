import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {Group,PerspectiveCamera,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {scanPeople,scanProjects,replacePerformance,followsPortrait} from '../src/scanPeople.js'
import {scanMeeting} from '../src/scanMeeting.js'
import {isScanPortrait} from '../src/scanPortrait.js'
import {performanceSeconds,scanDefaults,scanSettings,scanExpressions,strideLength,walkDistance} from '../src/scanPerformance.js'
import {rigScan,animateScan} from '../src/scanRig.js'
import {acting} from '../src/scanActing.js'
import {anatomy,jointsFor,parentOf,scanHandPoint} from '../src/scanAnatomy.js'
import {motionSolver} from '../src/scanMotion.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'
import {portableContent,portableBlob,previewPortable,portableEstimate} from '../src/portableProject.js'
import {scenePlayback} from '../src/sceneBuild.js'
import {frameScan} from '../src/scenePlacement.js'
import {directorDuration} from '../src/director.js'
import {pathAt,takeLibrary,defaultBehavior,defaultPhysics} from '../src/choreography.js'
import {createChoreography} from '../src/sceneChoreography.js'
import {readRig} from '../src/choreographyRig.js'
import {applyBehavior} from '../src/actorBehavior.js'
import {applyDrive} from '../src/drive.js'
import {expressionTracks} from '../src/expressionTracks.js'
import {inspectMotionRig} from '../src/retargetMotion.js'
import {fingerTracks} from '../src/fingerMotion.js'
import {digits,phalanges} from '../src/slateDigits.js'
import {roundSeal} from '../src/scanLips.js'
import {detailFocus} from '../src/scanDetail.js'
import {motionSources} from '../src/model.js'
import {walkPlayback,scanGroundShadow} from '../src/walkPlayback.js'

const walking={...scanDefaults,body:'walk'}
const frozen={body:'still',expression:'neutral',blink:false,breathe:false}
const options=()=>({key:crypto.randomUUID()+'.glb',size:4096})

test('the shared portrait keeps separate clocks, gaze targets, camera cuts and editable actors on import',async()=>{
 assert.equal(portableEstimate(portableContent(scanMeeting(116691344,112978092).scene)).blocked,false)
 const {scene,juniper,slate}=scanMeeting(4096,4096)
 const data=new Map([[juniper.active,11],[slate.active,22]])
 const blob=await portableBlob(portableContent(scene),f=>new Uint8Array(4096).fill(data.get(f.key)))
 const {project,entries}=await previewPortable(blob)
 assert.equal(entries.length,2)
 assert.notEqual(entries[0].sha256,entries[1].sha256)
 assert(isScanPortrait(project))
 assert.equal(directorDuration(project),performanceSeconds)
 assert.equal(scenePlayback(project).duration,performanceSeconds)
 assert.equal(project.director.shots.filter(s=>s.move==='cut').length,4)
 const [a,,b]=project.instances
 assert.equal(a.id,project.active)
 assert.equal(a.performance.behavior.targetId,b.id)
 assert.equal(b.performance.behavior.targetId,a.id)
 assert.notEqual(a.performance.behavior.start,b.performance.behavior.start)
 const change=replacePerformance(project,b.id,b.project.files[0].key,options(),{...scanDefaults,expression:'smile'})
 assert.deepEqual(change.instances[0],a)
 assert.deepEqual(change.instances[2].performance,b.performance)
 assert.equal(change.instances[2].project.files[0].scanMotion.expression,'smile')
 assert(!change.cameraViews&&!change.director)
})

test('walk together keeps separate grounded strides, matched tracking and editable expressions',async()=>{
 assert.equal(portableEstimate(portableContent(scanMeeting(116691344,112978092,true).scene)).blocked,false)
 const {scene}=scanMeeting(4096,4096,true)
 const blob=await portableBlob(portableContent(scene),()=>new Uint8Array(4096))
 const {project}=await previewPortable(blob)
 assert(isScanPortrait(project))
 assert.equal(directorDuration(project),performanceSeconds)
 assert.equal(scenePlayback(project).duration,performanceSeconds)
 assert.equal(project.director.shots[0].move,'linear')
 const [a,,b]=project.instances
 for(const actor of [a,b]){
  const {drive,path}=actor.performance
  assert.equal(drive.length,241)
  assert.deepEqual(path,[])
  assert.equal(actor.position[1],0)
  assert.equal(drive[0].time,0)
  assert.equal(drive.at(-1).time,8)
  assert.deepEqual(drive[0].position,[0,0,0])
  assert(Math.abs(drive.at(-1).position[2]-8.144)<.00002)
  assert(drive.every((f,i)=>f.position[1]===0&&f.air===0&&f.pace>0&&(!i||f.phase>drive[i-1].phase)))
  assert(!followsPortrait(project,actor,actor.project.files[0]))
 }
 assert.notEqual(a.performance.drive[0].phase,b.performance.drive[0].phase)
 assert.notEqual(a.performance.drive[30].pace,b.performance.drive[30].pace)
 assert(a.performance.drive.every((f,i)=>Math.abs(f.position[2]-b.performance.drive[i].position[2])<.49))
 const changed=replacePerformance(project,a.id,a.project.files[0].key,options(),{...scanDefaults,expression:'concern'})
 assert.deepEqual(changed.instances[0].performance,a.performance)
 assert.deepEqual(changed.instances[2],b)
 assert(!changed.cameraViews&&!changed.director)
})

test('a scan performance validates editable controls and preserves old files',()=>{
 assert.equal(scanSettings(null),null)
 for(const value of [{body:'run'},{expression:'run'},{blink:1},{breathe:undefined},{mouth:'unknown'},
  {hands:{Right:{gesture:'unknown'}}},{hands:{Left:{gesture:'custom',index:500}}}])
  assert.equal(scanSettings({...walking,...value}),null)
 assert.deepEqual(scanSettings({...walking,alias:'custom'}),walking)
 const {actor}=scanProjects('Slate',47,walking)
 actor.files[0].scanMotion.expression='run'
 assert.throws(()=>portableContent(actor),/Invalid scan performance/)
 actor.files[0].scanMotion={...walking}
 actor.files[0].name='Custom.glb'
 assert.throws(()=>portableContent(actor),/Invalid scan performance/)
})

for(const [name,id] of Object.entries(scanPeople)){
 const first=name==='Juniper'
 test(name+' has independent breathing, expression, gaze and asymmetric blinks on a seamless clock',()=>{
  const solve=motionSolver(name,frozen)
  const breathe=motionSolver(name,{...frozen,breathe:true})
  const breaths=[],blinkFrames=[]
  for(let i=0;i<480;i++){
   const time=i/60,still=solve(time),live=breathe(time)
   assert(still.weights.every(v=>!v)&&still.lids.every(v=>!v))
   assert(live.weights.every(v=>!v)&&live.lids.every(v=>!v))
   assert.deepEqual(live.pose.Hips.position,still.pose.Hips.position)
   assert.equal(still.pose.Ribs.scale.z,1)
   breaths.push(live.pose.Ribs.scale.z)
   const {lids}=acting(name,{...frozen,blink:true},time)
   if(lids[0]===1&&lids[3]===1)blinkFrames.push(i)
  }
  assert(Math.max(...breaths)>1.034&&Math.min(...breaths)===1)
  assert.equal(blinkFrames.filter((f,i)=>f!==blinkFrames[i-1]+1).length,first?4:3)
  const mid=acting(name,scanDefaults,first?.857:1.4).lids
  assert(mid[0]>.25&&mid[0]>mid[3]&&mid[1]>.8)
  for(const expression of scanExpressions){
   const state={...scanDefaults,expression}
   assert.deepEqual(acting(name,state,8),acting(name,state,0))
   const sample=acting(name,state,first?2.2:2.9).weights
   assert(sample.every(n=>n>=0&&n<=1))
   if(expression==='smile')assert(sample[0]>.74&&sample[1]>.74&&sample[2]>.55)
   if(expression==='attentive')assert(sample[5]>.4)
   if(expression==='concern')assert(sample[3]>.46&&sample[8]>.43)
   if(expression==='neutral')assert(sample.slice(0,9).every(v=>v===0))
  }
 })

 test(name+' uses an articulated body and preserves segment lengths at every seek',()=>{
  const b=anatomy(name)
  const joints=jointsFor(name)
  for(const body of ['idle','walk']){
   const poseAt=motionSolver(name,{...scanDefaults,body})
   assert.deepEqual(poseAt(0),poseAt(performanceSeconds))
   const span=key=>{
    const a=poseAt(0).pose[key],b=poseAt(.667).pose[key]
    return b.position.distanceTo(a.position)
   }
   assert(span('Head')>2&&span('RightHand')>1)
   // Allow the ankle to rotate forward around the toe on push-off.
   if(body==='walk')for(const foot of ['LeftFoot','RightFoot'])
    assert(Math.abs(span(foot)-strideLength(name)/2)<30)
   const angles=[[],[]],distances=[]
   const rest=poseAt(0).pose
   for(let i=0;i<480;i++){
    const {pose}=poseAt(i/60)
    for(const k of joints)assert(Math.abs(pose[k].world.length()-1)<1e-6)
    for(const [leg,side] of ['Right','Left'].entries()){
     const hip=pose[side+'UpperLeg'],knee=pose[side+'LowerLeg'],ankle=pose[side+'Foot']
     for(const part of ['LowerLeg','Foot']){
      const key=side+part
      assert(pose[key].translation.distanceTo(rest[key].translation)<1e-6)
     }
     const thigh=knee.position.clone().sub(hip.position)
     const calf=ankle.position.clone().sub(knee.position)
     angles[leg].push(thigh.angleTo(calf)*180/Math.PI)
    }
    {
     const {LeftHand:left,RightHand:right}=pose
     distances.push(left.position.distanceTo(right.position))
     for(const key of joints.filter(k=>/Arm|Hand/.test(k))){
      const length=new Vector3(...b[key]).distanceTo(new Vector3(...b[parentOf[key]]))
      assert(Math.abs(length-pose[key].position.distanceTo(pose[parentOf[key]].position))<1e-6,key)
     }
    }
   }
   assert(Math.max(...distances)-Math.min(...distances)>30)
   if(body==='walk')for(const track of angles){
    assert(Math.min(...track)>5&&Math.min(...track)<14)
    assert(Math.max(...track)>48&&Math.max(...track)<65)
    assert(track.every((angle,i)=>Math.abs(angle-track.at(i-1))<4))
   }
  }
 })

 test(name+' swaps only the selected copy and preserves edited cameras and paths',async()=>{
  const {actor,scene}=scanProjects(name,4096)
  const old=actor.active,item=scene.instances[0]
  const change=replacePerformance(scene,item.id,old,options(),walking)
  assert(followsPortrait(scene,item,item.project.files[0]))
  assert.notDeepEqual(scene.instances[1].project.environment.grove,change.instances[1].project.environment.grove)
  assert.equal(scene.instances[0].project.files[0].key,old)
  assert.equal(actor.files[0].walkCycle,undefined)
  const updated={...scene,...change}
  assert.equal(directorDuration(updated),8)
  assert.equal(scenePlayback(updated).duration,8)
  const copy=change.instances[0],key=copy.project.files[0].key
  assert.notEqual(key,old)
  assert.deepEqual(motionSources(copy.project,{}),[[key,name]])
  assert.equal(takeLibrary(copy,[],[])[0].duration,8)
  assert.equal(pathAt(copy.performance.path,8).position[2],walkDistance(name)/2)
  const archive=await portableBlob(portableContent(updated),async()=>new Uint8Array(4096))
  const {project}=await previewPortable(archive)
  assert.deepEqual(project.instances[0].project.files[0].scanMotion,walking)
  assert.equal(project.instances[0].project.files[0].fingerRig,true)
  const restored=replacePerformance(project,copy.id,key,options(),null)
  assert.equal(restored.instances[0].project.files[0].walkCycle,undefined)
  assert.equal(restored.instances[0].project.files[0].fingerRig,undefined)
  assert.equal(restored.instances[0].performance?.path,undefined)
  assert.equal(directorDuration({...project,...restored}),4)
  assert.deepEqual(restored.instances[1].project.environment.grove,scene.instances[1].project.environment.grove)
  updated.cameraViews[0].position[1]+=.05
  assert(!followsPortrait(updated,copy,copy.project.files[0]))
  const custom=replacePerformance(updated,copy.id,key,options(),scanDefaults)
  assert(!custom.cameraViews&&!custom.director)
  assert.deepEqual(custom.instances[0].performance,copy.performance)
 })

 test(name+' plays a portable skinned GLB with closing lids and planted steps at Director frame times',async()=>{
  const load=file=>readFile(new URL('../src/scans/'+file,import.meta.url))
  const source=await load(id+'.glb'),atlas=await load(name+'-lids.jpg')
  const model=rigScan(name,source.buffer,atlas)
  const bytes=animateScan(name,model,walking),{json:g,bin}=readMotionGLB(bytes)
  const {scene}=scanProjects(name,bytes.byteLength,walking)
  const support=inspectMotionRig(bytes,scene.instances[0].project.files[0])
  assert(support.body&&support.face&&support.lipSync&&support.tongue&&support.useAudio)
  assert.equal(support.fingers,true)
  assert.deepEqual(support.handSides,['Left','Right'])
  assert.equal(portableEstimate(portableContent(scene)).blocked,false)
  assert.match(g.asset.copyright,/Digital Reality Lab.*CC BY 4\.0/)
  assert.deepEqual(g.asset.extras.scanMotion,walking)
  assert.equal(g.animations.length,1)
  assert.deepEqual(g.skins[0].joints.map(i=>g.nodes[i].name),jointsFor(name))
  assert.equal(g.images.length,2)
  for(const view of g.bufferViews)assert(view.byteOffset%4===0&&view.byteOffset+view.byteLength<=bin.length)
  for(const mesh of g.meshes){
   const {attributes:a}=mesh.primitives[0]
   const raw=(index,Type,width)=>{
    const acc=g.accessors[index],buffer=g.bufferViews[acc.bufferView]
    return new Type(bin.buffer,bin.byteOffset+buffer.byteOffset+(acc.byteOffset??0),acc.count*width)
   }
   const normals=raw(a.NORMAL,Float32Array,3)
   for(let j=0;j<normals.length;j+=3){
    const length2=normals[j]**2+normals[j+1]**2+normals[j+2]**2
    if(!(Math.abs(length2-1)<.0002))assert.fail('Invalid normal on '+mesh.name)
   }
   const indices=raw(mesh.primitives[0].indices,Uint32Array,1)
   for(let j=0;j<indices.length;j+=3){
    const x=indices[j],y=indices[j+1],z=indices[j+2]
    if(x===y||x===z||y===z||Math.max(x,y,z)>=g.accessors[a.POSITION].count)assert.fail('Invalid triangle on '+mesh.name)
   }
   const weights=g.accessors[a.WEIGHTS_0],view=g.bufferViews[weights.bufferView]
   assert.equal(weights.count,g.accessors[a.POSITION].count)
   assert.equal(weights.normalized,true)
   const w=new Uint16Array(bin.buffer,bin.byteOffset+view.byteOffset,weights.count*4)
   for(let j=0;j<w.length;j+=4)if(w[j]+w[j+1]+w[j+2]+w[j+3]!==65535)assert.fail('Invalid weights on '+mesh.name)
   if(mesh.name==='Hands'||mesh.name==='Nails'){
    const joint=raw(a.JOINTS_0,Uint8Array,4),used=new Set()
    for(let i=0;i<w.length;i++)if(w[i])used.add(g.nodes[g.skins[0].joints[joint[i]]].name)
    for(const side of ['Left','Right'])for(const digit of digits){
     const links=mesh.name==='Nails'?[3]:[1,2,3]
     for(const i of links)assert(used.has(side+'Hand'+digit+i),mesh.name+' missing '+side+digit+i)
    }
   }
  }
  // Use the same texture-free sampling copy as the scene baker.
  delete g.images
  delete g.textures
  g.materials=g.materials.map(({name})=>({name}))
  const {scene:root,animations}=await new GLTFLoader().parseAsync(writeMotionGLB(g,[bin],bin.byteLength),'')
  {
   // Send a single distal landmark off-axis at a time. Check independence
   // on the reloaded skin, including the opposite thumb and all knuckles.
   const sides=['Right','Left']
   const keys=sides.flatMap(side=>digits.map(d=>side+'Hand'+d+'3'))
   const hands={}
   for(const [i,side] of sides.entries()){
    const sign=i?1:-1
    hands[side]=[null,...keys].map(active=>{
     const points=[anatomy(name)[side+'Hand']]
     for(const digit of digits){
      const ray=phalanges[digit].map(p=>scanHandPoint(name,sign,p))
      if(active===side+'Hand'+digit+'3')ray[3][0]-=sign*31
      points.push(...ray)
     }
     return points.map(p=>p.map(n=>n*.001))
    })
   }
   const tracks=fingerTracks(root,{hands},hands.Left.map((_,i)=>i/24))
   assert.equal(tracks.length,30)
   for(const [i,key] of keys.entries()){
    const moved=tracks.filter(({values})=>values.slice(0,4).some((v,j)=>Math.abs(values[4*i+4+j]-v)>1e-5))
    assert.deepEqual(moved.map(track=>track.name),[key+'.quaternion'])
   }
  }
  root.animations=animations
  const stage=new Group(),player=walkPlayback(root,stage)
  assert.equal(player.duration,8)
  assert.equal(stage.children.length,1)
  // The Shadows setting adds and removes the foot shadows without reloading the walk.
  player.castOn(null)
  assert.equal(stage.children.length,0)
  player.castOn(stage)
  player.castOn(stage)
  assert.equal(stage.children.length,1)
  const lids=root.getObjectByName('Eyelids'),face=root.getObjectByName('Expression')
  const rim=root.getObjectByName('OralRim'),bite=root.getObjectByName('OralInterior')
  assert(rim?.isSkinnedMesh&&bite?.isSkinnedMesh)
  if(first)assert(root.getObjectByName('Knit_cuffs'))
  assert(root.getObjectByName('Nails')&&root.getObjectByName('Hands'))
  const weight=(mesh,key)=>mesh.morphTargetInfluences[mesh.morphTargetDictionary[key]]
  player.seek(first?55/60:88/60)
  for(const side of ['Right','Left'])assert(weight(lids,'eyeBlink'+side)>.99999)
  player.seek(first?2.22:2.85)
  assert(weight(face,'mouthSmileLeft')>.7)
  assert(weight(face,'jawOpen')>.2)
  assert.equal(weight(face,'jawOpen'),weight(bite,'jawOpen'))
  assert.deepEqual(face.morphTargetInfluences,rim.morphTargetInfluences)
  const focus=detailFocus('Mouth',root,1)
  assert(focus.target.y>1.4&&focus.target.y<1.7)
  for(const side of ['Left','Right']){
   const target=detailFocus(side+'Hand',root,1).target
   const wrist=root.getObjectByName(side+'Hand').getWorldPosition(new Vector3())
   assert(Math.abs(target.distanceTo(wrist)-(first?.07576:.09072))<.0001)
  }
  const vowel={jawOpen:.35,mouthPucker:.24,mouthFunnel:.53,tongueUp:.17}
  const speech=expressionTracks(root,[vowel],new Float32Array([0]))
  for(const mesh of [face,rim,bite]){
   const tr=speech.find(t=>t.name===mesh.uuid+'.morphTargetInfluences')
   assert(tr)
   assert.equal(tr.values[mesh.morphTargetDictionary.jawOpen],Math.fround(vowel.jawOpen))
   if(mesh!==bite)assert.equal(tr.values[mesh.morphTargetDictionary.roundSeal],Math.fround(roundSeal(vowel)))
   else assert.equal(tr.values[mesh.morphTargetDictionary.tongueUp],Math.fround(vowel.tongueUp))
  }
  player.seek(0)
  assert(weight(face,'mouthSmileLeft')<.08)
  assert(weight(lids,'eyeBlinkRight')<.03)
  const mesh=root.getObjectByName('Outsoles'),p=mesh.geometry.attributes.position
  const feet=[[],[]]
  for(let v=0;v<p.count;v++)if(p.getY(v)===0)feet[+(p.getX(v)>(first?.035:0))].push(v)
  const extremes=feet.map(list=>{
   list.sort((a,b)=>p.getZ(a)-p.getZ(b))
   return [list[0],list.at(-1)]
  })
  const plant=[null,null]
  let ground=0,slide=0
  for(let frame=0;frame<192;frame++){
   player.seek(frame/24)
   const z=pathAt(scene.instances[0].performance.path,frame/24).position[2]
   for(const [i,pair] of extremes.entries()){
    const phase=(frame/32+i*.5)%1
    const points=pair.map(v=>mesh.getVertexPosition(v,new Vector3()).applyMatrix4(mesh.matrixWorld))
    const y=Math.min(...points.map(p=>p.y))
    ground=Math.max(ground,phase<.6?Math.abs(y):-y)
    const toe=points[1].z+z
    if(phase>.6)plant[i]=null
    else if(phase>=.14){
     plant[i]??=toe
     slide=Math.max(slide,Math.abs(toe-plant[i]))
    }
   }
  }
  assert(ground<.00015,'ground error '+ground)
  assert(slide<.00005,'planted toe slide '+slide)
  const rig=readRig(root),carrier=new Group(),item=scene.instances[0]
  carrier.add(root)
  const entry={root:carrier,item},sample=()=>{}
  for(const close of [true,false]){
   const camera=new PerspectiveCamera(26,.8)
   const orbit={target:new Vector3(),update(){camera.lookAt(this.target);camera.updateMatrixWorld()}}
   const focus=frameScan(camera,orbit,carrier,close)
   assert(focus)
   assert(focus.anchor.y>(close?1.5:.8)&&focus.anchor.y<(close?1.8:1))
   const distance=camera.position.distanceTo(orbit.target)
   if(close)assert(distance<1.4)
   else assert(distance>4.5)
   carrier.position.z+=walkDistance(name)
   assert(Math.abs(focus.point().z-focus.anchor.z-walkDistance(name))<1e-5)
   carrier.position.z=0
  }
  // Optional balance/planting must respect the scan's fitted boot centres.
  // The body already includes heel and toe roll during every stance.
  const live=createChoreography()
  const balanced={root:carrier,item:{...item,performance:{...item.performance,physics:defaultPhysics()}}}
  const entries=new Map([[item.id,balanced]])
  for(const frame of [19,7,30,84,37,168,133,161,116,62,0,7]){
   const time=frame/24
   player.seek(time)
   const z=pathAt(item.performance.path,time).position[2]
   const ankles=['RightFoot','LeftFoot'].map(key=>rig.find(key))
   const points=ankles.map(a=>a.getWorldPosition(new Vector3()).add(new Vector3(0,0,z)))
   live.apply(entries,time)
   for(const [index,ankle] of ankles.entries()){
    const delta=ankle.getWorldPosition(new Vector3()).distanceTo(points[index])
    assert(delta<.0004,'physics moved a planted shoe by '+delta+' at '+frame)
   }
   live.restore()
  }
  live.dispose()
  // Match the live player and a recorded drive sampled out of order.
  const feetOnFloor=scanGroundShadow(carrier,stage)
  for(const [pace,crouch,air] of [[1,0,0],[2,0,0],[0,1,0],[0,0,1],[0,0,0]]){
   const drive=Array.from({length:41},(_,i)=>({time:i/40,phase:i/40,position:[0,air*.4,i*.032],
    yaw:i/40*32,pace,crouch,air}))
   for(const time of [.75,.1,.37,.5,0]){
    player.seek(time)
    const blink=weight(lids,'eyeBlinkLeft')
    applyDrive(entry,rig,drive,time,sample)
    feetOnFloor.update()
    const samples=stage.children.at(-1).material.uniforms.contacts.value
    assert(samples.every(v=>Math.abs(v.x)<.36&&Math.abs(v.z)<1.05&&v.y>-.001))
    assert.equal(weight(lids,'eyeBlinkLeft'),blink)
    if(crouch)assert(rig.find('Hips').position.y<.76)
    {
     const hand=side=>rig.find(side+'Hand').getWorldPosition(new Vector3())
     const distance=hand('Left').distanceTo(hand('Right'))
     assert(distance>(first?.365:.43)&&distance<1.2,'wrist distance '+distance)
     const rest=anatomy(name)
     for(const side of ['Left','Right']){
      const length=new Vector3(...rest[side+'Hand']).distanceTo(new Vector3(...rest[side+'LowerArm']))
      const elbow=rig.find(side+'LowerArm').getWorldPosition(new Vector3())
      assert(Math.abs(hand(side).distanceTo(elbow)-length/1000)<1e-6)
     }
    }
   }
  }
  feetOnFloor.dispose()
  player.seek(0)
  applyBehavior(entry,rig,{...defaultBehavior(0),blink:.5},.85,null,sample)
  assert.equal(weight(lids,'eyeBlinkRight'),.5)
  assert.equal(weight(lids,'lidArcRight'),1)
  const tracks=expressionTracks(root,[{eyeBlinkLeft:.5,eyeBlinkRight:1}],new Float32Array([0]))
  const blinkTrack=tracks.find(t=>t.name===lids.uuid+'.morphTargetInfluences')
  assert.equal(blinkTrack.values[lids.morphTargetDictionary.lidArcLeft],1)
  assert.equal(blinkTrack.values[lids.morphTargetDictionary.lidArcRight],0)
  player.dispose()
  assert.equal(stage.children.length,0)
 })
}
