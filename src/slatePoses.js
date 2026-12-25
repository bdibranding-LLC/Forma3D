// A gesture can be left automatic on either side. Manual controls are
// angles in degrees, or percentages for the fan and individual curls.
export const handGestures=['auto','rest','wave','palm','point','fist','custom']
export const armLimits={
 reach:[-32,101],lift:[0,92],swivel:[-48,60],bend:[0,132],turn:[-100,100],wrist:[-53,54],tilt:[-25,30],
 spread:[0,100],thumb:[0,100],index:[0,100],middle:[0,100],ring:[0,100],pinky:[0,100]
}
export const armPresets={
 rest:{reach:-3,lift:11,swivel:-9,bend:18,turn:-8,wrist:4,tilt:0,spread:5,thumb:29,index:19,middle:26,ring:32,pinky:36},
 wave:{reach:42,lift:31,swivel:33,bend:119,turn:-84,wrist:4,tilt:0,spread:83,thumb:8,index:4,middle:6,ring:10,pinky:14},
 palm:{reach:14,lift:14,swivel:-19,bend:71,turn:74,wrist:-6,tilt:0,spread:36,thumb:14,index:11,middle:12,ring:16,pinky:21},
 point:{reach:53,lift:13,swivel:-13,bend:37,turn:-39,wrist:0,tilt:0,spread:0,thumb:67,index:2,middle:94,ring:94,pinky:95},
 fist:{reach:11,lift:14,swivel:-13,bend:76,turn:-34,wrist:0,tilt:0,spread:0,thumb:97,index:95,middle:95,ring:95,pinky:92}
}

export const wristFields=['turn','wrist','tilt']
export const armFields=['reach','lift','swivel','bend',...wristFields]
export const fingerFields=['spread','thumb','index','middle','ring','pinky']
export const manualParts={arm:armFields,wrist:wristFields,fingers:fingerFields,hand:[...wristFields,...fingerFields]}
export const poseFrames=480 // 8 seconds at the exported 60 Hz sampling rate

function angles(value){
 const out={}
 for(const [key,[min,max]] of Object.entries(armLimits)){
  const angle=value?.[key]
  // Earlier keys have no side-to-side wrist deviation.
  if(key==='tilt'&&angle===undefined)continue
  if(!Number.isFinite(angle)||angle<min||angle>max)return null
  out[key]=angle
 }
 return out
}

export function handSettings(value){
 if(!value||typeof value!=='object'||Array.isArray(value))return null
 const result={}
 for(const side of ['Right','Left']){
  const hand=value[side]
  if(hand===undefined)continue
  if(!handGestures.includes(hand?.gesture))return null
  if(hand.gesture==='auto')continue
  const saved=result[side]={gesture:hand.gesture}
  if(hand.gesture!=='custom')continue
  const base=angles(hand)
  if(!base)return null
  Object.assign(saved,base)
  if(hand.part!==undefined){
   if(typeof hand.part!=='string'||!Object.hasOwn(manualParts,hand.part))return null
   saved.part=hand.part
  }
  if(hand.keys===undefined)continue
  if(!Array.isArray(hand.keys)||hand.keys.length>=poseFrames)return null
  let last=0
  for(const key of hand.keys){
   const point=angles(key),frame=key?.frame
   if(!point||!Number.isInteger(frame)||frame<=last||frame>=poseFrames)return null
   ;(saved.keys??=[]).push({frame,...point})
   last=frame
  }
 }
 return result
}

// Shared by the project file, embedded GLB metadata and transient editor.
export function armSettings(value){
 if(!['idle','still','walk','native'].includes(value?.body))return null
 const hands=value.hands===undefined?{}:handSettings(value.hands)
 if(!hands)return null
 return {body:value.body,...(Object.keys(hands).length?{hands}:{})}
}

// Pose zero doubles as the end of the loop. Ease at each key to avoid
// overshoot on tight curls or when scrubbing across the loop boundary.
export function samplePose(hand,frame){
 if(!hand.keys?.length)return hand
 let a=hand,b=hand
 for(const point of hand.keys){
  if(point.frame>frame){b=point;break}
  a=point
 }
 const start=a.frame??0,end=b.frame??poseFrames
 const u=(frame-start)/(end-start),f=u*u*(3-2*u)
 const out={}
 for(const key in armLimits){
  if(key==='tilt'&&a[key]===undefined&&b[key]===undefined)continue
  const start=a[key]??0
  out[key]=start+((b[key]??0)-start)*f
 }
 return out
}

export function setPose(hand,frame,pose){
 if(!frame)return {...hand,...angles(pose)}
 const keys=(hand.keys??[]).filter(point=>point.frame!==frame)
 if(pose)keys.push({frame,...angles(pose)})
 const out={...hand}
 if(keys.length)out.keys=keys.sort((a,b)=>a.frame-b.frame)
 else delete out.keys
 return out
}
