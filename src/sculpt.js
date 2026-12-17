import {proportions} from './proportion.js'
import {lowerControls} from './lowerFace.js'
import {upperControls} from './upperFace.js'
import {facialHairSettings} from './facialHair.js'
export const dimensions=['lipHeight','lipWidth','upperLip','noseHeight','noseWidth',...proportions,...lowerControls,...upperControls]
export const densityDefaults={browDensity:72,lashDensity:65,mustacheThickness:55}
const colors=['eyeColor','browColor','lashColor','skinTone']
const signed=[...dimensions,'lashLength']
const validColor=x=>typeof x==='string'&&/^#[0-9a-f]{6}$/i.test(x)
export function sculptFor(project){
 const input=project?.sculpt??{}
 const settings={}
 for(const key of signed)settings[key]=Number.isFinite(input[key])?Math.max(-100,Math.min(100,Math.round(input[key]))):0
 for(const [key,fallback] of Object.entries(densityDefaults)){
  settings[key]=Number.isFinite(input[key])?Math.max(0,Math.min(100,Math.round(input[key]))):fallback
 }
 for(const key of colors)settings[key]=validColor(input[key])?input[key].toLowerCase():null
 return settings
}
export function validSculpt(value){
 if(value===undefined)return true
 return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([key,v])=>{
  if(colors.includes(key))return v===null||validColor(v)
  if(!Number.isInteger(v)||v>100)return false
  return Object.hasOwn(densityDefaults,key)?v>=0:signed.includes(key)&&v>=-100
 })
}
export function lipMode(project){
 return project?.relaxedLips===true?(project.matchedLips===true?'matched':'relaxed'):'previous'
}
export function lipSettings(mode){
 return {relaxedLips:mode==='matched'||mode==='relaxed',matchedLips:mode==='matched'}
}
export function faceSettings(project){
 if(project.source!=='brandon')return {}
 return {...lipSettings(lipMode(project)),sculpt:sculptFor(project),...facialHairSettings(project)}
}
// Coordinates are millimetres in the centred preview (X right, Y up, Z forward).
// This is the glTF counterpart of worker/face_sculpt.py.
function ramp(a,b,t){
 const u=Math.min(1,Math.max(0,(t-a)/(b-a)))
 return u*u*(3-2*u)
}
export function offsetAt(x,y,z,s,lipsOnly=false,out=[0,0,0]){
 const side=Math.abs(x)
 const h=y-(1585.5-3*ramp(11,25,side))
 const lip=ramp(37,23,side)*ramp(88,103,z)*ramp(1567,1578,y)*ramp(1601,1591,y)
 const upper=ramp(-.3,3,h)*ramp(10,5.3,h)*ramp(24,10,side)
 const nose=lipsOnly?0:ramp(31,17,side)*ramp(92,107,z)*ramp(1597,1606,y)*ramp(1654,1622,y)
 const dx=.00145*s.lipWidth*x*lip
 out[0]=dx+.0024*s.noseWidth*x*nose
 out[1]=(.035*s.lipHeight+.0135*s.upperLip*upper)*lip+.042*s.noseHeight*nose
 out[2]=.0135*s.upperLip*upper*lip-.007*dx*(2*x+dx)
 return out
}
