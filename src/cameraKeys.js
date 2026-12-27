// Keyboard control for an orbit camera, so the 3D view can be used without a
// mouse. Arrow keys orbit, Shift with arrows pans, plus and minus zoom.
import {Spherical,Vector3} from 'three'

import {translator} from './languages.js'

// The 3D views are built outside React, so their spoken descriptions read
// the language from the page. They update the next time the view is built.
export const pageText=()=>translator(document.documentElement.lang)
export const cameraKeyHint=()=>' '+pageText()('Keys: arrows orbit, Shift and arrows pan, plus and minus zoom.')
const TURN=Math.PI/24,ZOOM=1.12,SLIDE=.06
const moves={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}

// Returns true when the key moved the camera. `limits` is the orbit control,
// read for its distance and polar limits.
export function cameraKey(camera,target,event,limits={}){
 if(event.ctrlKey||event.metaKey||event.altKey)return false
 const offset=new Vector3().subVectors(camera.position,target)
 const move=moves[event.key]
 const zoom=event.key==='+'||event.key==='='?1/ZOOM:event.key==='-'||event.key==='_'?ZOOM:0
 if(!move&&!zoom)return false
 if(move&&event.shiftKey){
  const distance=offset.length()*SLIDE
  const right=new Vector3().setFromMatrixColumn(camera.matrix,0),up=new Vector3().setFromMatrixColumn(camera.matrix,1)
  const slide=right.multiplyScalar(move[0]*distance).addScaledVector(up,-move[1]*distance)
  camera.position.add(slide)
  target.add(slide)
  return true
 }
 const orbit=new Spherical().setFromVector3(offset)
 if(move){
  orbit.theta-=move[0]*TURN
  orbit.phi=Math.min(limits.maxPolarAngle??Math.PI,Math.max(limits.minPolarAngle??0,orbit.phi+move[1]*TURN))
  orbit.makeSafe()
 }else{
  orbit.radius=Math.min(limits.maxDistance??Infinity,Math.max(limits.minDistance??0,orbit.radius*zoom))
 }
 camera.position.copy(target).add(offset.setFromSpherical(orbit))
 camera.lookAt(target)
 return true
}

// Makes the canvas a tab stop and moves the camera while it has focus.
export function cameraKeys(canvas,camera,controls,moved){
 canvas.tabIndex=0
 function press(event){
  if(event.defaultPrevented||!controls.enabled||!cameraKey(camera,controls.target,event,controls))return
  event.preventDefault()
  moved?.()
  controls.update()
 }
 canvas.addEventListener('keydown',press)
 return ()=>canvas.removeEventListener('keydown',press)
}
