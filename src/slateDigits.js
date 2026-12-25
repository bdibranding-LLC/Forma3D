// Local hand coordinates in mm, from wrist to fingertip. X runs
// outwards through the back of either hand, Y down, Z toward the thumb.
// Each ray starts at its own pivot and ends at the unweighted tip.
export const phalanges={
 Thumb:[[-11,31,23],[-28,66,50],[-38,93,63],[-44,120,72]],
 Index:[[1,95,33],[1,138,35],[1,163,36],[0,183,37]],
 Middle:[[3,97,10],[3,144,10.5],[3,171,11],[2,192,11.5]],
 Ring:[[1,92,-12.5],[1,136,-14],[1,162,-15],[0,182,-16]],
 Pinky:[[-3,86,-33.5],[-3,122,-36],[-3,143,-38],[-4,161,-40]]
}
export const digits=Object.keys(phalanges)
export const handOrigin=sign=>[sign*283,888,82]
export function handPoint(sign,[x,y,z]){
 const p=handOrigin(sign)
 return [p[0]+sign*x,p[1]-y,p[2]+z]
}
