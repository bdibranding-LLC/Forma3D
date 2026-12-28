import {AnimationMixer,Matrix4,Mesh,PlaneGeometry,ShaderMaterial,Vector3} from 'three'
import {setNodeVersion} from './nodeEdits.js'

import {rememberArms} from './armRig.js'

// The scans start in asymmetric stances. Match their actual contact
// rings by bone instead of assuming a standard shoe size or placement.
function scanContacts(root){
 const mesh=root.getObjectByName('Outsoles')
 if(!mesh?.isSkinnedMesh)return
 const {position,skinIndex}=mesh.geometry.attributes
 if(!skinIndex)return
 const side=mesh.skeleton.bones.map(({name})=>/^(Left|Right)(Foot|Toes)$/.test(name)?+name.startsWith('Left'):-1)
 const contacts=[]
 for(let i=0;i<position.count;i++){
  if(position.getY(i)!==0)continue
  const foot=side[skinIndex.getX(i)]
  if(!(foot>=0))continue
  const z=position.getZ(i),j=2*foot
  if(!contacts[j]||z<contacts[j].z)contacts[j]={mesh,vertex:i,z}
  if(!contacts[j+1]||z>contacts[j+1].z)contacts[j+1]={mesh,vertex:i,z}
 }
 if(contacts.filter(Boolean).length===4)return contacts
}

function generatedContacts(root,scale,native){
 const soles=[-1,1].flatMap(side=>[-.081,.194].map(z=>({
  target:native?new Vector3(side*(z<0?.188:.21),-.016,z+.007):
   new Vector3(side*(z<0?.114:.135),0,z).multiplyScalar(scale),distance:Infinity
 })))
 const point=new Vector3()
 root.traverse(mesh=>{
  if(!mesh.isSkinnedMesh)return
  const {index,attributes:{position}}=mesh.geometry
  for(let i=0,n=index?.count??position.count;i<n;i++){
   const vertex=index?index.getX(i):i
   if(position.getY(vertex)>.012*scale)continue
   point.fromBufferAttribute(position,vertex)
   for(const sample of soles){
    const distance=point.distanceToSquared(sample.target)
    if(distance<sample.distance)Object.assign(sample,{distance,vertex,mesh})
   }
  }
 })
 if(soles.some(s=>s.distance>(.04*scale)**2))return
 return soles
}

