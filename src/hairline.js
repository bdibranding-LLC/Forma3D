import {hasGroom} from './hairColor.js'

export const originalLine=Object.freeze({height:0,left:0,right:0,peak:0})
export const limits={height:[-15,15],left:[-15,15],right:[-15,15],peak:[0,12]}
export function validHairline(value){
 return value==null||typeof value==='object'&&!Array.isArray(value)&&
  Object.entries(value).every(([key,v])=>Object.hasOwn(limits,key)&&Number.isInteger(v)&&v>=limits[key][0]&&v<=limits[key][1])
}
export const isAdjusted=line=>!!line&&Object.values(line).some(Boolean)
export function getHairline(p){
 const line=hasGroom(p)&&p.hairlines?.[p.hair]
 return line&&validHairline(line)?{...originalLine,...line}:originalLine
}
export const editedLine=p=>isAdjusted(getHairline(p))
export function hairlinePatch(p,line){
 const hairlines={...p.hairlines}
 if(hasGroom(p)){
  if(validHairline(line)&&isAdjusted(line))hairlines[p.hair]={...originalLine,...line}
  else delete hairlines[p.hair]
 }
 return {hairlines}
}

const deg=180/Math.PI
function smooth(a,b,x){
 const v=Math.min(1,Math.max(0,(x-a)/(b-a)))
 return v*v*(3-2*v)
}
function sample(surface,azimuth,polar){
 const {stepsPerDegree:s,azMin,azMax,polarMin,polarMax,radii}=surface
 const w=(azMax-azMin)*s,h=(polarMax-polarMin)*s
 const u=Math.min(w,Math.max(0,(azimuth-azMin)*s))
 const v=Math.min(h,Math.max(0,(polar-polarMin)*s))
 const i=Math.min(w-1,Math.floor(u)),j=Math.min(h-1,Math.floor(v))
 const first=j*(w+1)+i,last=first+w+1
 return ((1-u+i)*radii[first]+(u-i)*radii[first+1])*(1-v+j)+
        ((1-u+i)*radii[last]+(u-i)*radii[last+1])*(v-j)
}

// Cache only the frontal arc. No strand walks, geometry rebuilding or GPU
// readbacks during a drag. The cache dies with the original root buffer.
const cached=new WeakMap()
function prepare(roots,surface){
 const [cx,cy,cz]=surface.origin
 const index=[],coeffs=[]
 for(let k=0;k<roots.length;k+=3){
  const x=roots[k]-cx,y=roots[k+1]-cy,z=roots[k+2]-cz
  if(z<=0)continue
  const az=Math.atan2(x,z),a=Math.abs(az)*deg
  if(a>=75)continue
  const h=Math.sqrt(x*x+z*z),polar=Math.atan2(h,y),t=polar*deg
  if(t<=15||t>=99)continue
  const f=smooth(15,46,t)*(1-smooth(67,81,t))
  const front=(1-smooth(17,46,a))*f
  const peak=(1-smooth(0,18,a))*f
  const side=smooth(14,42,a)*(1-smooth(55,75,a))*smooth(20,54,t)*(1-smooth(80,99,t))
  if(!front&&!peak&&!side)continue
  const radius=Math.sqrt(h*h+y*y)
  index.push(k)
  coeffs.push(az,polar,radius-sample(surface,az*deg,t),.001/radius,Math.sign(az)*.00076/Math.max(.06,h),front,peak,side)
 }
 const data={surface,index:new Uint32Array(index),coeffs:new Float64Array(coeffs)}
 cached.set(roots,data)
 return data
}

// Match worker deformation in the neutral groom frame, before manual fitting.
// Transport the root's original distance from skin to the new scalp position.
export function computeOffsets(roots,params,surface,output=new Float32Array(roots.length/3*4)){
 output.fill(0)
 if(!isAdjusted(params))return output
 let data=cached.get(roots)
 if(data?.surface!==surface)data=prepare(roots,surface)
 const {index,coeffs:c}=data,[cx,cy,cz]=surface.origin
 const {height,peak,left,right}={...originalLine,...params}
 for(let n=0;n<index.length;n++){
  const j=n*8,temple=c[j+7]*(c[j]>0?left:right)
  const shift=height*c[j+5]+.65*temple-peak*c[j+6]
  if(!shift&&!temple)continue
  const az=c[j]+c[j+4]*temple,polar=c[j+1]-c[j+3]*shift
  const r=sample(surface,az*deg,polar*deg)+c[j+2],ring=r*Math.sin(polar)
  const k=index[n],q=k/3*4
  output[q]=cx+ring*Math.sin(az)-roots[k]
  output[q+1]=cy+r*Math.cos(polar)-roots[k+1]
  output[q+2]=cz+ring*Math.cos(az)-roots[k+2]
 }
 return output
}

// Some cuts have side and back hair only. Don't offer controls that move
// no root by even a tenth of a millimeter over their full range.
export function frontCoverage(roots,surface){
 let data=cached.get(roots)
 if(data?.surface!==surface)data=prepare(roots,surface)
 const {coeffs}=data
 let height=false,peak=false
 for(let j=0;j<coeffs.length&&!(height&&peak);j+=8){
  height ||= coeffs[j+5]*15>=.1
  peak ||= coeffs[j+6]*12>=.1
 }
 return {height,peak}
}

// Trace the lower edge of the actual roots. Ignore isolated stray hairs.
// Sparse parts use nearby samples, with a scalp anchor for large bare areas.
export function guideRoots(roots,surface){
 const [cx,cy,cz]=surface.origin
 const bins=Array.from({length:25},()=>[])
 for(let k=0;k<roots.length;k+=3){
  const x=roots[k]-cx,y=roots[k+1]-cy,z=roots[k+2]-cz
  if(z<=0)continue
  const i=Math.round(Math.atan2(x,z)*deg/4)+12
  if(!bins[i])continue
  const t=Math.atan2(Math.sqrt(x*x+z*z),y)*deg
  if(t>21&&t<=(Math.abs(i-12)<7?78:94))bins[i].push(t)
 }
 const line=new Float32Array(bins.length*3)
 const edges=bins.map(b=>b.sort((a,b)=>a-b)[Math.floor(b.length*.98)])
 edges.forEach((t,i)=>{
  const a=(i-12)*4
  const near=edges[i-1]??t,far=edges[i+1]??t
  const angle=t==null?(near??far??(57+Math.max(0,Math.abs(a)-24)*.8)):(near+2*t+far)/4
  const r=sample(surface,a,angle),ring=r*Math.sin(angle/deg)
  line.set([cx+ring*Math.sin(a/deg),cy+r*Math.cos(angle/deg),cz+ring*Math.cos(a/deg)],i*3)
 })
 return line
}
