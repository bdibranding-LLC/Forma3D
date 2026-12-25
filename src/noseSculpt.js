// The rows are stations along the profile, measured in the generator's
// reference millimetres. Columns run outwards from the septum, over the
// paired tip cartilages and wing, through the alar crease to the cheek.
// Each value is a projection above the underlying facial plane.
const span=[0,2.8,5,7.5,10,12.7,15,17,18.7,21,25,28]
const profile=[
 [1606, 0,0,0,0,0,0,0,0,0,0,0,0],
 [1610, .27,.2,.15,.12,.06,.02,0,0,0,0,0,0],
 [1612, 1.44,.94,.41,.13,.08,.05,-.06,-.14,-.11,0,0,0],
 [1614, 4.73,3.5,1.53,1.12,1.52,1.29,.71,-.14,-.58,-.26,0,0],
 [1616, 9.8,8.5,5.94,4.7,4.73,5.41,4.78,2.12,-.47,-.55,-.06,0],
 [1618, 14.1,13.07,11.1,9.25,8.38,8.23,7.19,4.39,.26,-.86,-.12,0],
 [1620, 18.84,18.41,16.43,14.1,11.26,9.6,8.19,5.41,1.21,-.94,-.19,0],
 [1622, 22.65,22.52,21.06,17.91,13.54,9.92,8.21,5.5,1.76,-.8,-.2,0],
 [1625, 24.45,24.34,23.14,19.53,13.77,9.46,7.29,4.78,1.66,-.42,-.12,0],
 [1628, 24.14,23.9,22.1,18.08,12.75,8.34,5.78,3.2,1.08,.15,0,0],
 [1631, 22.92,22.19,19.65,15.51,10.56,7.21,4.24,2.33,1.15,.55,.13,0],
 [1636, 20.01,19.07,16.43,12.4,8.41,5.89,3.81,2.59,1.57,.68,.17,0],
 [1643, 16.8,15.54,13.32,10.25,7.15,4.55,3.06,1.95,1.13,.55,.11,0],
 [1651, 12.94,11.78,9.39,6.63,4.19,2.8,1.67,.96,.59,.23,.06,0],
 [1659, 6.91,6.16,4.89,3.27,1.98,1.19,.57,.27,.16,.04,0,0],
 [1665, 2.69,2.26,1.82,1.26,.81,.39,.18,.06,.01,0,0,0],
 [1672, .28,.25,.21,.14,.07,.03,0,0,0,0,0,0],
 [1678, 0,0,0,0,0,0,0,0,0,0,0,0]
]
const distances=profile.map(row=>row[0])
const {min,max,abs,exp,sign,sqrt}=Math
const bell=(t,s)=>exp(-((t/s)**2))
const ramp=(a,b,x)=>{
 const t=min(1,max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}

// Non-uniform cubic interpolation. Give the midline and the outer edge
// horizontal tangents so the sides meet smoothly across the tip.
function interpolate(axis,x,at){
 const end=axis.length-1
 let i=0
 while(i<end-1&&x>axis[i+1])i++
 const a=at(i),b=at(i+1),length=axis[i+1]-axis[i]
 const t=(x-axis[i])/length,s=1-t
 const m=i?(b-at(i-1))/(axis[i+1]-axis[i-1]):0
 const n=i+1<end?(at(i+2)-a)/(axis[i+2]-axis[i]):0
 return a+(b-a)*t*t*(3-2*t)+length*s*t*(s*m-t*n)
}

// Sweep the nasal floor forwards and then roll into two blind recesses.
// The horizontal and vertical offsets are independent of depth, allowing a
// view up under the rim. There is no decal, detached shell or open seam.
export function noseSculpt(traits,settings,likeness){
 const {bridge,width,curve,projection,tip,rotation,wings,nostrils,flare=0,septum=0}=settings
 const deviation=traits.nose
 const reach=1+.175*projection+.21*(likeness?.nose??0)+.28*(traits.bridge-1)
 const base=traits.alar*(1+.18*wings)
 return (x,v)=>{
  if(abs(x)>39||v<=1606||v>=1678)return
  const bend=deviation*(1.03*bell(v-1627,14)-.4*bell(v-1654,15))
  const local=x-bend,side=sign(local)
  const upper=ramp(1624,1644,v)
  const transverse=1+(base-1)*(1-upper)+.274*width*upper
   +.148*tip*bell(v-1626,6.1)*bell(local,10)
  const a=abs(local)/transverse
  if(a>=28)return
  const lift=bell(a-12,7)*bell(v-1619,7)*.42*side*deviation
  const sweep=ramp(1607,1619,v)*ramp(1641,1625,v)*bell(a,12)
  const lower=ramp(1609,1618,v)*ramp(1629,1618,v)
  const columella=bell(a,4.5)
  const wing=bell(a-14.7,3.85),soft=bell(a-9,3.4)
  const turn=ramp(1608,1623,v)*ramp(1644,1626,v)*bell(a,14)
  const rise=(2.4*rotation-1.54)*turn+lift
   -lower*(.46+(1.81+.76*septum)*columella-.17*soft+(.73-.51*flare)*wing)*ramp(19.5,15,a)
   +.99*bell(a-18,3.2)*bell(v-1616,5)
   -.66*bell(a-7.3,5.7)*bell(v-1621.4,3.9)
   +.52*bell(a-11.9,2.4)*bell(v-1617.5,2.66)
  const z=interpolate(distances,v,j=>interpolate(span,a,i=>profile[j][i+1]))
  const bridgeZone=bell(v-1647,14)*bell(a,10.5)
  const dorsum=bell(v-1639.6,6.79)*bell(a,7.7)
  const length=1+(reach-1)*(.19+.81*bell(v-1627,16))
  let depth=z*length+bridgeZone*(3.7*bridge+.74+2.8*(traits.bridge-1))+2.3*curve*dorsum
  depth+=sweep*(.52*tip*bell(a-4.25,3.9)-.21*bell(a,1.8)*bell(v-1625,3.3))
  depth+=(1.84+1.41*flare)*wing*bell(v-1620.4,4.75)-.89*bell(a-11.6,3.2)*bell(v-1628,4.7)
   +.69*bell(a-5.6,4.7)*bell(v-1622.6,4.4)
  // Rounded scroll of the alar cartilage, a soft supratip break and the
  // shallow groove where the mobile wing rejoins the cheek.
  depth+=.63*bell(a,4.6)*bell(v-1626,3.6)-.77*bell(a,7.2)*bell(v-1633,3.85)
   -(1.22+.32*flare)*bell(a-18.79+.084*(v-1620.2)**2,1.74)*bell(v-1622,6.72)
   +.39*bell(a-13.7,3.12)*bell(v-1617,2.6)
   -.33*bell(a-8.6,2.9)*bell(v-1622.8,3.05)
   +.44*bell(a-4.6,3.95)*bell(v-1624.6,3.67)
   +(1.29+.67*septum)*bell(a,3.44)*bell(v-1616.9,2.63)
   +(.62+.42*flare)*bell(a-13.1,4.37)*bell(v-1618,3.33)
   +.79*bell(a-15.91,2.41)*bell(v-1621.6,3.7)
   -1.37*bell(a-16.45,3.84)*bell(v-1614.3,1.86)
   +.89*bell(a-2.7,6.8)*bell(v-1620,3.1)
   +.79*bell(a-6.5,3.5)*bell(v-1628,5.2)
  const alar=bell(a-18.9+.073*(v-1620)**2,1.62)*bell(v-1621.8,6.12)
  const root=bell(v-1613.5,.91)*bell(a-13.9,4.48)
  // A broad posterior entrance narrows as it turns towards the tip.
  const across=(v-1617-.125*deviation*side)/(2.25+.32*nostrils)
  const axis=8.5-(1.28+.32*flare)*across+.25*across*across+.19*columella+.35*flare
  const half=(3.4+.49*nostrils+.14*flare)*(1-.093*min(1,max(-1,across)))
  const u=(a-axis)/half,sq=across*across+u*u
  const radius=sqrt(sq-.39*(across*u)**2/max(.1,sq))
  const rim=bell(radius-1.28,.38)*(.65+.33*ramp(6,11,a))
  const opening=ramp(1.148,.31,radius)
  const vault=opening*(.77+.23*bell(radius,.47))
  depth+=.21*rim-(5.84+.41*nostrils)*vault
  const cavity=ramp(1.125,.46,radius)
  const shade=(1-.131*alar-.106*root)*(1-.89*cavity)
  // Local light visibility falls as the surface rolls underneath.
  // Start before the steep wall so a frontal softbox cannot shine into
  // the entire recess when the real-time shadow map misses the rim.
  const visibility=1-.94*ramp(1.285,.87,radius)
  return {depth,rise:rise-.12*rim+7.7*vault,shade,visibility}
 }
}
