// Additive mm in the neutral head frame. See worker/lower_face.py.
export const lowerControls=['jawWidth','jawAngle','jawDepth','chinWidth','chinHeight','chinDepth',
 'neckWidth','neckDepth','neckLength']

function smooth(a,b,x){
 const t=Math.min(1,Math.max(0,(x-a)/(b-a)))
 return t*t*(3-2*t)
}

export function lowerOffsetAt(x,y,z,s,out=[0,0,0]){
 out[0]=out[1]=out[2]=0
 if(y<=1484||y>=1614)return out
 // The collar is high behind the neck and low in front. Blend length
 // along this boundary, replacing the skull lift near the shoulders.
 const base=1526-36*smooth(0,75,z)
 const above=smooth(base,base+38,y)
 const lift=.085*s.neckLength*(above-smooth(1501,1549,y))
 const neck=above*smooth(1600,1552,y)*smooth(73,23,z)
 const side=Math.abs(x)
 const jaw=smooth(1614,1572,y)*smooth(1522,1556,y)*smooth(5,42,z)*smooth(25,56,side)
 const chin=smooth(1576,1541,y)*smooth(44,90,z)*smooth(60,25,side)*smooth(1484,1507,y)
 out[0]=x*(.00115*s.neckWidth*neck+.00112*s.jawWidth*jaw+.0021*s.chinWidth*chin)
 out[1]=lift+.059*s.jawAngle*jaw-.058*s.chinHeight*chin
 out[2]=.00115*s.neckDepth*(z-3)*neck+.052*s.jawDepth*jaw+.065*s.chinDepth*chin
 return out
}
