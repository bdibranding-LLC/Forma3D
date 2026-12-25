import {expressionSample} from './expressionCapture.js'
import {packFacePreview} from './facePreview.js'
import {mouthEvidence,syncPerformance,speechKey} from './speechSync.js'

// The pose tracker provides an anatomical left/right reference even when
// the two hands cross the centre of the picture. Keep crops in pixel space
// and map the overlay back into the original, possibly portrait, frame.
const sides=['Left','Right']
const usable=p=>p&&(p.visibility??1)>.25&&p.x>=0&&p.x<=1&&p.y>=0&&p.y<=1
const distance=(a,b,{width,height})=>Math.hypot((a.x-b.x)*width,(a.y-b.y)*height)
const clamp=v=>Math.max(0,Math.min(1,v))
const finite=p=>[p.x,p.y,p.z].every(Number.isFinite)

function region(frame,ctx,center,size){
 const {width,height}=frame
 if(!center||!Number.isFinite(size)||size>=Math.max(width,height))return {image:frame,project:p=>p}
 const x=center.x*width-size/2,y=center.y*height-size/2
 ctx.fillStyle='#333'
 ctx.fillRect(0,0,ctx.canvas.width,ctx.canvas.height)
 ctx.drawImage(frame,x,y,size,size,0,0,ctx.canvas.width,ctx.canvas.height)
 return {image:ctx.canvas,project:p=>({x:(x+size*p.x)/width,y:(y+size*p.y)/height,z:p.z*size/width})}
}

export function readDetails(frame,pose,time,ctx,faceTracker,handTracker,sync,handSides=sides){
 const out={}
 const span=(a,b)=>usable(pose?.[a])&&usable(pose[b])?distance(pose[a],pose[b],frame):0
 const shoulders=span(11,12)
 if(faceTracker){
  const nose=pose?.[0]
  const crop=region(frame,ctx,usable(nose)?nose:null,Math.max(64,span(7,8)*2.8,shoulders*1.12,span(2,5)*5))
  const face=faceTracker.detectForVideo(crop.image,time)
  const points=face.faceLandmarks[0]?.map(crop.project)
  if(points?.length&&(!usable(nose)||distance(nose,points[1],frame)<Math.max(32,shoulders*.45))){
   const values=face.faceBlendshapes[0]?.categories.filter(c=>c.categoryName!=='_neutral'&&Number.isFinite(c.score))
   if(values?.length){
    const scores=Object.fromEntries(values.map(c=>[c.categoryName,clamp(c.score)]))
    out.face=expressionSample(scores,points,frame)
    if(sync)out.mouth=mouthEvidence(frame,points,ctx,sync.tongue)
    out.facePoints=packFacePreview(points)
   }
  }
 }
 if(handTracker&&handSides.length){
  const candidates=[]
  let full=false
  function detect({image,project}){
   if(image===frame){
    if(full)return
    full=true
   }
   const result=handTracker.detect(image)
   result.landmarks.forEach((points,i)=>{
    const world=result.worldLandmarks[i]
    if(world?.length!==21||!world.every(finite)||points.length!==21)return
    const label=result.handedness[i]?.[0]
    candidates.push({points:points.map(project),side:label?.categoryName,score:label?.score??0,
     world:world.map(p=>[p.x,-p.y,-p.z])})
   })
  }
  const wrists=[pose?.[15],pose?.[16]]
  function cropWrist(i){
   const wrist=wrists[i]
   if(!usable(wrist))return
   const tip=pose[19+i]
   const center=usable(tip)?{x:(wrist.x+tip.x)/2,y:(wrist.y+tip.y)/2}:wrist
   const size=Math.max(64,span(15+i,19+i)*2.8,span(13+i,15+i)*1.55,shoulders*.95)
   detect(region(frame,ctx,center,size))
  }
  const assign=()=>assignHands(candidates,wrists,frame,shoulders)
  const wholeFrame=()=>detect({image:frame,project:p=>p})
  if(handSides.length===1){
   // Try the only wrist that can drive this rig. Both pose wrists still
   // inform assignment, even when handedness labels disagree with the pose.
   const side=handSides[0],i=sides.indexOf(side)
   cropWrist(i)
   let hand=assign()[side]
   if(!hand||span(15,16)<=Math.max(40,shoulders*.5)){
    cropWrist(1-i)
    hand=assign()[side]
   }
   if(!hand&&!full){
    wholeFrame()
    hand=assign()[side]
   }
   out.hands=hand?{[side]:hand}:{}
  }else{
   cropWrist(0)
   cropWrist(1)
   if(!candidates.length)wholeFrame()
   out.hands=assign()
  }
 }
 return out
}

