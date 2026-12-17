// Displacements in the neutral preview frame (mm). Keep worker/proportion.py
// and the dense hair shader in sync with the five head dimensions.
export const proportions=['headSize','headWidth','headHeight','headDepth','craniumWidth',
 'earSize','earHeight','earFlare','earTilt','earLobe']

function smooth(a,b,t){
 const u=Math.min(1,Math.max(0,(t-a)/(b-a)))
 return u*u*(3-2*u)
}

export function headOffsetAt(x,y,z,s,out=[0,0,0]){
 const weight=smooth(1526,1582,y), scale=.0008*s.headSize
 out[0]=weight*x*(scale+.001*s.headWidth+.001*s.craniumWidth*smooth(1655,1720,y))
 out[1]=weight*(y-1610)*(scale+.00085*s.headHeight)+.085*(s.neckLength??0)*smooth(1501,1549,y)
 out[2]=weight*(z-12)*(scale+.001*s.headDepth)
 return out
}

export function proportionAt(x,y,z,s,out=[0,0,0]){
 headOffsetAt(x,y,z,s,out)
 if(Math.abs(x)<=63 || y<=1580 || y>=1686 || z<=-42 || z>=43)return out
 const sign=x<0?-1:1, u=y-1633, v=z-(x<0?0:4)
 // The lower rim sits closer to the neck than the helix. Follow that slope
 // on both sides and ease towards the embedded ear root behind the cheek.
 const root=63+(x<0?9:11)*smooth(1600,1660,y)
 const w=smooth(root,root+16,Math.abs(x))*smooth(1580,1598,y)*smooth(1686,1667,y)
        *smooth(-42,-21,v)*smooth(39,18,v)
 const size=.00135*s.earSize, tilt=.0015*s.earTilt
 out[0]+=sign*w*(.04*s.earFlare+size*(Math.abs(x)-77))
 out[1]+=w*(.05*s.earHeight+size*u+tilt*v-.032*s.earLobe*smooth(1621,1600,y))
 out[2]+=w*(size*v-tilt*u)
 return out
}
