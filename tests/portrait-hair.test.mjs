import test from 'node:test'
import assert from 'node:assert/strict'
import {DoubleSide,Raycaster,Vector3} from 'three'
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js'
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js'
import {bodyModel} from '../src/bodyModel.js'
import {bodyChoices,bodyDefaults} from '../src/bodyOptions.js'
import {walkingBody} from '../src/riggedBody.js'
import {rigBody} from '../src/bodyRig.js'
import {prepareFace} from '../src/faceMotion.js'
import {unwrapHead} from '../src/portraitAtlas.js'

const portrait={...bodyDefaults,detail:'portrait',hairColor:'#935037'}
test('portrait hairstyles have colored, tapered geometry clear of the eyes and ear openings',()=>{
 const signatures=new Set()
 for(const hair of Object.keys(bodyChoices.hair)){
  const model=bodyModel({...portrait,hair})
  const part=model.getObjectByName('Hair')
  if(hair==='bald'){assert.equal(part,undefined);continue}
  assert.equal(part.material.name,bodyChoices.hair[hair][0])
  assert.equal(part.material.color.getHexString(),'935037')
  assert.equal(part.material.side,DoubleSide)
  assert.equal(part.material.vertexColors,true)
  const {index,attributes:{position,normal,color}}=part.geometry
  assert.ok(index.count/3<90000)
  assert.ok(color.normalized&&color.array instanceof Uint8Array)
  assert.equal(color.itemSize,3)
  assert.equal(color.count,position.count)
  assert.equal(normal.count,position.count)
  assert.ok(new Set(color.array).size>70)
  assert.ok(index.array.every(i=>i<position.count))
  const point=new Vector3(),direction=new Vector3()
  let crown=0,edge=Infinity
  for(let i=0;i<position.count;i++){
   const {x,y,z}=point.fromBufferAttribute(position,i)
   if(!Number.isFinite(x+y+z)||Math.abs(direction.fromBufferAttribute(normal,i).length()-1)>1e-5)
    assert.fail(hair+' invalid vertex '+i)
   if(Math.abs(x)<.05&&z>.048)edge=Math.min(edge,y)
   if(hair!=='bob'&&Math.abs(x)>.072&&z>-.009&&z<.012&&y<1.672)assert.fail(hair+' covers ear')
   crown=Math.max(crown,y)
  }
  assert.ok(edge>1.69&&edge<1.735,hair+' fringe')
  assert.ok(crown>1.78&&crown<1.85,hair+' crown')
  signatures.add(Math.round(crown*10000))
 }
 assert.equal(signatures.size,Object.keys(bodyChoices.hair).length-1)
})

test('exposed hairlines mix staggered, fine hairs into the main locks',()=>{
 const cap=246*18+1
 // The main locks are followed by secondary loops for buns and curls.
 for(const [hair,steps,count] of [['crop',4,8900],['sweep',9,3760],['bun',8,3250],['curls',4,1350]]){
  const {position}=bodyModel({...portrait,hair}).getObjectByName('Hair').geometry.attributes
  const root=new Vector3(),tip=new Vector3(),left=new Vector3(),right=new Vector3(),fine=[],dense=[]
  for(let i=cap;i<cap+2*(steps+1)*count;i+=2*(steps+1)){
   root.fromBufferAttribute(position,i)
   if(Math.abs(root.x)>.018||root.z<.055)continue
   let width=0
   for(let j=i;j<=i+2*steps;j+=2){
    left.fromBufferAttribute(position,j)
    right.fromBufferAttribute(position,j+1)
    width=Math.max(width,left.distanceTo(right))
   }
   tip.fromBufferAttribute(position,i+2*steps)
   const rise=tip.y-root.y
   if(width<.00021&&rise>.004&&rise<.016&&root.y<1.725)fine.push(root.y)
   if(width>.00045)dense.push(root.y)
  }
  assert.ok(fine.length>=12&&dense.length>0,hair+' needs fine and broad locks')
  assert.ok(Math.max(...fine)-Math.min(...fine)>.006,hair+' needs a graduated hairline')
  assert.ok(Math.min(...fine)+.002<Math.min(...dense),hair+' needs fine hairs first')
 }
})

