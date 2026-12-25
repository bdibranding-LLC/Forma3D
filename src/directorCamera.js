import {Vector3,Quaternion,Matrix4} from 'three'
import {shotAt} from './director.js'

function cameraPose(shot,views,entries){
 const view=views.find(c=>c.id===shot.cameraId)
 const eye=new Vector3().fromArray(view.position)
 const target=new Vector3().fromArray(view.target)
 const rotation=new Quaternion().fromArray(view.quaternion)
 const actor=shot.trackId&&entries.get(shot.trackId)
 if(actor){
  // Prefer the moving face on a rig, or the volume centre on a prop.
  let head
  actor.root.traverse(node=>{if(!head&&node.isBone&&/head$/i.test(node.name))head=node})
  const box=actor.bounds.read().bounds
  if(head)head.getWorldPosition(target)
  else if(!box.isEmpty())box.getCenter(target)
  if(target.distanceToSquared(eye)>.000001)rotation.setFromRotationMatrix(new Matrix4().lookAt(eye,target,new Vector3(0,1,0)))
 }
 return {eye,target,rotation,fov:view.fov,focus:shot.focus||eye.distanceTo(target),aperture:shot.aperture}
}

export const lensFov=lens=>360/Math.PI*Math.atan(20.25/(2*lens))
export function filmPose(camera,c,time){
 if(!c?.enabled)return
 if(c.lens)camera.fov=lensFov(c.lens)
 const h=c.handheld
 const drift=(s,k)=>Math.sin(time*s+k)+.31*Math.sin(time*8.7+k*3)+.063*Math.sin(time*27+2*k)
 camera.translateX(h*.022*drift(2.1,1.3))
 camera.translateY(h*.015*drift(3.3,2.2))
 camera.rotateX(h*.011*drift(3.75,.1))
 camera.rotateY(h*.009*drift(2.73,2.1))
 camera.rotateZ(h*.006*drift(1.2,3.21))
 camera.updateProjectionMatrix()
 camera.updateMatrixWorld()
}
export function directCamera(camera,target,views,cuts,entries,time,cinema){
 const at=shotAt(cuts,time)
 if(!at)return
 const a=cameraPose(at.shot,views,entries)
 if(at.blend){
  const b=cameraPose(at.next,views,entries),u=at.blend
  a.eye.lerp(b.eye,u)
  a.target.lerp(b.target,u)
  a.rotation.slerp(b.rotation,u)
  for(const k of ['focus','aperture','fov'])a[k]+=(b[k]-a[k])*u
 }
 camera.position.copy(a.eye)
 camera.quaternion.copy(a.rotation)
 camera.zoom=1
 camera.fov=a.fov
 camera.near=Math.max(.0001,Math.min(.02,a.focus*.0002))
 camera.far=Math.max(500,a.focus*100)
 target.copy(a.target)
 camera.updateProjectionMatrix()
 camera.updateMatrixWorld()
 if(cinema?.enabled){
  filmPose(camera,cinema,time)
  a.eye.copy(camera.position)
  a.rotation.copy(camera.quaternion)
  a.fov=camera.fov
 }
 return a
}

// Offset the entrance pupil and shear the frustum back to the focus plane.
// The subject on that plane stays registered while the background defocuses.
export function lensSample(camera,pose,i,count){
 if(!pose?.aperture||count<2)return
 const radius=.0005*pose.aperture*Math.sqrt((i+.5)/count),angle=i*2.399963229728653
 const dx=radius*Math.cos(angle),dy=radius*Math.sin(angle),d=Math.max(.01,pose.focus)
 camera.translateX(dx)
 camera.translateY(dy)
 const p=camera.projectionMatrix.elements
 p[8]-=p[0]*dx/d
 p[9]-=p[5]*dy/d
 camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
 camera.updateMatrixWorld()
}
