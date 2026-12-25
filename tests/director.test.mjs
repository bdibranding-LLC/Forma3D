import assert from 'node:assert/strict'
import test from 'node:test'
import {Box3,BoxGeometry,Group,Mesh,MeshStandardMaterial,PerspectiveCamera,Vector3} from 'three'
import {defaultDirector,defaultDynamics,shotAt,cameraCuts,shotFor,directorRecord,directorDuration} from '../src/director.js'
import {directCamera,lensSample} from '../src/directorCamera.js'
import {springRing,sceneDynamics} from '../src/sceneDynamics.js'
import {sampleTime,frameKey} from '../src/movieRender.js'
import {cueRange,movieWebm} from '../src/movieWebm.js'
import {removeInstance} from '../src/sceneModel.js'

const view=(id,x)=>({id,name:id,position:[x,0,5],target:[x,0,0],quaternion:[0,0,0,1],width:1920,height:1080,fov:35})
const scene=()=>({
 id:'sample',instances:[{id:'actor',enabled:true}],cameraViews:[view('A',0),view('B',4)],
 director:{...defaultDirector,shots:[{...shotFor('A'),seconds:1,move:'smooth',focus:5,aperture:30},
  {...shotFor('B'),focus:9,trackId:'actor'}]}
})
test('Director saves only known shot fields, clears deleted tracking targets and holds the last shot',()=>{
 const s=scene()
 assert.equal(directorDuration(s),4)
 s.director.shots[1].scratch='temporary'
 assert.equal(directorRecord(s).shots[1].scratch,undefined)
 const cuts=cameraCuts(s)
 assert.equal(shotAt(cuts,.25).blend,.15625)
 assert.equal(shotAt(cuts,1).index,1)
 assert.equal(shotAt(cuts,22).index,1)
 assert.equal(removeInstance(s,'actor').director.shots[1].trackId,null)
 s.director.shots[1].cameraId='bad'
 assert.throws(()=>directorRecord(s),/camera sequence/)
})
test('Moves interpolate the lens, sample convergence matches the focal plane, aim follows a moving subject',()=>{
 const s=scene(),camera=new PerspectiveCamera(35,16/9),target=new Vector3()
 const actor={root:new Group(),bounds:{read:()=>({bounds:new Box3(new Vector3(4,-1,-1),new Vector3(6,1,1))})}}
 const entries=new Map([['actor',actor]]),cuts=cameraCuts(s)
 const at=time=>directCamera(camera,target,s.cameraViews,cuts,entries,time)
 const pose=at(.5)
 assert.equal(pose.focus,7)
 assert.equal(camera.position.x,2)
 const first=at(0)
 const center=new Vector3().project(camera)
 lensSample(camera,first,2,8)
 assert.ok(new Vector3().project(camera).distanceTo(center)<1e-7)
 assert.ok(new Vector3(0,0,2).project(camera).distanceTo(center)>1e-4)
 at(1)
 assert.deepEqual(target.toArray(),[5,0,0])
 assert.ok(target.project(camera).length()>0)
 assert.ok(Math.abs(target.x)<1e-6)
})
test('Exposure stays within cuts and the frame cache includes each effective render setting',async()=>{
 const s=scene(),options={width:320,height:180,fps:24,frames:24,start:0,samples:8,shutter:.5,directed:true}
 const time=sampleTime(.999,7,options,cameraCuts(s))
 assert.ok(time<1&&time>=.999)
 const cache=patch=>frameKey(s,{...options,...patch},{wire:false})
 const key=await cache({})
 assert.notEqual(await cache({shutter:.75}),key)
 assert.equal(await cache({cues:[{file:'linked'}]}),key)
 s.director.shots[0].focus=1
 assert.notEqual(await cache({}),key)
})
test('Hair and cloth springs settle, respond to wind and limit inward displacement',()=>{
 const wind=new Vector3(14,0,0),zero=new Vector3(),gravity=new Vector3(0,-9.81,0)
 const loose=springRing(false,'silk'),stiff=springRing(false,'denim'),hair=springRing(true)
 for(const ring of [loose,stiff,hair]){
  for(let j=1;j<=90;j++)ring.step(1/30,j/30,wind,gravity,zero,defaultDynamics)
  assert.ok(ring.pos[0].x>.005&&ring.pos[0].y<0)
  assert.ok(ring.pos[4].x<=.00301)
  assert.ok(ring.pos.every(p=>p.length()<=.08001))
 }
 assert.ok(stiff.pos[0].x<loose.pos[0].x)
 hair.reset()
 assert.ok(hair.pos.every(p=>!p.length()))
})
test('Scene dynamics isolate shared geometry, pin the top edge and restore the source on reset',()=>{
 const root=new Group(),original=new BoxGeometry(),m=new Mesh(original,new MeshStandardMaterial())
 m.userData.clothPart='Top'
 root.add(m)
 const entry={root,item:{project:{mode:'character'}},assembly:{loaded:()=>true}}
 const dynamics=sceneDynamics(),entries=new Map([['actor',entry]])
 const count={n:0}
 for(const time of [0,.05,.09])dynamics.apply(entries,time,{...defaultDynamics,enabled:true},()=>count.n++)
 assert.equal(count.n,3)
 assert.notEqual(m.geometry,original)
 const p=original.attributes.position,q=m.geometry.attributes.position
 for(let i=0;i<p.count;i++){
  if(p.getY(i)>0)assert.equal(q.getY(i),p.getY(i))
  else assert.ok(q.getY(i)<p.getY(i))
 }
 dynamics.clear()
 assert.equal(m.geometry,original)
})
test('A single multi-material character animates hair and fabric without moving the skin',()=>{
 const original=new BoxGeometry()
 const mats=['Skin','Jersey','Skin','Skin','Bob','Bob'].map(name=>new MeshStandardMaterial({name}))
 const mesh=new Mesh(original,mats)
 const entry={root:mesh,item:{project:{}},assembly:{loaded:()=>true}}
 const dynamics=sceneDynamics(),entries=new Map([['character',entry]])
 dynamics.apply(entries,0,{...defaultDynamics,enabled:true},()=>{})
 const moved=i=>mesh.geometry.attributes.position.getY(i)!==original.attributes.position.getY(i)
 for(const i of [0,1,2,3,8,9,10,11,12,13,14,15])assert.equal(moved(i),false)
 assert.ok([4,5,6,7].some(moved))
 assert.ok([16,17,18,19].some(moved))
 dynamics.clear()
 assert.equal(mesh.geometry,original)
})
test('WebM uses valid EBML variable-length sizes and trimmed voice ranges retain gaps',async()=>{
 const cue={offset:2,start:.5,end:3}
 assert.deepEqual(cueRange(cue,1,3),{when:1,offset:.5,length:2})
 assert.deepEqual(cueRange(cue,3,3),{when:0,offset:1.5,length:1.5})
 assert.equal(cueRange(cue,0,2),null)
 const movie=movieWebm({width:320,height:180,fps:24,frames:1,packets:[{ms:0,track:1,key:true,data:new Blob([new Uint8Array(256)])}]})
 const bytes=Buffer.from(await movie.arrayBuffer())
 assert.equal(bytes.readUInt32BE(),0x1a45dfa3)
 assert.ok(bytes[4]&128)
 const segment=5+(bytes[4]&127)
 assert.equal(bytes.readUInt32BE(segment),0x18538067)
 assert.equal((bytes.readUInt16BE(segment+4)&16383)+segment+6,bytes.length)
})
