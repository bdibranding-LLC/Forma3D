// Only these signed, dimensionless adjustments are kept with the body.
// Never serialize the images, image dimensions or detected points.
export const neutralLikeness={jaw:0,cheeks:0,chinWidth:0,nose:0,chin:0,forehead:0}
export function likenessRecord(value){
 const result={}
 for(const key of Object.keys(neutralLikeness)){
  const n=value?.[key]??0
  if(!Number.isFinite(n)||Math.abs(n)>1)throw Error('Check facial proportions.')
  result[key]=n
 }
 return result
}

const signed=(value,center,range)=>Math.round(100*Math.max(-1,Math.min(1,(value-center)/range)))/100
// Work in image pixels so the same photo cropped to different aspect ratios
// produces the same proportions. The forehead/chin axis also removes roll.
function measure({points,width,height},profile){
 const error=profile?'side':'front'
 const p=i=>{
  const point=points?.[i]
  if(!point||![point.x,point.y,width,height].every(Number.isFinite))throw Error(error)
  return [point.x*width,point.y*height]
 }
 const [x,y]=p(10),[u,v]=p(152)
 const h=Math.hypot(x-u,y-v)
 if(h<64)throw Error(error)
 const lateral=i=>{
  const [a,b]=p(i)
  return ((a-x)*(v-y)-(b-y)*(u-x))/(h*h)
 }
 const span=(a,b)=>Math.abs(lateral(a)-lateral(b))
 const widthRatio=span(234,454)
 const yaw=lateral(1)-(lateral(234)+lateral(454))/2
 if(!profile){
  if(Math.abs(yaw)>.16||widthRatio<.46||widthRatio>1.3)throw Error(error)
  return {
   jaw:signed(span(172,397)/widthRatio,.81,.13),
   cheeks:signed(widthRatio,.77,.14),
   chinWidth:signed(span(176,400)/widthRatio,.48,.12)
  }
 }
 if(Math.abs(yaw)<.17)throw Error(error)
 const forward=Math.sign(yaw)
 // Midline landmarks on a side or three-quarter view. The nose's distance
 // from the bridge and upper lip is independent of absolute camera scale.
 return {
  nose:signed(forward*(lateral(1)-.5*(lateral(168)+lateral(0))),.115,.075),
  chin:signed(forward*(lateral(199)-lateral(0)),-.035,.075),
  forehead:signed(forward*(lateral(9)-lateral(168)),.016,.045)
 }
}
export function fitLikeness(front,side,previous){
 // A front view measures widths only. Keep manual or previously fitted
 // depth until the artist supplies a side view or resets the proportions.
 return {...likenessRecord(previous),...measure(front,false),...side&&measure(side,true)}
}
