// Local rest-space offsets in mm. Keep worker/upper_face.py in sync.
// X points right, Y up, Z toward the camera.
export const upperControls=['cheekHeight','cheekFullness','eyeSpacing','eyeWidth','eyeOpening','eyeTilt',
 'browHeight','browArch','browTilt','browThickness']

function smooth(a,b,x){
 const t=Math.max(0,Math.min(1,(x-a)/(b-a)))
 return t*t*(3-2*t)
}
export function upperOffsetAt(x,y,z,s,out=[0,0,0],cheeksOnly=false,eyeball=false){
 const side=Math.abs(x),sign=x<0?-1:1
 out[0]=out[1]=out[2]=0
 // Each globe moves as a unit. Lid opening and tilt should never ovalize the iris.
 if(eyeball){
   out[0]=sign*.035*s.eyeSpacing
   return out
 }
 if(y<1580||y>1693||z<23||side<2)return out
 if(y<1643 && side>19 && (s.cheekHeight||s.cheekFullness)){
   const cheek=smooth(19,42,side)*smooth(78,60,side)*smooth(23,72,z)
   const pad=cheek*smooth(1591,1611,y)*smooth(1636,1614,y)*s.cheekFullness
   const bone=cheek*smooth(1597,1620,y)*smooth(1643,1627,y)*s.cheekHeight
   const ridge=bone*Math.max(-1,Math.min(1,(y-1620)/11))
   out[0]=sign*(.035*pad+.012*ridge)
   out[1]=.046*bone
   out[2]=.046*pad+.016*ridge
 }
 if(cheeksOnly||y<1618||z<49||side>=68)return out
 const u=side-30.91,v=y-(x<0?1649.98:1650.15),d=z-88.07
 const socket=smooth(2,18,side)*smooth(68,45,side)*smooth(49,76,z)
 out[0]+=sign*.035*s.eyeSpacing*socket*smooth(1623,1637,y)*smooth(1686,1660,y)
 if(Math.abs(v)<14 && (s.eyeWidth||s.eyeOpening||s.eyeTilt)){
   // Displace along the two tangent directions of the 12 mm globe.
   // Project back to the initial radius to preserve lid clearance.
   const lid=socket*smooth(14,5,Math.abs(v))*smooth(25,11,Math.abs(u))*smooth(113,103,z)
   const a=.00165*s.eyeWidth*u*lid/12
   // Limit the combined tilt/opening angle at the outer corners.
   const b=.21*Math.tanh((.0031*s.eyeOpening*(v+.85)+.00175*s.eyeTilt*(u+2))/2.52)*lid
   const dx=a*d,dy=b*d,dz=-a*u-b*v
   const r2=u*u+v*v+d*d
   const ratio=Math.sqrt(r2/Math.max(1e-8,r2+dx*dx+dy*dy+dz*dz))
   out[0]+=sign*((u+dx)*ratio-u)
   out[1]+=(v+dy)*ratio-v
   out[2]+=(d+dz)*ratio-d
 }
 // Evaluate brow falloff after lid movement so opposing edits don't fold
 // the narrow strip of skin between the lash line and the eyebrow.
 const browY=y+out[1]
 if(browY>1655 && (s.browHeight||s.browArch||s.browTilt||s.browThickness)){
   // The brows are part of the scan. Move the textured skin with the ridge,
   // feathering into the forehead and leaving the lash line untouched.
   const brow=smooth(4,14,side)*smooth(64,50,side)*smooth(54,88,z)*smooth(1655,1666,browY)*smooth(1693,1672,browY)
   const arch=smooth(12,34,side)*smooth(56,36,side)
   const t=Math.max(-1,Math.min(1,u/19))
   const h=browY-(1663+3*arch-1.2*t)
   const motion=.038*s.browHeight+.027*s.browArch*arch+.025*s.browTilt*t+.017*s.browThickness*Math.tanh(h/4)
   out[1]+=brow*4.9*Math.tanh(motion/4.9)
 }
 return out
}
