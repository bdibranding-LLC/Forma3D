import test from 'node:test'
import assert from 'node:assert/strict'
import {BufferAttribute,BufferGeometry,Group,Mesh} from 'three'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {assignHands,finishDetails} from '../src/detailCapture.js'
import {checkMotionRig,inspectMotionRig,retargetMotion} from '../src/retargetMotion.js'
import {animatedCopy,supportedTracking} from '../src/sceneMotion.js'
import {readMotionGLB,writeMotionGLB} from '../src/motionGLB.js'
import {translator} from '../src/locale.js'

if(!globalThis.FileReader){
 globalThis.FileReader=class {
  async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}
 }
 test.after(()=>{delete globalThis.FileReader})
}

test('pose wrists resolve crossed hands, duplicate crops and close-up handedness',()=>{
 const point=x=>({x,y:.5})
 const palm=(side,x)=>({side,score:.9,points:Array.from({length:21},(_,i)=>point(x+i*.005))})
 const frame={width:600,height:800}
 const a=palm('Right',.25),b=palm('Left',.75)
 assert.deepEqual(assignHands([a,b],[point(.25),point(.75)],frame,120),{Left:a,Right:b})
 assert.deepEqual(assignHands([a,b],[undefined,undefined],frame,0),{Left:b,Right:a})
 const duplicate=palm('Left',.252)
 assert.deepEqual(assignHands([a,duplicate],[point(.25),undefined],frame,130),{Left:duplicate})
 assert.deepEqual(assignHands([a],[point(.7),point(.85)],frame,130),{})
})

test('detail tracks bridge brief gaps, release long ones and count real detections only',()=>{
 const frame=v=>({face:{jawOpen:v},hands:{Left:{world:Array(21).fill([v,0,1])}}})
 const raw=[frame(0),{},{},frame(.9),{},{},{},frame(.2)]
 const {face,hands,coverage}=finishDetails(raw,{face:true,fingers:true})
 assert.deepEqual(coverage,{face:3,Left:3,Right:0})
 assert.ok(Math.abs(face[1].jawOpen-.3)<1e-6)
 assert.ok(Math.abs(hands.Left[2][7][0]-.6)<1e-6)
 assert.equal(face[5],null)
 assert.equal(hands.Left[6],null)
 assert.ok(hands.Right.every(v=>v===null))
 assert.deepEqual(finishDetails(raw,{}),{coverage:{}})
})

test('an imported facial close-up drives named expressions and preserves unrelated default shapes',async()=>{
 const root=new Group(),geometry=new BufferGeometry()
 geometry.setAttribute('position',new BufferAttribute(new Float32Array([0,0,0,1,0,0,0,1,0]),3))
 geometry.morphTargetsRelative=true
 geometry.morphAttributes.position=['EyeBlink.L','Face.jaw_open','Smile','CharacterStyle'].map(name=>{
  const attr=geometry.attributes.position.clone()
  attr.name=name
  return attr
 })
 const mesh=new Mesh(geometry)
 mesh.name='Head'
 mesh.morphTargetInfluences[3]=.25
 root.add(mesh)
 const source=await new GLTFExporter().parseAsync(root,{binary:true})
 const frame=v=>({eyeBlinkLeft:v,jawOpen:1-v,mouthSmileLeft:v,mouthSmileRight:0})
 const take={body:false,frames:[null,null],fps:2,duration:1,face:[frame(0),frame(1)]}
 assert.throws(()=>checkMotionRig(source,{}),/rigged humanoid/)
 checkMotionRig(source,{},false)
 const support=inspectMotionRig(source,{})
 assert.deepEqual(support,{body:false,face:true,lipSync:true,tongue:false,useAudio:true,fingers:false,handSides:[]})
 assert.equal(supportedTracking({lipSync:false},support).useAudio,false)
 let bindings
 const out=await retargetMotion(source,{},take,set=>{bindings=set})
 assert.deepEqual([...bindings],['face'])
 const original=readMotionGLB(source),result=readMotionGLB(out)
 assert.deepEqual(result.bin.slice(0,original.bin.length),original.bin)
 assert.equal(result.json.animations[0].channels[0].target.path,'weights')
 const {animations:[clip]}=await new GLTFLoader().parseAsync(out,'')
 assert.equal(clip.duration,1)
 assert.deepEqual([...clip.tracks[0].values],[0,1,0,.25,1,0,.5,.25,1,0,.5,.25])
 assert.deepEqual(await retargetMotion(out,{videoMotion:true},take),out)
 await assert.rejects(retargetMotion(source,{},{...take,face:[null,null]}),/do not match/)
})

test('preflight checks active morph shapes, speech aliases and matching target counts',()=>{
 const json={buffers:[{}],nodes:[{mesh:0},{mesh:1}],scenes:[{nodes:[0]}],
  meshes:[{primitives:[{targets:[{},{}]}],extras:{}},
   {primitives:[{targets:[{}]}],extras:{targetNames:['blink']}}]}
 function probe(...names){
  json.meshes[0].extras.targetNames=names
  return inspectMotionRig(writeMotionGLB(json,[new Uint8Array(4)],4),{})
 }
 const speech=probe('v_aa','tongueOut')
 assert.deepEqual(speech,{body:false,face:false,lipSync:true,tongue:true,useAudio:true,fingers:false,handSides:[]})
 assert.equal(supportedTracking({lipSync:false},speech).tongue,false)
 assert.equal(probe('Blink','Face.Smile').face,true)
 assert.equal(probe('Blink').face,false)
 assert.equal(probe('Unknown','CharacterStyle').face,false)
 for(const language of ['en','es']){
  const t=translator(language)
  const text=t('Skipped for this rig · {tracks}',{tracks:t('Body movement')})
  assert.equal(text,language==='es'?'Se omiten en este personaje · Movimiento corporal':'Skipped for this rig · Body movement')
 }
})

test('scene metadata distinguishes missing footage, missing bindings and disabled channels',()=>{
 const item={project:{source:'brandon',name:'Taylor',files:[]}}
 const capture={body:false,tracked:0,frames:[null,null],fps:2,duration:1,coverage:{face:2,Left:1,Right:0}}
 const {motion}=animatedCopy(item,{kind:'Body'},capture,new Set(['face']))
 assert.deepEqual(motion.channels,{face:2,Left:null,Right:0})
 assert.ok(!('frames' in motion))
})
