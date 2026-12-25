// The worker solves expression and speech channels on the full face. The
// overlay only draws these six polylines, sharing their closed endpoints.
const contours=[
 [70,63,105,66,107],[300,293,334,296,336],
 [33,160,159,158,133,153,145,144,33],[263,387,386,385,362,380,374,373,263],
 [61,40,37,0,267,270,291,321,314,17,84,91,61],[78,81,13,311,308,402,14,178,78]
]
const indices=[...new Set(contours.flat())]
const offsets=contours.map(line=>line.map(index=>2*indices.indexOf(index)))

export function packFacePreview(points){
 const xy=new Float32Array(indices.length*2)
 for(let i=0;i<indices.length;i++){
  const point=points[indices[i]]
  xy[i*2]=point?.x??NaN
  xy[i*2+1]=point?.y??NaN
 }
 return xy
}

export function facePolylines(xy,w,h){
 return offsets.map(line=>line.every(i=>Number.isFinite(xy[i])&&Number.isFinite(xy[i+1]))?
  line.map(i=>xy[i]*w+','+xy[i+1]*h).join(' '):null)
}
