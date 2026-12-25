export const dialogueDefaults={mouth:100,expression:55,gesture:50,offset:0,mood:'warm',style:'hands',cues:[]}
export const cueLabels={closed:['Close lips','Cerrar labios'],open:['Open jaw','Abrir mandíbula'],round:['Round lips','Redondear labios'],
 smile:['Smile','Sonreír'],brow:['Raise brows','Levantar cejas'],nod:['Nod','Asentir'],
 Left:['Left hand','Mano izquierda'],Right:['Right hand','Mano derecha']}
export function dialogueRecord(settings){
 function check(valid){
  if(!valid)throw Object.assign(Error('Check dialogue settings.'),{status:400})
 }
 const within=(v,min,max)=>Number.isFinite(v)&&v>=min&&v<=max
 const {mouth,expression,gesture,offset,mood,style,cues}=settings??{}
 check(within(mouth,0,180)&&within(expression,0,100)&&within(gesture,0,100)&&within(offset,-250,250))
 check(['warm','serious','surprised','neutral'].includes(mood)&&['hands','nod','none'].includes(style))
 check(Array.isArray(cues)&&cues.length<=48)
 return {mouth,expression,gesture,offset,mood,style,cues:cues.map(cue=>{
  const {time,type,duration,strength}=cue??{}
  check(within(time,0,30)&&within(duration,.05,2)&&within(strength,0,100)&&typeof type==='string'&&Object.hasOwn(cueLabels,type))
  return {time,type,duration,strength}
 })}
}