test('the new fringe is fine enough to bind as individual strands and leaves the crop cap intact',()=>{
 const {position:p}=bodyModel({...portrait,hair:'crop'}).getObjectByName('Hair').geometry.attributes
 const left=new Vector3(),right=new Vector3()
 const start=246*18+1+8900*10
 assert.equal(p.count-start,520*10)
 for(let i=start;i<p.count;i+=10){
  const width=j=>left.fromBufferAttribute(p,j).distanceTo(right.fromBufferAttribute(p,j+1))
  const w=width(i+2)
  assert.ok(w>.00004&&w<.000115)
  assert.ok(width(i)<.2*w&&width(i+8)<.1*w)
  assert.ok(p.getY(i+8)>p.getY(i))
 }
})

test('facial down stays short and follows the mapped cheek and jaw rig on a bald head',()=>{
 const settings={...portrait,hair:'bald',head:'tapered'}
 const model=bodyModel(settings)
 assert.equal(model.getObjectByName('Hair'),undefined)
 unwrapHead(model.getObjectByName('Head sculpt'),settings.height)
 const {root}=rigBody(model,settings)
 const skin=prepareFace(root,'local',settings).find(m=>m.material.name==='Skin')
 const {attributes,morphAttributes}=skin.geometry,p=attributes.position
 const id=(p,i)=>[p.getX(i),p.getY(i),p.getZ(i)].join()
 const slots=new Map(Array.from({length:p.count},(_,i)=>[id(p,i),i]))
 for(const side of ['Left','Right']){
  const down=model.getObjectByName(side+' facial down')
  const {position}=down.geometry.attributes
  const cheek=morphAttributes.position[skin.morphTargetDictionary.cheekPuff]
  const jaw=morphAttributes.position[skin.morphTargetDictionary.jawOpen]
  const left=new Vector3(),right=new Vector3()
  let puffed=0,opening=0
  for(let i=0;i<position.count;i+=6){
   const distance=j=>left.fromBufferAttribute(position,i).distanceTo(right.fromBufferAttribute(position,i+j))
   // The outer cheek slopes sharply away from the frontal plane.
   assert.ok(distance(1)<.000065&&distance(4)<.0018)
   const vertex=slots.get(id(position,i))
   assert.ok(Number.isInteger(vertex))
   assert.equal(skin.skeleton.bones[attributes.skinIndex.getX(vertex)].name,'Head')
   if(cheek.getZ(vertex)>.001)puffed++
   if(jaw.getY(vertex)<-.001)opening++
  }
  assert.ok(puffed>100&&opening>75)
 }
})

test('the crop covers both temples above the sideburns when viewed in profile',()=>{
 const model=bodyModel({...portrait,hair:'crop'})
 model.updateMatrixWorld(true)
 const hair=model.getObjectByName('Hair'),head=model.getObjectByName('Head sculpt')
 // Isolate the cap that remains after groom export, excluding the ribbons.
 hair.geometry.setDrawRange(0,246*(17*2+1)*3)
 for(const s of [-1,1])for(const y of [1.688,1.700,1.716])for(const z of [.036,.04,.044]){
  const ray=new Raycaster(new Vector3(.2*s,y,z),new Vector3(-s,0,0))
  const distance=mesh=>ray.intersectObject(mesh,false)[0]?.distance
  assert.ok(distance(hair)<distance(head),'exposed scalp near '+[s,y,z])
 }
 // Behind the short frontal wisps, the cap should block direct sight of
 // forehead skin between the locks, even with the groom hidden.
 for(let x=-.032;x<.033;x+=.004){
  const ray=new Raycaster(new Vector3(x,1.73,.2),new Vector3(0,0,-1))
  const distance=mesh=>ray.intersectObject(mesh,false)[0]?.distance
  assert.ok(distance(hair)<distance(head),'frontal opening at '+x)
 }
})

test('both crop sideburns taper into staggered short hairs above the ear opening',()=>{
 const p=bodyModel({...portrait,hair:'crop'}).getObjectByName('Hair').geometry.attributes.position
 const left=new Vector3(),right=new Vector3(),ends=[[],[]]
 for(let i=246*18+1;i<p.count;i+=10){
  const tip=left.fromBufferAttribute(p,i+8).lerp(right.fromBufferAttribute(p,i+9),.5)
  const {x,y,z}=tip
  if(Math.abs(x)<.07||z<.012||z>.037||y>1.675)continue
  assert.ok(y>1.648,'sideburn extends below its tapered edge')
  let width=0
  for(let j=i;j<i+10;j+=2){
   width=Math.max(width,left.fromBufferAttribute(p,j).distanceTo(right.fromBufferAttribute(p,j+1)))
  }
  if(width<.00045)ends[Number(x>0)].push(y)
 }
 for(const points of ends){
  assert.ok(points.filter(y=>y<1.66).length>=18)
  assert.ok(Math.max(...points)-Math.min(...points)>.017)
 }
})

