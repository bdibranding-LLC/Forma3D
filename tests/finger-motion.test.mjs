import assert from 'node:assert/strict'
import test from 'node:test'
import {AnimationClip,AnimationMixer,Bone,BufferGeometry,Float32BufferAttribute,Group,Mesh,MeshStandardMaterial,Quaternion,Vector3} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {bodyModel} from '../src/bodyModel.js'
import {rigBody} from '../src/bodyRig.js'
import {walkingBody} from '../src/riggedBody.js'
import {buildRing} from '../src/ringMesh.js'
import {newRing} from '../src/rings.js'
import {bindStudio} from '../src/studioMotion.js'
import {fingerTracks,prepareFingers} from '../src/fingerMotion.js'
import {retargetMotion} from '../src/retargetMotion.js'
import {readMotionGLB} from '../src/motionGLB.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class{
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 test.after(()=>{delete globalThis.FileReader})
}

// Facing the camera with the palm open. Curl the index finger, keeping
// the other fingertips fixed. Coordinates are relative metres.
function sample(side='Left',curl=false){
 const s=side==='Left'?-1:1
 const points=[[0,0,0],[s*.027,.025,.006],[s*.042,.045,.019],[s*.051,.058,.025],[s*.060,.072,.036]]
 for(let d=0;d<4;d++){
  const a=d===0&&curl?[1,2.5,3.3]:[0,0,0]
  points.push([s*(.03-.02*d),.09,0])
  for(let j=0;j<3;j++){
   const p=points.at(-1),r=[.035,.024,.018][j]
   points.push([p[0],p[1]+r*Math.cos(a[j]),p[2]+r*Math.sin(a[j])])
  }
 }
 return points
}
const hand={Left:[sample(),sample('Left',true)],Right:[null,null]}
const times=[0,.5,1]
const capture={hands:hand,body:false,frames:[null,null],duration:1,fps:2}
const world=b=>b.getWorldPosition(new Vector3())
const generate=root=>new GLTFExporter().parseAsync(root,{binary:true})

function verifySkin(root,clip){
 const mixer=new AnimationMixer(root)
 mixer.clipAction(clip).play()
 const skinned=[]
 root.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return
  const g=mesh.geometry,{skinIndex,skinWeight}=g.attributes
  const tip=mesh.skeleton.bones.findIndex(b=>b.name==='LeftHandIndex3')
  assert.ok(tip>=0)
  for(let i=0;i<g.index.count;i++){
   const j=g.index.getX(i)
   if(skinIndex.getX(j)!==tip||skinWeight.getX(j)<.99)continue
   skinned.push(()=>mesh.getVertexPosition(j,new Vector3()))
   break
  }
 })
 assert.ok(skinned.length)
 function at(t){
  mixer.setTime(t)
  root.updateMatrixWorld(true)
  return [...['LeftHand','RightHandIndex3','LeftHandMiddle3','LeftHandIndex3'].map(name=>world(root.getObjectByName(name))),...skinned.map(f=>f())]
 }
 const start=at(0),end=at(.5)
 for(let i=0;i<3;i++)assert.ok(start[i].distanceTo(end[i])<1e-6)
 for(let i=3;i<start.length;i++)assert.ok(start[i].distanceTo(end[i])>.04)
 return skinned.length
}

test('local hands bind each digit at both body size limits, and curling one digit leaves its neighbours alone',()=>{
 for(const v of [.8,1.2]){
  const settings={height:v<1?1.5:2.1,build:v,shoulders:v}
  const {root}=rigBody(bodyModel(settings),settings)
  prepareFingers(root,'local',settings)
  prepareFingers(root,'local',settings)
  const mesh=root.getObjectByProperty('isSkinnedMesh',true)
  const {skinIndex,skinWeight,position}=mesh.geometry.attributes
  assert.equal(mesh.skeleton.bones.length,52)
  const driven=new Set()
  for(let i=0;i<position.count;i++){
   if(skinIndex.getX(i)<22)continue
   driven.add(skinIndex.getX(i))
   const sum=[0,1,2,3].reduce((n,j)=>n+skinWeight.getComponent(i,j),0)
   assert.ok(Math.abs(sum-1)<1e-6)
   assert.ok(mesh.getVertexPosition(i,new Vector3()).distanceTo(new Vector3().fromBufferAttribute(position,i))<1e-6)
  }
  assert.equal(driven.size,30)
  const bound=new Set()
  const tracks=fingerTracks(root,capture,times,bound)
  assert.deepEqual([...bound],['Left'])
  assert.equal(tracks.length,15)
  verifySkin(root,new AnimationClip('Hands',1,tracks))
 }
})

test('saved Forma walk reopens with animated skin and nails across GLB primitives',async()=>{
 const settings={height:1.76,build:1.15}
 const orig=await generate(bodyModel(settings))
 const walk=await walkingBody(orig,settings)
 const data=await retargetMotion(walk,{walkCycle:true,generatedBy:'local',bodySettings:settings},capture)
 const {scene,animations:[clip]}=await new GLTFLoader().parseAsync(data,'')
 assert.equal(clip.tracks.length,15)
 assert.ok(verifySkin(scene,clip)>=2)
 // An already rigged GLB is animated in place with its original skin.
 const copy=await retargetMotion(data,{},capture)
 const {json}=readMotionGLB(copy)
 assert.equal(json.animations[0].channels.length,15)
 const restored=await new GLTFLoader().parseAsync(copy,'')
 assert.ok(verifySkin(restored.scene,restored.animations[0])>=2)
})

