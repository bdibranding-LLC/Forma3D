import {ramp} from './scanAnatomy.js'
import {jawShift,jawAdvance} from './mouthMotion.js'

// Measured on each photographed lip boundary, in 2 mm columns.
// Points are relative to the mouth centre in the unposed scan.
const juniper=[2.77,2.63,2.39,2.17,1.91,1.52,.93,.33,-.26,-.71,-.99,-1.16,-1.12,-.96,-.70,-.4,-.04,.43,.97,1.3,1.63,1.92,2.12,2.33,2.54]
const slate=[-3.48,-3.19,-2.83,-2.1,-1.5,-1.13,-.67,0,.46,.75,.81,.74,.63,.38,.22,.08,.05,.18,.43,.66,.8,.89,.8,.54,.11,-.42,-1.12,-1.91,-2.67,-3.14,-3.4]
export const lipWidth=first=>first?23:28
export function contactLine(first,x){
 const samples=first?juniper:slate
 const t=Math.max(0,Math.min(samples.length-1,x*.5+(samples.length-1)*.5))
 const i=Math.min(samples.length-2,Math.floor(t)),u=t-i
 const a=samples[i],b=samples[i+1]
 const d0=.5*(b-(samples[i-1]??a)),d1=.5*((samples[i+2]??b)-a)
 return a+(b-a)*u*u*(3-2*u)+u*(1-u)*(d0*(1-u)-d1*u)
}

// Cut through the actual triangles where the upper and lower lips meet.
// Interpolate every attribute along the same edge, including UVs on
// separate atlas islands. At rest the two banks coincide exactly.
export function separateLips(name,attrs,indices){
 const first=name==='Juniper',cx=first?-11:4,cy=first?1517:1629
 const p=attrs.POSITION,n=p.length/3,limit=lipWidth(first)+4
 const gap=new Float32Array(n),side=new Int8Array(n)
 for(let v=0;v<n;v++){
  const x=p[3*v]*1000-cx,y=p[3*v+1]*1000-cy
  const distance=y-contactLine(first,x)
  gap[v]=Math.abs(distance)<.02?(distance<0?-.02:.02):distance
  side[v]=gap[v]<0?-1:1
 }
 const split=[],edges=new Map(),rim=[],triangles=[]
 const intersection=(a,b)=>{
  if(b<a)[a,b]=[b,a]
  const key=a*n+b
  if(!edges.has(key)){
   const t=gap[a]/(gap[a]-gap[b])
   edges.set(key,n+2*split.length)
   split.push({a,b,t})
  }
  return edges.get(key)
 }
 for(let i=0;i<indices.length;i+=3){
  const a=indices[i],b=indices[i+1],c=indices[i+2]
  if((side[a]===side[b]&&side[b]===side[c])||p[3*a+2]<(first?.057:.09)||
    Math.abs(p[3*a]*1000-cx)>limit||Math.abs(gap[a])>9){
   triangles.push(a,b,c)
   continue
  }
  // Rotate to the lone vertex. Keep the winding of the original face.
  const [u,v,w]=side[b]===side[c]?[a,b,c]:side[a]===side[c]?[b,c,a]:[c,a,b]
  const l=intersection(u,v),r=intersection(u,w)
  const lower=+(side[u]<0),other=1-lower
  triangles.push(u,l+lower,r+lower,l+other,v,w,l+other,w,r+other)
  rim.push([l,r])
 }
 const result={},bank=new Int8Array(n+2*split.length)
 bank.set(side)
 for(const [key,values] of Object.entries(attrs)){
  // Joint IDs are categorical. Rebind the new surface after cutting.
  if(key==='JOINTS_0'||key==='WEIGHTS_0')continue
  const stride=values.length/n,data=new values.constructor(stride*bank.length)
  data.set(values)
  for(const [i,{a,b,t}] of split.entries()){
   const v=n+2*i
   bank[v]=1;bank[v+1]=-1
   for(let j=0;j<stride;j++){
    const k=v*stride+j
    data[k]=values[a*stride+j]*(1-t)+values[b*stride+j]*t
   }
   if(key==='NORMAL'){
    const k=v*3,len=Math.hypot(data[k],data[k+1],data[k+2])
    for(let j=0;j<3;j++)data[k+j]/=len
   }
   data.copyWithin((v+1)*stride,v*stride,(v+1)*stride)
  }
  result[key]=data
 }
 return {attrs:result,indices:new Uint32Array(triangles),bank,rim}
}

