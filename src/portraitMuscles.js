import {lipLine} from './mouthMotion.js'

const {abs,exp,max,min,sign,sin}=Math
function ramp(start,end,v){
 const t=max(0,min(1,(v-start)/(end-start)))
 return t*t*(3-2*t)
}
const bell=(d,r)=>exp(-((d/r)**2))

// Soft tissue in the neutral Portrait sculpt's millimetre coordinates.
// Overlapping fields share a bind pose so capture, preview and FBX can
// combine independent left and right actions without applying a fixed pose.
export function portraitMuscles(put,part,x,y,z,offset=0){
 if(!['Skin','Lips','Creases','Brows'].includes(part)||y<1532||z<20)return
 const a=abs(x),d=sign(x),side=x>0?'Left':'Right'
 const front=ramp(20,70,z)*ramp(74,56,a)*ramp(1532,1550,y)*ramp(1702,1700,y)
 const tissue=front*ramp(0,9,a)
 if(!front)return
 if(y>1663){
  // Corrugator draws the brows in and gathers two vertical folds above
  // the nose. Frontalis compression follows the sculpted forehead arcs.
  const u=a-6.8-.12*(y-1678)
  const knit=bell(y-1679,10)*ramp(1663,1670,y)*front*ramp(0,4,a)
  put('browDown'+side,-d*knit*bell(u-5,7),-1.1*knit*bell(u,6),
   knit*(.93*bell(u+3.1,3.7)-.94*bell(u,1.7)+.39*bell(u-4.1,3.2)))
  const line=y+.0017*x*x+.4*sin(.26*x)+.25*sin(.48*x+.3)
  const crease=front*bell(x,40)*(.46*bell(line-1693,1.55)+.33*bell(line-1700,1.44)
   -.24*bell(line-1696,2.4))
  const arch=ramp(11,40,a)
  put('browInnerUp',0,front*bell(x,10)*bell(y-1682,9)*3.6,-crease*(1-arch))
  put('browOuterUp'+side,0,0,-crease*arch)
 }
 if(y>1673||part==='Brows')return
 // Orbicularis oculi bunches the pad under the lower lid. Preserve the
 // blink contact line and leave the cornea completely rigid.
 const under=y-1648-.009*(a-31)**2
 const pad=tissue*bell(a-36,18)*ramp(1656,1649,y)
 const bag=pad*(1.25*bell(under+5,11)-.59*bell(under,2.2)+.65*bell(under-3,2.9))
 const cornerEye=tissue*bell(a-54,7.5)*ramp(46,51,a)
 const ray=y-1659,t=a-48
 const lines=cornerEye*(.72*bell(ray+.45*t,1.12)+.57*bell(ray-.06*t,1.25)+.48*bell(ray+.92*t,1.24))
 // Gather a broad diagonal pad beneath the orbit, feathering the lift
 // down towards the mouth without translating the entire cheekbone.
 const malar=tissue*bell(a-39,19)*bell(y-1629-.29*(a-39),19)*ramp(1656,1644,y)
 put('cheekSquint'+side,-d*.56*malar,2.65*malar+1.16*pad*bell(under+3,10),1.53*malar+bag-lines)
 // Zygomaticus major pulls the lip corner obliquely towards the cheekbone.
 // Stretch beside the mouth, build volume outside the nasolabial groove.
 const dy=y-lipLine(null,a)-offset
 const lip=front*ramp(0,24,a)*ramp(53,24,a)*bell(dy,17)
 const path=tissue*bell(a-24-.45*dy,13)*bell(dy-20,19)*ramp(-4,12,dy)
 const groove=a-19.5-9*ramp(1624,1592,y)
 const fold=tissue*bell(y-1609,14)*ramp(1589,1601,y)
 const ridge=fold*(1.95*bell(groove-6,6)-1.47*bell(groove,2.55))
 // The corner pulls into the cheek and gathers tissue just beyond the
 // commissure. Keep the central pad relaxed rather than stretching the
 // lip in a straight line from the midline to the corner.
 const stretch=tissue*ramp(36,21,a)*bell(dy,10)
 const roll=stretch*bell(a-12,10)
 const gather=stretch*bell(a-23,4.6)*bell(dy,5)
 // The smile crease turns outward over the corner, then fades into
 // the nasolabial fold. Sculpt both the trough and its soft raised edge.
 const arc=a-26.2-1.25*bell(dy-3,4.7)+.19*dy
 const gatherFold=tissue*bell(dy-2.7,7.2)
 const crease=gatherFold*(.55*bell(arc-3.2,3.4)-.63*bell(arc,1.72))
 const lift=lip*(4.58+.63*offset)-.91*roll+.5*gather
 // Preserve volume between the parted edges and the skin. A small
 // rotation of the lip rolls tissue outwards when the corner tightens.
 const cushion=front*bell(a-10,10)*ramp(0,6,a)*bell(dy,6)
 put('mouthSmile'+side,d*(3.95*lip+2.1*path+1.3*malar+.44*roll-.36*gather),
  lift+4.3*path+3.25*malar+.74*pad*bell(under,9)-.05*dy*roll+.18*dy*cushion,
  -3.12*lip-.69*roll-.88*gather+ridge+crease+.48*cushion+1.9*malar+.45*bag-.5*lines)
 if(y>1651)return
 const depress=tissue*bell(a-23+.18*dy,11)*bell(dy+12,13)
 const lowerFold=a-25+.27*dy
 put('mouthFrown'+side,d*(.96*lip-.7*depress),-6.1*lip-2.15*depress-.6*malar,
  .84*lip+depress*(1.1-.8*bell(lowerFold,2.4))-.77*fold*bell(groove,3.8))
 const puff=tissue*ramp(20,34,a)*bell(a-43,19)*bell(y-1603,23)*ramp(1651,1630,y)
 put('cheekPuff',d*5.3*puff,.78*puff,6.8*puff)
 // Mentalis raises the chin pad against the lower lip. Keep both lip
 // sheets together along their shared seam when rolling either lip up.
 const oral=front*bell(x,19)
 const chin=oral*bell(y-1572,12),sulcus=oral*bell(y-1579,3.4)
 const bottom=oral*bell(dy+4,8),top=oral*bell(dy-5,7)
 put('mouthShrugLower',-.045*x*chin,3.3*chin+3.25*bottom,2.9*chin-2*sulcus+1.5*bottom)
 put('mouthShrugUpper',0,2.6*top,1.8*top)
 put('mouthPucker',0,1.3*chin,1.5*chin-1.25*sulcus-1.45*depress)
 put('mouthPress'+side,0,.92*depress,.85*depress)
}