test('Studio finger weights and nails follow the same fingertip in all display poses',()=>{
 for(const [pose,x,y,z] of [['a',.659,.912,.052],['t',.885,1.396,.052],['relaxed',.230,.738,.090]]){
  const models=new Group()
  for(const name of ['Arms','Nails']){
   const g=new BufferGeometry().setIndex([0,1,2])
   g.setAttribute('position',new Float32BufferAttribute([x,y,z,x+.002,y,z,x,y,z+.002],3))
   const mesh=new Mesh(g,new MeshStandardMaterial())
   mesh.name=name
   models.add(mesh)
  }
  const root=bindStudio({source:'brandon',pose},models)
  prepareFingers(root,'studio')
  const clip=new AnimationClip('Hands',1,fingerTracks(root,capture,times))
  assert.equal(verifySkin(root,clip),2)
  assert.equal(models.getObjectByName('Arms').geometry.attributes.skinIndex,undefined)
 }
})

test('[library] Studio ring bands, settings and stones stay rigid on their own digit in all three poses',async()=>{
 const {default:fit}=await import('../src/ringFit.json',{with:{type:'json'}})
 const title=s=>s[0].toUpperCase()+s.slice(1)
 for(const pose of ['a','t','relaxed']){
  const models=new Group(),arms=new Group(),expected=[]
  arms.name='Arms'
  models.add(arms)
  for(const side of ['left','right'])for(const finger of ['thumb','index','middle','ring','pinky']){
   const {rx,rz}=fit[side][finger]
   const ring=buildRing(newRing(side,finger,'solitaire'),rx,rz)
   ring.matrixAutoUpdate=false
   ring.matrix.set(...fit[side][finger][pose])
   models.add(ring)
   for(let j=0;j<ring.children.length;j++)expected.push(title(side)+'Hand'+title(finger)+(finger==='thumb'?2:1))
  }
  const skin=bindStudio({source:'brandon',pose},models)
  const parts=skin.children.filter(m=>m.isSkinnedMesh)
  assert.equal(parts.length,expected.length)
  for(const [i,mesh] of parts.entries()){
   const {skinIndex,skinWeight}=mesh.geometry.attributes
   const index=mesh.skeleton.bones.findIndex(b=>b.name===expected[i])
   assert(index>=0)
   for(let j=0;j<skinIndex.count;j++){
    assert.equal(skinIndex.getX(j),index,pose+' '+expected[i]+' '+mesh.name)
    assert.equal(skinWeight.getX(j),1)
    assert.equal(skinWeight.getY(j)+skinWeight.getZ(j)+skinWeight.getW(j),0)
   }
  }
 }
})

function importedRig(){
 const root=new Group()
 root.rotation.set(.42,.1,.3)
 function joint(parent,name,x,y,z){
  const b=new Bone()
  b.name=name;b.position.set(x,y,z)
  parent.add(b)
  return b
 }
 const left=joint(root,'mixamorig:LeftHand',1,1,0),right=joint(root,'DEF-hand.R',-1,1,0)
 for(const [i,key] of ['Thumb','Index','Middle','Ring','Pinky'].entries()){
  let l=left,r=right
  for(let j=1;j<=3;j++){
   const len=j===1 ? .09 : .025,offset=j===1 ? .05-i*.02 : 0
   l=joint(l,'mixamorig:LeftHand'+key+j,len,0,offset)
   r=joint(r,'DEF-'+(i?'f_':'')+key.toLowerCase()+'.0'+j+'.R',-len,0,offset)
   l.quaternion.setFromAxisAngle(new Vector3(1,0,0),.3)
  }
 }
 return root
}

test('Mixamo and Blender finger rigs respond to splay and thumb opposition independently of camera roll',()=>{
 const root=importedRig(),open=sample(),spread=sample()
 spread[4]=[-.018,.072,.061]
 for(let i=6;i<9;i++)spread[i][0]-=.012*(i-5)
 const hands={Left:[open,spread],Right:[sample('Right'),sample('Right',true)]}
 const tracks=fingerTracks(root,{hands},times)
 assert.equal(tracks.length,30)
 for(const name of ['mixamorig:LeftHandIndex1','mixamorig:LeftHandThumb3','DEF-f_index.02.R']){
  const {values}=tracks.find(t=>t.name===name+'.quaternion')
  assert.ok(new Quaternion().fromArray(values).angleTo(new Quaternion().fromArray(values,4))>.15)
  assert.deepEqual(values.slice(4,8),values.slice(8))
 }
 const rotated=hands.Left.map(frame=>frame.map(p=>new Vector3(...p).applyAxisAngle(new Vector3(1,0,0),.8).toArray()))
 const transformed=fingerTracks(root,{hands:{Left:rotated}},times)
 for(const [i,t] of transformed.entries()){
  assert.ok(t.values.every((v,j)=>Math.abs(v-tracks[i].values[j])<1e-6))
 }
})

test('missing or degenerate hands and bodies without finger joints produce no finger tracks',()=>{
 const root=importedRig(),bound=new Set()
 for(const s of [null,[],Array(21).fill([0,0,0]),Array(21).fill([NaN,1,2])]){
  assert.deepEqual(fingerTracks(root,{hands:{Left:[s]}},times,bound),[])
 }
 assert.deepEqual(fingerTracks(new Group(),capture,times,bound),[])
 assert.equal(bound.size,0)
})
