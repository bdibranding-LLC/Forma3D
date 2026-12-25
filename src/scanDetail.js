import {Vector3} from 'three'
import {playbackArms} from './armRig.js'

// Anchor the tight inspection views to the animated skeleton. Moving by
// the same offset as the target preserves an orbit or a manual zoom.
export function detailFocus(view,root,aspect){
 if(view==='Mouth'){
  const head=root.getObjectByName('Head')
  if(!head?.isBone)return
  const slate=head.position.y<.105 // Neck to head in the measured bind pose.
  const offset=slate?new Vector3(.004,.018,.141):new Vector3(-.008,.005,.101)
  return {target:head.localToWorld(offset),direction:new Vector3(0,.025,1).normalize(),
   span:Math.max(.125,.154/aspect)}
 }
 if(view!=='RightHand'&&view!=='LeftHand')return
 const rig=playbackArms(root)
 const wrist=rig?.bones[view]??root.getObjectByName(view)
 const finger=rig?.joints.get(view+'Middle1')?.bone??root.getObjectByName(view+'Middle1')
 if(!wrist?.isBone||!finger?.isBone)return
 const target=finger.getWorldPosition(new Vector3()),anchor=wrist.getWorldPosition(new Vector3())
 const span=rig?target.distanceTo(anchor)*3.72:.301
 target.lerp(anchor,.07)
 const sign=view==='LeftHand'?1:-1
 return {target,direction:new Vector3(sign*.83,.1,1).normalize(),span:Math.max(span,span*1.01/aspect)}
}

export function trackDetail(view,root,camera,controls){
 const focus=detailFocus(view,root,camera.aspect)
 if(!focus)return
 camera.position.add(focus.target).sub(controls.target)
 controls.target.copy(focus.target)
 camera.updateMatrixWorld()
}
