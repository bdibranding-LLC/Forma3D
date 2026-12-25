import {ramp} from './scanAnatomy.js'
import {performanceSeconds,lidArc} from './scanPerformance.js'
import {mouthShapes} from './scanLips.js'
import {articulation} from './scanMouthMotion.js'

const {min,max,sin,PI}=Math
const clamp=x=>max(0,min(1,x))
const pulse=(t,a,b,c,d)=>ramp(t,a,b)*ramp(t,d,c)
const timing={
 // Start, close, hold closed, recover. A second small blink follows
 // Juniper's change of focus. Slate has a longer, slower first blink.
 Juniper:[[.818,.075,.046,.154],[3.146,.077,.039,.145],[3.478,.062,.023,.119],[6.484,.072,.04,.176]],
 Slate:[[1.36,.083,.055,.184],[3.674,.071,.036,.146],[6.115,.081,.05,.177]]
}

function closure(t,name,side){
 let value=0
 for(const [start,down,hold,up] of timing[name]){
  const d=t-start-(side?.009:0)
  value=max(value,pulse(d,0,down,down+hold,down+hold+up))
 }
 return value
}

function respiration(name,t){
 // Follow a faster inhale with a short crest, a longer exhale and
 // a different second breath. Include the wrapped start of the loop.
 const offset=name==='Juniper'?.36:1.89
 const x=(t+offset)%performanceSeconds
 return pulse(x,0,1.4,1.55,3.66)+.83*pulse(x,3.81,5.43,5.61,7.83)
}

// One absolute-time performance for the mixer, timeline and baked exports.
// Gaze leads the head, which leads the shoulders. No per-frame randomness
// or accumulated offsets, even after a backward seek or a dropped frame.
export function acting(name,settings,seconds){
 const first=name==='Juniper',t=seconds%performanceSeconds
 const {expression,body}=settings
 const live=body!=='still',active=expression!=='neutral'
 const phase=2*PI*t/performanceSeconds
 const interest=first?pulse(t,.88,1.34,2.07,2.87):pulse(t,1.39,1.97,2.41,3.46)
 const glance=first?pulse(t,3.22,3.88,4.85,5.76):pulse(t,3.76,4.26,5.21,5.85)
 const greet=first?pulse(t,1.38,2.18,2.53,3.83):pulse(t,1.77,2.64,3.41,4.52)
 const answer=first?pulse(t,5.12,6.19,6.82,7.95):pulse(t,5.43,6.23,6.65,7.94)
 const frown=first?pulse(t,3.56,4.28,4.63,5.52):pulse(t,3.98,4.6,4.96,5.54)
 const nod=first?pulse(t,2.22,2.53,2.6,2.94):pulse(t,2.73,3.055,3.11,3.58)
 const look=(first?1:-1)*(interest-.84*glance)
 const blink=side=>settings.blink?closure(t,name,side):0
 const breath=settings.breathe?respiration(name,t):0
 const ease=.5+.5*sin(phase*2+.19)
 let smile=0,crease=0,raised=0,pinch=0,press=0
 switch(expression){
 case 'natural':
  smile=.065+(first?.88:.77)*greet+.57*answer
  crease=.28*frown
  raised=.68*interest+.37*answer
  pinch=.57*frown
  press=.29*glance+.22*nod
  break
 case 'smile':
  smile=.41+.15*ease+.44*greet+.37*answer
  raised=.36*interest+.23*answer
  break
 case 'attentive':
  raised=.42+.21*ease+.31*interest
  pinch=.21*glance
  press=.12+.33*nod
  smile=.07+.23*greet
  break
 case 'concern':
  crease=.46+.32*ease+.14*nod
  pinch=.49+.32*glance
  raised=.23+.32*interest
  press=.27+.34*frown
  break
 }
 const oral=articulation(first,t,settings,{greet,interest,glance,nod,answer,smile,breath})
 if(oral.grin)smile=clamp(smile+.77*oral.grin)
 if(oral.mouthPucker)smile*=1-1.27*oral.mouthPucker
 const squint=clamp(.70*smile+.38*pinch+.14*press)
 // A short saccade, followed by a compensating return as the head
 // catches up. The last small corrections break up a fixed stare.
 const gaze=active||live
 const firstLook=first?.745:1.296,secondLook=first?3.064:3.572
 const x=gaze?(first?1:-1)*(
   .84*pulse(t,firstLook,firstLook+.075,firstLook+.22,firstLook+.62)
  -.36*pulse(t,firstLook+1.27,firstLook+1.34,firstLook+1.58,firstLook+2)
  -.87*pulse(t,secondLook,secondLook+.068,secondLook+.37,secondLook+.75)
  +.61*pulse(t,5.1,5.18,5.49,5.98)-.29*pulse(t,6.42,6.49,6.99,7.32)
  +.054*sin(phase*5)+.09*look):0
 const y=gaze?.22*interest-.53*glance+.14*nod+.075*sin(phase*3)+.06*answer:0
 const weights=[clamp(smile*(first?1:.91)),clamp(smile*(first?.89:1)),squint,crease,press,
  clamp(raised+crease*.39),clamp(raised*(first?.83:1)),clamp(raised*(first?1:.74)),pinch,
  max(0,-x),max(0,x),max(0,y),max(0,-y)]
 const lids=[]
 for(let side=0;side<2;side++){
  const blinkWeight=blink(side)
  const relax=clamp(.169*squint+.08*max(0,-y)-.047*raised)
  const close=blinkWeight+(1-blinkWeight)*relax
  // A corrective in the middle of the arc keeps the lid outside
  // the cornea while the leading edge sweeps past the iris.
  lids.push(close,lidArc(close),squint*(1-blinkWeight))
 }
 weights.push(...mouthShapes.map(key=>oral[key]??0))
 return {weights,lids,breath,look,interest,glance,nod,greet,answer,oral}
}