// Skin only four samples as the feet lift, roll and land. Keep the
// shadow plane separate so it never affects the model's framing.
function footShadows(root,scene,height,native,scansOnly=false){
 const scale=height/1.78
 const soles=scanContacts(root)??(!scansOnly&&generatedContacts(root,scale,native))
 if(!soles)return
 const point=new Vector3()
 const contacts=soles.map(()=>new Vector3())
 const material=new ShaderMaterial({
  transparent:true,depthWrite:false,polygonOffset:scansOnly,polygonOffsetFactor:-1,polygonOffsetUnits:-1,
  uniforms:{contacts:{value:contacts}},
  vertexShader:`
   varying vec2 ground;
   void main(){
    ground=position.xz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
   }`,
  fragmentShader:`
   varying vec2 ground;
   uniform vec3 contacts[4];
   void main(){
    float shade=.12*exp(-dot(ground,ground)*8.);
    for(int i=0;i<4;i++){
     vec3 p=contacts[i];
     float lift=max(0.,p.y);
     vec2 d=(ground-p.xz)/(vec2(.084,.127)+.48*lift);
     shade+=.58*exp(-dot(d,d)-19.*lift);
    }
    gl_FragColor=vec4(.015,.021,.035,min(shade,.72));
    #include <colorspace_fragment>
   }`
 })
 // The same shadow for WebGPU. Keep the numbers in step with the shader above.
 setNodeVersion(material,{build({t,MeshBasicNodeMaterial}){
  const node=new MeshBasicNodeMaterial({transparent:true,depthWrite:false,toneMapped:false,fog:false,
   polygonOffset:scansOnly,polygonOffsetFactor:-1,polygonOffsetUnits:-1})
  const ground=t.varying(t.positionLocal.xz),spots=t.uniformArray(contacts)
  let shade=t.exp(t.dot(ground,ground).mul(-8)).mul(.12)
  for(let i=0;i<4;i++){
   const p=spots.element(i),lift=t.max(0,p.y)
   const d=ground.sub(p.xz).div(t.vec2(.084,.127).add(lift.mul(.48)))
   shade=shade.add(t.exp(t.dot(d,d).negate().sub(lift.mul(19))).mul(.58))
  }
  node.colorNode=t.vec4(.015,.021,.035,t.min(shade,.72))
  return node
 }})
 const floor=new Mesh(new PlaneGeometry(2.5,2.5).rotateX(-Math.PI/2),material)
 floor.matrixAutoUpdate=false
 const size=new Vector3().setScalar(scale),inverse=new Matrix4()
 scene.add(floor)
 return {
  update(){
   root.parent?.updateWorldMatrix(true,false)
   root.updateMatrixWorld(true)
   floor.matrix.copy(root.matrixWorld).scale(size)
   floor.matrixWorldNeedsUpdate=true
   inverse.copy(floor.matrix).invert()
   for(const [i,{mesh,vertex}] of soles.entries()){
    mesh.getVertexPosition(vertex,contacts[i]).applyMatrix4(mesh.matrixWorld).applyMatrix4(inverse)
   }
   // Pull the contact patches inward from the two ends of each sole.
   for(const i of [0,2]){
    point.subVectors(contacts[i+1],contacts[i]).setY(0)
    contacts[i].addScaledVector(point,.25)
    contacts[i+1].addScaledVector(point,-.25)
   }
  },
  dispose(){floor.removeFromParent();floor.geometry.dispose();material.dispose()}
 }
}

// In a Director shot the actor may have moved since the animation mixer
// sampled its bones. Evaluate contacts after applying the scene path.
export const scanGroundShadow=(root,scene)=>footShadows(root,scene,1.78,false,true)

// One clock drives the animation, its scrubber and the elapsed time label.
// Absolute samples also work when scrubbing backwards or after a paused frame.
export function walkPlayback(root,scene,height=1.78){
 const clip=root.animations.find(c=>c.name==='Forma Walk')??root.animations[0]
 if(!clip?.tracks.length||!(clip.duration>0&&Number.isFinite(clip.duration)))
  throw Error('This body has no playable Forma Walk clip. Rig it again from the original body.')
 if(clip.name==='Forma Performance')rememberArms(root)
 const mixer=new AnimationMixer(root)
 mixer.clipAction(clip).play()
 let floor=null
 // The foot shadows follow the Shadows setting without reloading the walk.
 function castOn(scene){
  floor?.dispose()
  floor=scene?footShadows(root,scene,height,clip.name==='walk_forward_in_place')??null:null
  floor?.update()
 }
 castOn(scene)
 // A hand or boot can enter the camera view outside its rest-pose bounds.
 root.traverse(mesh=>{if(mesh.isSkinnedMesh)mesh.frustumCulled=false})
 let lastTime
 function seek(seconds){
  if(seconds===lastTime)return false
  mixer.setTime(seconds)
  floor?.update()
  lastTime=seconds
  return true
 }
 return {
  duration:clip.duration,
  get time(){return lastTime},
  seek,
  castOn,
  // Takes hold their final frame. Seeking to the exact duration would wrap
  // the mixer back to pose zero. Walk cycles intentionally repeat.
  sample(seconds,take){
   return seek(take?Math.min(seconds,clip.duration-1e-6):seconds%clip.duration)
  },
  dispose(){mixer.stopAllAction();mixer.uncacheRoot(root);floor?.dispose()}
 }
}
