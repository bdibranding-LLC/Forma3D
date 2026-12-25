export const neutralView={yaw:0,pitch:0,zoom:1,x:0,y:0}
export const neutralPhoto={x:0,y:0,scale:1,angle:0}
export function referenceView(alignment){
  return {photo:{...neutralPhoto,...alignment},orbit:{...neutralView,...alignment?.orbit},full:!!alignment?.full}
}
export const clamp=(n,a,b)=>Math.max(a,Math.min(n,b))
export const faceFrame={target:[0,1.615,.03],width:.295,height:.355,distance:1.23}
export const bodyFrame={target:[0,.9,0],width:1.94,height:2.12,distance:4.65}
export function frameHeight(frame,aspect){
  return Math.max(frame.height,frame.width/aspect)
}
// Positions use viewport height as the unit and the viewport centre as origin.
// Two eye clicks define one similarity transform. The photo is never stretched.
export function alignEyes(a,b,aspect){
  const [left,right]=a.x<b.x?[a,b]:[b,a]
  const dx=right.x-left.x,dy=right.y-left.y
  const length=Math.hypot(dx,dy)
  if(length<.02||dx<.01)throw Error('Choose two distinct eyes across the photo.')
  const {distance,target}=faceFrame
  const unit=distance/(distance+target[2]-.10007)/frameHeight(faceFrame,aspect)
  const scale=.06182*unit/length
  if(scale<.05||scale>20)throw Error('Choose a closer head crop with both eyes visible.')
  const angle=-Math.atan2(dy,dx)
  const x=(left.x+right.x)/2,y=(left.y+right.y)/2
  return {angle:angle*180/Math.PI,scale,x:-scale*(x*Math.cos(angle)-y*Math.sin(angle)),
    y:-(1.65006-target[1])*unit-scale*(x*Math.sin(angle)+y*Math.cos(angle))}
}
