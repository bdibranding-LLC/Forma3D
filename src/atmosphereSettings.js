export const outdoorDefaults={enabled:false,hour:14,endHour:20,animate:false,seconds:8,clouds:.36,
 fog:.012,weather:'clear',amount:.5,lights:[],sky:true,hdr:1,rotation:0}
export const pointLight=()=>({position:[-2,2,1],end:[2,2,1],color:'#ffcf9f',power:12,endPower:6,moving:false})
export const cinemaDefaults={enabled:false,lens:0,ev:0,handheld:.12,vignette:.28,distortion:.035,grain:.1,grade:'neutral'}
export function surfaceWater(a,t){
 if(!a?.enabled||!a.response||a.weather!=='rain')return 0
 return 1-Math.exp(-3*a.amount*Math.min(1,Math.max(0,t/a.seconds)))
}
const range=(v,a,b)=>Number.isFinite(v)&&v>=a&&v<=b
const point=v=>Array.isArray(v)&&v.length===3&&v.every(n=>range(n,-10000,10000))
export function atmosphereRecord(value){
 const {enabled,hour,endHour,animate,seconds,clouds,fog,weather,amount,lights,sky,hdr,rotation}=value
 function check(ok){if(!ok)throw Object.assign(Error('Check lighting and weather.'),{status:400})}
 check([enabled,animate,sky].every(v=>typeof v==='boolean')&&[hour,endHour].every(v=>range(v,0,24))&&
  [clouds,amount].every(v=>range(v,0,1))&&range(fog,0,.4)&&range(seconds,.1,600)&&
  range(hdr,0,8)&&range(rotation,-180,180)&&['clear','rain','snow'].includes(weather)&&Array.isArray(lights)&&lights.length<=8)
 const extra={}
 if(value.response!==undefined){
  check(typeof value.response==='boolean'&&range(value.breeze,0,20))
  extra.response=value.response
  extra.breeze=value.breeze
 }
 if(value.cinema!==undefined){
  check(!!value.cinema)
  const {enabled,lens,ev,handheld,vignette,distortion,grain,grade}=value.cinema
  check(typeof enabled==='boolean'&&(lens===0||range(lens,12,200))&&range(ev,-3,3)&&
   [handheld,vignette,grain].every(v=>range(v,0,1))&&range(distortion,-1,1)&&
   ['neutral','amber','blue','silver'].includes(grade))
  extra.cinema={enabled,lens,ev,handheld,vignette,distortion,grain,grade}
 }
 return {...extra,enabled,hour,endHour,animate,seconds,clouds,fog,weather,amount,sky,hdr,rotation,
  lights:lights.map(({position,end,color,power,endPower,moving,radius})=>{
   check(point(position)&&point(end)&&typeof color==='string'&&/^#[0-9a-f]{6}$/i.test(color)&&
    range(power,0,5000)&&range(endPower,0,5000)&&typeof moving==='boolean')
   check(radius===undefined||range(radius,0,2))
   return {position,end,color,power,endPower,moving,...(radius===undefined?{}:{radius})}
  })}
}
export function atmosphereAt(p,t){
 const u=Math.max(0,Math.min(1,t/p.seconds)),ease=u*u*(3-2*u)
 const mix=(a,b)=>a+(b-a)*ease
 const hour=p.animate?(p.hour+((p.endHour-p.hour+24)%24||24)*u)%24:p.hour
 const angle=(hour-6)*Math.PI/12
 const day=Math.max(0,Math.min(1,Math.sin(angle)*2+.23))
 return {hour,angle,day,lights:p.lights.map(a=>a.moving?
  {color:a.color,power:mix(a.power,a.endPower),position:a.position.map((v,i)=>mix(v,a.end[i]))}:a)}
}
