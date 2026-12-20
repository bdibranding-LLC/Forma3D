import {AnimationMixer,Matrix4,Mesh,PlaneGeometry,ShaderMaterial,Vector3} from 'three'

// Both rigs use the same generated shoes but different joint names. Find one
// real vertex near each end of each outsole once, then skin just those four
// samples as the feet lift, roll and land. Leave the floor out of model bounds.
function footShadows(root,scene,height,native){
 const scale=height/1.78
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
 const contacts=soles.map(()=>new Vector3())
 const material=new ShaderMaterial({
  transparent:true,depthWrite:false,uniforms:{contacts:{value:contacts}},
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
 const floor=new Mesh(new PlaneGeometry(2.5,2.5).rotateX(-Math.PI/2),material)
 floor.matrixAutoUpdate=false
 const size=new Vector3().setScalar(scale),inverse=new Matrix4()
 scene.add(floor)
 return {
  update(){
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

// One clock drives the animation, its scrubber and the elapsed time label.
// Absolute samples also work when scrubbing backwards or after a paused frame.
export function walkPlayback(root,scene,height=1.78){
 const clip=root.animations.find(c=>c.name==='Forma Walk')??root.animations[0]
 if(!clip?.tracks.length||!(clip.duration>0&&Number.isFinite(clip.duration)))
  throw Error('This body has no playable Forma Walk clip. Rig it again from the original body.')
 const mixer=new AnimationMixer(root)
 mixer.clipAction(clip).play()
 const floor=scene?footShadows(root,scene,height,clip.name==='walk_forward_in_place'):null
 floor?.update()
 // A hand or boot can enter the camera view outside its rest-pose bounds.
 root.traverse(mesh=>{if(mesh.isSkinnedMesh)mesh.frustumCulled=false})
 return {
  duration:clip.duration,
  seek(seconds){mixer.setTime(seconds);floor?.update()},
  dispose(){mixer.stopAllAction();mixer.uncacheRoot(root);floor?.dispose()}
 }
}
