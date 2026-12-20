import assert from 'node:assert/strict'
import test from 'node:test'
import {AnimationClip,Bone,Group,OrthographicCamera,VectorKeyframeTrack} from 'three'
import {projectRig,skeletonSegments} from '../src/walkSkeleton.js'
import {character,initialView,motionSources} from '../src/model.js'
import {walkPlayback} from '../src/walkPlayback.js'

test('flattened Brandon bones use their own animated axes and stretch, without bridging unrelated joints',()=>{
 const body=new Group(),camera=new OrthographicCamera(-1,1,1,-1,.01,10)
 camera.position.z=4
 camera.updateMatrixWorld()
 const arm=new Bone(),head=new Bone()
 arm.userData.name='DEF-upper_arm.L.001'
 head.userData.name='DEF-spine.006'
 body.add(arm,head)
 const segments=skeletonSegments(body)
 assert.equal(segments.length,2)
 const limb=segments.find(s=>s.side==='L')
 const skull=segments.find(s=>s.side==='center')
 body.position.x=.1
 arm.rotation.z=-Math.PI/2
 arm.scale.y=1.2
 body.updateMatrixWorld(true)
 projectRig(segments,camera,1000,1000)
 assert.equal(limb.a.x,550)
 assert.ok(Math.abs(limb.b.x-(550+500*1.2*.128854))<.001)
 assert.equal(limb.b.y,500)
 assert.ok(Math.abs(skull.b.y-(500-500*.160212))<.001)
 arm.position.y=.5
 body.updateMatrixWorld(true)
 projectRig(segments,camera,1000,1000)
 assert.equal(limb.a.y,250)
 assert.equal(skull.a.y,500)
})

test('the local skeleton connects real child pivots and excludes its floor root',()=>{
 const root=new Bone(),hip=new Bone(),leg=new Bone()
 root.name='Root';hip.name='Hips';leg.name='RightUpperLeg'
 root.add(hip);hip.add(leg)
 const links=skeletonSegments(root)
 assert.equal(links.length,1)
 assert.equal(links[0].side,'R')
 assert.equal(links[0].bone,hip)
 assert.equal(links[0].child,leg)
})

test('Motion offers an enabled local walk alongside reference clips without a studio library',()=>{
 const walk={type:'glb',key:'walk.glb',enabled:true,kind:'Body',generatedBy:'local',walkCycle:true}
 const reference={type:'mp4',key:'reference.mp4',name:'Reference'}
 const p={...character('Walking'),stage:5,active:walk.key,files:[
  reference,{...walk,key:'hidden.glb',enabled:false},{...walk,key:'static.glb',walkCycle:false},
  {...walk,key:'other.glb',generatedBy:'meshy'},walk,
 ]}
 assert.equal(initialView(p),'Motion')
 assert.deepEqual(motionSources(p,{}),[[walk.key,'Forma Walk'],[reference.key,reference.name]])
 assert.deepEqual(motionSources({...p,source:'brandon'},{moves:true}),[['rig','Rig preview'],[reference.key,reference.name]])
})

test('walk playback uses the saved clip length, supports backwards scrubbing and restores the bind pose',()=>{
 const root=new Group(),foot=new Bone()
 root.add(foot)
 foot.name='LeftFoot'
 foot.position.z=.15
 assert.throws(()=>walkPlayback(root),/no playable/)
 root.animations.push(new AnimationClip('Forma Walk',1.2,[
  new VectorKeyframeTrack('LeftFoot.position',[0,.6,1.2],[0,0,.35,0,.1,-.35,0,0,.35])
 ]))
 const player=walkPlayback(root)
 assert.equal(player.duration,1.2)
 for(const [t,z] of [[0,.35],[.6,-.35],[.3,0],[1.2,.35]]){
  player.seek(t)
  assert.ok(Math.abs(foot.position.z-z)<1e-6)
 }
 player.dispose()
 assert.equal(foot.position.z,.15)
})
