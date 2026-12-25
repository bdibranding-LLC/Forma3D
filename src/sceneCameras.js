// A scene view is independent of selection, animation time and light settings.
// Retain the original viewport dimensions so render rounding never drifts.
export const cameraLimit=64
const vector=a=>Array.isArray(a)&&a.length===3&&a.every(n=>Number.isFinite(n)&&Math.abs(n)<=100000)
const label=s=>typeof s==='string'&&s.trim()&&s.length<=64&&!/[\x00-\x1f]/.test(s)
export function cameraRecord(frame,name,id=crypto.randomUUID()){
 if(!frame||!label(name)||!label(id))return null
 const {position,quaternion,target,width,height,fov}=frame
 if(!vector(position)||!vector(target)||Math.hypot(...position.map((n,i)=>n-target[i]))<=1e-7||
    !Array.isArray(quaternion)||quaternion.length!==4||!quaternion.every(Number.isFinite)||
    Math.abs(Math.hypot(...quaternion)-1)>=.0001||!Number.isFinite(fov)||fov<1||fov>150||
    ![width,height].every(n=>Number.isInteger(n)&&n>0&&n<=100000)||
    Math.max(width,height)>10*Math.min(width,height))return null
 return {id,name:name.trim(),position:[...position],target:[...target],quaternion:[...quaternion],width,height,fov}
}
export function validCameras(list){
 return Array.isArray(list)&&list.length<=cameraLimit&&list.every(c=>typeof c?.id==='string'&&cameraRecord(c,c.name,c.id))&&
  new Set(list.map(c=>c.id)).size===list.length
}
export function exportCameras(list=[]){
 if(!validCameras(list))throw Error('Check the saved scene cameras.')
 return list.map(c=>cameraRecord(c,c.name,c.id))
}

// Forma camera axes are right +X, up +Y and forward -Z. Unreal uses
// forward +X, right +Y and up +Z. The world changes basis to (z,-x,y),
// while the camera also turns 180 degrees about the new up axis.
export function unrealCamera(view){
 const point=([x,y,z])=>[100*z,-100*x,100*y]
 const [x,y,z,w]=view.quaternion
 const length=Math.hypot(x,y,z,w)
 const horizontalFov=360/Math.PI*Math.atan(Math.tan(view.fov*Math.PI/360)*view.width/view.height)
 return {...view,unrealWorld:{position:point(view.position),target:point(view.target),
  quaternion:[x,z,w,y].map(n=>n/length),horizontalFov}}
}
export function cameraRatio({width,height}){
 const gcd=(x,y)=>y?gcd(y,x%y):x
 const divisor=gcd(width,height)
 return width/divisor+':'+height/divisor
}
export function cameraBox(shot,width,height){
 const aspect=shot?shot.width/shot.height:width/height
 return {width:Math.round(Math.min(width,height*aspect)),height:Math.round(Math.min(height,width/aspect)),aspect}
}
export function recallCamera(shot,camera,orbit){
 orbit.target.fromArray(shot.target)
 camera.position.fromArray(shot.position)
 camera.fov=shot.fov
 camera.zoom=1
 camera.aspect=shot.width/shot.height
 const distance=camera.position.distanceTo(orbit.target)
 camera.near=distance*.0002
 camera.far=distance*100
 orbit.minDistance=distance*.003
 orbit.maxDistance=distance*40
 camera.updateProjectionMatrix()
 orbit.update()
 // Keep the exact rotation even at the poles where lookAt is ambiguous.
 camera.position.fromArray(shot.position)
 camera.quaternion.fromArray(shot.quaternion)
 camera.updateMatrixWorld()
}