export const mouthShapes=['jawOpen','jawLeft','jawRight','jawForward','mouthClose','mouthFunnel','mouthPucker',
 'mouthUpperUpRight','mouthUpperUpLeft','mouthLowerDownRight','mouthLowerDownLeft',
 'mouthStretchRight','mouthStretchLeft','mouthRollUpper','mouthRollLower','mouthLeft','mouthRight','roundSeal']

// A rounded vowel narrows the opening itself, not just the lips. Scale
// this corner contact with the gap so closed or pressed lips cannot invert.
export function roundSeal(values){
 const {jawOpen=0,mouthClose=0,mouthFunnel=0,mouthPucker=0}=values
 const round=Math.min(1,1.48*mouthFunnel+.79*mouthPucker)
 return round*Math.min(1,Math.max(0,jawOpen-mouthClose)+.148*mouthFunnel)
}

// Move the chin and bottom teeth as one jaw. Let the lower lip ride
// forward over the incisors. At the commissures both sheets always
// blend into the same cheek, including in the rounded vowel poses.
export function mouthField(first,x,y,z,lower,put){
 const a=Math.abs(x),width=lipWidth(first)
 const dy=y-contactLine(first,x),abs=Math.abs(dy)
 const apex=Math.max(0,1-(a/width)**2.83)**1.03*ramp(a,width,width*.86)
 const seat=ramp(dy,9,-18)
 const corner=apex*ramp(abs,17,5)
 const hinge=(seat+(Number(lower)-seat)*corner)*ramp(a,width+30,width+7)*ramp(y,-63,-42)
 const support=corner*ramp(abs,16,6)
 const swing=.214*(z-(first?1:30))+.026*(y-56)
 const retreat=.182*(y-31)-1.7
 const drop=-(swing-2.3*support)
 put(0,-.013*x*hinge,drop*hinge,retreat*hinge)
 const slide=ramp(dy,8,-12)*ramp(a,width+19,width)*ramp(y,-62,-38)
 put(1,jawShift*slide,0,0)
 put(2,-jawShift*slide,0,0)
 put(3,0,0,jawAdvance*slide)
 if(abs>27)return
 const touch=corner*(Number(lower)-.24)
 put(4,.013*x*touch,-drop*touch,2.3*corner-retreat*touch)
 const pad=ramp(abs,first?17:23,5)*ramp(a,width+12,.76*width)
 const ring=ramp(a,width+5,width*.69)*ramp(abs,15,5)
 put(5,-.215*x*pad,.26*dy*ring+(lower?-1.12:2.9)*corner,4.8*pad)
 put(6,-.291*x*pad,.092*dy*ring,6.9*pad)
 const left=ramp(x,-10,10)
 for(let j=0;j<2;j++){
  const part=j?left:1-left
  const direction=j?1:-1
  const rise=lower?0:part*corner*(6.8+1.2*ramp(a,0,10))
  const fall=lower?part*corner*5.5:0
  put(7+j,0,rise,-.26*rise)
  put(9+j,0,-fall,-.19*fall)
  const pull=part*ramp(a,.5,width)*ramp(a,width+25,width)*ramp(abs,24,6)
  put(11+j,direction*4.6*pull,-.76*pull,-2.1*pull)
 }
 const roll=corner*Math.exp(-((dy/5)**2))
 put(lower?14:13,0,-.49*dy*roll,-1.95*roll)
 put(15,3.6*pad,0,-.076*x*pad)
 put(16,-3.6*pad,0,.076*x*pad)
 const round=ramp(a,width*.18,width*.85)*corner*(Number(lower)-.28)
 put(17,-.088*x*ring,-.91*drop*round,-.78*retreat*round)
}