test('a crop has mixed lock directions while the underlying cap stays over the forehead',()=>{
 const model=bodyModel({...portrait,hair:'crop'})
 const hair=model.getObjectByName('Hair'),p=hair.geometry.attributes.position
 assert.equal(hair.material.userData.formaHair,'locks-v2')
 const sideways=[]
 // Each four-segment lock has a pair of edge vertices at each end.
 for(let i=246*18+1;i<p.count;i+=10){
  if(p.getY(i)<1.725||p.getY(i)>1.747||p.getZ(i)<.057)continue
  sideways.push(Math.abs((p.getX(i+8)+p.getX(i+9)-p.getX(i)-p.getX(i+1))*.5))
 }
 assert.ok(sideways.filter(d=>d<.002).length>50,'near-vertical growth')
 assert.ok(sideways.filter(d=>d>.007).length>50,'swept locks')
 // The roots can change direction without pulling a gap in the binding
 // cap, particularly where a bun draws the hair towards the nape.
 for(const m of [model,bodyModel({...portrait,hair:'bun'})]){
  m.updateMatrixWorld(true)
  const surface=m.getObjectByName('Hair'),head=m.getObjectByName('Head sculpt')
  surface.geometry.setDrawRange(0,246*(17*2+1)*3)
  for(const x of [-.024,-.008,.008,.024])for(const y of [1.735,1.74,1.745]){
   const ray=new Raycaster(new Vector3(x,y,.2),new Vector3(0,0,-1))
   const distance=mesh=>ray.intersectObject(mesh,false)[0]?.distance
   assert.ok(distance(surface)<distance(head),'frontal scalp showing at '+[x,y])
  }
 }
})

test('dye changes the base material without rerolling locks, and old cuts keep their original material',()=>{
 const a=bodyModel(portrait).getObjectByName('Hair')
 const b=bodyModel({...portrait,hairColor:'#ddd0ad'}).getObjectByName('Hair')
 assert.equal(b.material.color.getHexString(),'ddd0ad')
 for(const key of ['position','normal','color'])assert.deepEqual(a.geometry.attributes[key].array,b.geometry.attributes[key].array)
 for(const detail of ['detailed','game']){
  const hair=bodyModel({detail}).getObjectByName('Hair')
  assert.equal(hair.geometry.attributes.color,undefined)
  assert.equal(hair.material.roughness,.9)
 }
})

test('round heads have curls in front of the binding cap at both temples',()=>{
 const model=bodyModel({...portrait,head:'round',hair:'curls'})
 model.updateMatrixWorld(true)
 const hair=model.getObjectByName('Hair')
 for(const side of [-1,1]){
  let locks=0
  for(let y=1685;y<=1725;y+=8)for(let z=15;z<=55;z+=8){
   const ray=new Raycaster(new Vector3(.2*side,y*.001,z*.001),new Vector3(-side,0,0))
   const first=ray.intersectObject(hair,false)[0]
   if(first?.faceIndex>=246*(17*2+1))locks++
  }
  assert.ok(locks>=18,'expected curls on at least half of the 36 temple samples')
 }
})

test('hair color and head attachment survive a GLB export, rig and reload',async t=>{
 if(!globalThis.FileReader){
  globalThis.FileReader=class{async readAsArrayBuffer(blob){this.result=await blob.arrayBuffer();this.onloadend()}}
  t.after(()=>{delete globalThis.FileReader})
 }
 const model=bodyModel({...portrait,hair:'sweep'})
 const hair=model.getObjectByName('Hair')
 const original=await new GLTFExporter().parseAsync(model,{binary:true})
 const motion=await walkingBody(original,{...portrait,hair:'sweep'})
 const {scene}=await new GLTFLoader().parseAsync(motion,'')
 let found=false
 scene.traverse(node=>{
  if(!node.isSkinnedMesh||node.material.name!==hair.material.name)return
  found=true
  const {index,attributes:{color,skinIndex,skinWeight}}=node.geometry
  assert.equal(index.count,hair.geometry.index.count)
  assert.ok(node.material.color.equals(hair.material.color)&&node.material.vertexColors)
  for(let i=0;i<index.count;i+=149){
   const j=index.getX(i),k=hair.geometry.index.getX(i)
   assert.equal(color.getX(j),hair.geometry.attributes.color.getX(k))
   assert.equal(node.skeleton.bones[skinIndex.getX(j)].name,'Head')
   assert.equal(skinWeight.getX(j),1)
  }
 })
 assert.ok(found)
})
