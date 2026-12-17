import * as THREE from 'three'
import {createJewelryPreview} from './jewelryPreview.js'
import {buildWrist} from './wristMesh.js'
import {displayPose} from './poses.js'
import {activeWristwear} from './wristwear.js'
import fit from './wristFit.json' with {type:'json'}

// Forearm-tail frames sampled on the same rig as the four body previews.
// Local Y runs up the forearm. Local Z points out through the watch face.
export function wristMatrix(pose,side){
 return new THREE.Matrix4().set(...fit.poses[pose][side])
}

export function wristFrame(piece,project,aspect){
 if(!piece||project.source!=='brandon')return null
 const m=wristMatrix(displayPose(project),piece.side)
 const sign=piece.side==='left'?1:-1
 return {
  target:new THREE.Vector3(0,piece.kind==='watch'?.04:.022,.009).applyMatrix4(m),
  direction:new THREE.Vector3(-sign*.4,-.22,1).transformDirection(m),
  span:.17/Math.min(1,aspect)
 }
}

export function sleevePush(project){
 const sides={left:0,right:0}
 for(const {side,kind} of activeWristwear(project))
  sides[side]=Math.max(sides[side],fit[kind].push)
 return sides
}

// Use the untouched pose buffer every time. This displacement is continuous
// across the rib, seam and fleece boundaries and fades out before the elbow.
export function liftSleeve(positions,pose,push,name){
 const panel=fit.sleeves[name]
 if(!panel||panel.count*3!==positions.length)return
 const q=new THREE.Vector3()
 for(const side of ['left','right']){
  if(!push[side])continue
  const m=wristMatrix(pose,side), inverse=m.clone().invert()
  // A relaxed arm can be close to the lower hem. Only use the authored
  // sleeve vertices, even where the two panels enter the same volume.
  const [start,end]=panel[side]
  for(let i=start*3;i<end*3;i+=3){
   q.fromArray(positions,i).applyMatrix4(inverse)
   if(q.y<=-.045||q.y>=.225||q.x*q.x+q.z*q.z>=.105**2)continue
   const t=Math.min(1,(.225-q.y)/.18)
   const weight=t*t*(3-2*t),r=Math.hypot(q.x,q.z)
   const scale=r>0?1+weight*.010*THREE.MathUtils.clamp((.046-r)/.012,0,1)/r:1
   q.set(q.x*scale,q.y+push[side]*weight,q.z*scale).applyMatrix4(m).toArray(positions,i)
  }
 }
}

export function createWristPreview(options){
 return createJewelryPreview(options,'wristwear',(piece,pose)=>{
  const {rx,rz,x,y,z}=fit[piece.kind]
  const group=buildWrist(piece,rx,rz)
  group.matrix.copy(wristMatrix(pose,piece.side)).multiply(
   new THREE.Matrix4().makeTranslation(piece.side==='left'?x:-x,y,z))
  return group
 },(body,pieces)=>{
  // Restore the original silver strands when the right wrist is cleared.
  const stock=body.getObjectByName('Bracelet')
  if(stock)stock.visible=!pieces.some(p=>p.side==='right')
 })
}
