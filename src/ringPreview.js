import * as THREE from 'three'
import {buildRing} from './ringMesh.js'
import fit from './ringFit.json' with {type:'json'}
import {displayPose} from './poses.js'
import {createJewelryPreview} from './jewelryPreview.js'

// Frames are measured on the same Brandon body as the studio assets. Local
// Y points to the fingertip. Z points out of the hand, toward the setting.
export function ringMatrix(pose,{side,finger}){
 return new THREE.Matrix4().set(...fit[side][finger][pose])
}

export function ringFrame(piece,project,aspect){
 if(!piece||project.source!=='brandon')return null
 const m=ringMatrix(displayPose(project),piece)
 const sign=piece.side==='left'?1:-1
 const thumb=piece.finger==='thumb'
 return {
  target:new THREE.Vector3(0,0,.006).applyMatrix4(m),
  direction:new THREE.Vector3(sign*(thumb?.42:.18),.26,1).transformDirection(m),
  span:.084/Math.min(1,aspect)
 }
}

export function createRingPreview(options){
 return createJewelryPreview(options,'rings',(piece,pose)=>{
  const {rx,rz}=fit[piece.side][piece.finger]
  const group=buildRing(piece,rx,rz)
  group.matrix.copy(ringMatrix(pose,piece))
  return group
 })
}