export function assignHands(candidates,wrists,frame,shoulders){
 const pairs=[]
 for(const hand of candidates){
  for(const [i,side] of sides.entries()){
   const wrist=wrists[i]
   const palm=distance(hand.points[0],hand.points[9],frame)
   const limit=Math.max(20,shoulders*.42,palm*1.35)
   if(usable(wrist)){
    const d=distance(wrist,hand.points[0],frame)
    if(d<=limit)pairs.push({side,hand,cost:d/limit+(hand.side===side?0:.08)})
   }else if(hand.side===side)pairs.push({side,hand,cost:2-hand.score})
  }
 }
 // Overlapping crops can both detect the same palm. A wrist may drive
 // only one side, including when a second hand has left the picture.
 const hands={}
 for(const {side,hand} of pairs.sort((a,b)=>a.cost-b.cost)){
  if(hands[side]||Object.values(hands).some(h=>
   distance(h.points[0],hand.points[0],frame)<Math.max(5,.55*distance(h.points[0],h.points[9],frame))))continue
  hands[side]=hand
 }
 return hands
}

// Interpolate misses of one or two samples. Long gaps return to rest.
function smooth(input,mix,filter=mix){
 const values=input.slice()
 for(let i=0;i<values.length;i++){
  if(values[i]||!values[i-1])continue
  const b=values[i+1]??values[i+2]
  if(b)values[i]=mix(values[i-1],b,values[i+1] ? .5 : 1/3)
 }
 return values.map((p,i)=>{
  if(!p||!values[i-1]||!values[i+1])return p
  return filter(p,mix(values[i-1],values[i+1],.5),.22)
 })
}
const blend=(a,b,t)=>a+(b-a)*t
export function finishDetails(samples,{face,fingers,lipSync,tongue,audio,handSides=sides}){
 const details={},coverage={}
 if(face||lipSync){
  const faces=lipSync===undefined?samples.map(s=>s.face??null):syncPerformance(samples,audio,{face,lipSync,tongue})
  if(face)coverage.face=faces.filter(Boolean).length
  if(lipSync){
   coverage.lips=samples.filter(s=>s.mouth).length
   details.sync={audio:!!audio,tongue:!!tongue}
  }
  const mixFace=(a,b,t,filter=false)=>Object.fromEntries(Object.keys(a).map(k=>{
   // Preserve single-frame blinks and full lip closures.
   const speech=speechKey.test(k)
   const mix=filter&&k.startsWith('eyeBlink')?t*(1-a[k]):
    filter&&lipSync&&speech?(a[k]===0?0:t*.45):t
   return [k,blend(a[k],b[k]??0,mix)]
  }))
  details.face=smooth(faces,mixFace,(a,b,t)=>mixFace(a,b,t,true))
 }
 if(fingers){
  details.hands={}
  for(const side of handSides){
   const poses=samples.map(s=>s.hands?.[side]?.world??null)
   coverage[side]=poses.filter(Boolean).length
   details.hands[side]=smooth(poses,(a,b,t)=>a.map((p,i)=>p.map((v,k)=>blend(v,b[i][k],t))))
  }
 }
 return {...details,coverage}
}
