import {ramp} from './scanAnatomy.js'
import {roundSeal} from './scanLips.js'

const clamp=value=>Math.max(0,Math.min(1,value))
const pulse=(t,a,b,c,d)=>ramp(t,a,b)*ramp(t,d,c)

// Silent acting beats in seconds. Each entry places a peak in the jaw,
// rounding, lip spread, lip seal and tongue lift. The jaw anticipates
// consonants while the lips round before the corresponding vowel.
const reply=[
 [0,0],[.15,.08],[.25,.11,0,0,1],[.39,.35,.48],[.56,.17,.19,.21,0,.72],
 [.7,.54,0,.5],[.84,.13,.02,.48],[.98,.3,.28],[1.16,.38,.83],[1.28,.12,.52],
 [1.39,.15,0,0,1],[1.58,.46,0,.18],[1.73,.25,0,.36,0,.79],[1.94,.09],[2.06,0]
]
const response=[
 [0,0],[.16,.1,0,0,1],[.28,.36,0,.42],[.41,.18,0,.52,0,.75],[.61,.57,.11,.23],
 [.77,.22,.3],[.87,.16,.48,0,.75],[1.04,.39,.86],[1.2,.14,.17,.12,0,.84],
 [1.34,.36,0,.43],[1.49,.11,.05,.12],[1.58,.08,0,0,1],[1.75,.5,0,.29],
 [1.89,.19,.07,.13,0,.65],[2.01,.29,.45],[2.17,.42,.16,.06],[2.37,.11],[2.49,0]
]
const monologue=[
 [[reply,.24,1.03],[response,2.82,1.07],[reply,5.82,1.13]],
 [[response,.53,1.05],[reply,3.48,.97],[response,5.78,1.24]]
]
// Take turns across the establishing shot and the reverse close-ups.
// The listener can breathe and smile through a pause between lines.
const conversation=[
 [[reply,.12,1.27],[response,5.42,1.055]],
 [[response,1.91,.954]]
]
function curve(points,t,k){
 if(t<=0||t>=points.at(-1)[0])return 0
 for(let i=1;i<points.length;i++){
  const a=points[i-1],b=points[i]
  if(t<=b[0]){
   const u=ramp(t,a[0],b[0])
   return (1-u)*(a[k]??0)+u*(b[k]??0)
  }
 }
 return 0
}
function phrase(points,t){
 return [curve(points,t-.012,1),curve(points,t+.058,2),curve(points,t+.019,3),
  curve(points,t,4),curve(points,t+.024,5)]
}

export function articulation(first,t,settings,signals){
 const {greet,interest,glance,nod,answer,smile,breath}=signals
 const mode=settings.mouth??'natural'
 if(mode==='closed'||(mode==='natural'&&settings.expression==='neutral'))return {}
 const offset=first?0:.39
 const time=t-offset
 const inhale=pulse(time,.39,.79,1.02,1.31)*breath
 const subside=pulse(time,4.2,4.44,4.69,5.06)
 let opening=.073*interest+.033*inhale+.238*greet+.071*nod+.16*answer
 let round=.062*interest+.163*glance
 let stretch=.065*smile,up=(first?.19:.29)*smile+.051*interest,down=.07*greet
 let press=.047*subside,tip=.035*nod,drop=0,grin=0,emphasis=0
 if(mode==='talk'||mode==='conversation'){
  const phrases=(mode==='talk'?monologue:conversation)[first?0:1]
  if(mode==='conversation'){
   opening*=.43
   up*=.68
   down*=.52
  }
  for(const [points,start,rate] of phrases){
   const d=(t-start)*rate
   if(d<0||d>points.at(-1)[0])continue
   const blend=pulse(d,0,.115,points.at(-1)[0]-.12,points.at(-1)[0])
   const [jaw,shape,wide,seal,tongue]=phrase(points,d)
   const quiet=1-blend
   opening=opening*quiet+jaw*blend*(first?1:.9)
   press=press*quiet+seal*blend
   round=round*quiet+shape*(1-seal)*blend
   stretch=stretch*quiet+wide*(1-seal)*blend
   up=up*(1-.71*blend)+(.26*wide+.14*jaw)*blend
   down=down*quiet+(.25*jaw+.14*wide)*blend
   tip=tip*quiet+.86*tongue*blend
   drop=.54*jaw*blend
   // The strongest syllable in each phrase carries a head accent.
   emphasis=pulse(d,.37,.64,.77,1.05)-.62*pulse(d,1.19,1.49,1.64,1.98)
  }
 }else if(mode==='laugh'){
  const laugh=first?[[1.33,.33],[1.71,.55],[2.12,.43],[2.53,.27],[5.71,.28],[6.08,.44],[6.49,.27]]:
   [[1.91,.43],[2.29,.56],[2.68,.36],[3.13,.32],[5.93,.47],[6.4,.31]]
  for(const [at,amount] of laugh)grin+=amount*pulse(t,at-.12,at+.037,at+.103,at+.342)
  const warmth=first?pulse(t,.86,1.43,2.61,3.9):pulse(t,1.48,2.04,3.35,4.2)
  grin=clamp(grin)
  opening=.12*warmth+grin+.064*answer
  stretch=.22*warmth+.18*grin
  up=.44*warmth+.2*smile+.31*grin
  down=.5*grin
  drop=.35*grin
 }
 const favor=(first?1:-1)*Math.sin(t*Math.PI/2+.32)
 const lean=.64*glance+.7*greet+.56*answer
 const shift=favor*(.12*lean+.07*opening)
 const close=clamp(press),free=1-close
 const jawOpen=clamp(opening)
 const upper=free*(1-.74*round)*up,lower=free*down
 const result={jawOpen,jawRight:Math.max(0,-shift),jawLeft:Math.max(0,shift),jawForward:.24*round,
  mouthClose:close*jawOpen,mouthPucker:.48*round,mouthFunnel:.67*round,
  mouthStretchRight:stretch*(.92+.08*favor),mouthStretchLeft:stretch*(.92-.08*favor),
  mouthUpperUpRight:clamp(upper*(.94-.06*favor)),mouthUpperUpLeft:clamp(upper*(.94+.06*favor)),
  mouthLowerDownRight:clamp(lower*(.96+.04*favor)),mouthLowerDownLeft:clamp(lower*(.96-.04*favor)),
  mouthRollUpper:close*.31,mouthRollLower:close*.43,mouthLeft:Math.max(0,shift),mouthRight:Math.max(0,-shift),
  tongueUp:tip*free,tongueDown:drop,tongueOut:Math.min(.11,tip*jawOpen*.48),grin,emphasis}
 return {...result,roundSeal:roundSeal(result)}
}
