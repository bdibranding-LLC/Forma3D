// The paired shirt was compressed to clear the hoodie lining. Give its
// hem room over the trousers, tuck the armholes inward and
// raise the shoulder seams. Keep the front neckline and chest unchanged.
// Shared with the Blender bridge. The recipe uses Y-up centimetres.
function ramp(lo,hi,value){
  const t=Math.max(0,Math.min(1,(value-lo)/(hi-lo)))
  return t*t*(3-2*t)
}

export function fitStandaloneShirt(positions) {
  for(let i=0;i<positions.length;i+=3) {
    const x=100*positions[i], y=100*positions[i+1], z=100*positions[i+2]
    const a=Math.abs(x)
    const hip=ramp(116,105,y)
    const side=ramp(7,15,a)
    const hem=side*hip*(2.12-.6*ramp(16,17.5,a))
    // The armholes must clear both the low resting arm and the raised arm.
    const underarm=ramp(140,131,y)
    const depth=Math.abs(z-1)
    const tuck=.63*underarm*ramp(118,126,y)*Math.max(0,a-13.8)*ramp(10,5,depth)
    const drop=6.1*underarm*ramp(115,127,y)*ramp(11,16,a)*ramp(11,5,depth)
    const shoulder=(1.75-.38*ramp(12,21,a))*ramp(4,11,a)
    const collar=(.95+.8*ramp(0,6,a))*ramp(13,6,a)*ramp(4,.5,z)
    // Ease the back neckline around the chain at the nape.
    const opening=1.8*ramp(146,150,y)*ramp(0,6,a)*ramp(15,8,a)*ramp(6,1,z)
    positions[i]+=.01*Math.sign(x)*(opening+hem-tuck)
    positions[i+1]+=.01*(ramp(136,149,y)*(shoulder+collar)-drop)
    const front=ramp(8,14,a)*ramp(3,8,z)*(.95*hip+1.6*ramp(122,136,y))
    const back=ramp(1,-4,z)*(ramp(114,130,y)*(.95+1.55*ramp(138,149,y))+
      .85*ramp(108,99,y)+2.8*ramp(146.5,151,y)*ramp(15,7,a))
    positions[i+2]+=.01*(front-back)
  }
}

// The v48 hood is two 54 x 72 grids. Each starts inside the neckline,
// rolls over the stitched row and returns under the shoulders. Shorten the
// tucked ends along the authored fold so they clear the eased shirt. The
// front seam stays pinned, and the facing and back stitching follow the edge.
export function fitHoodFold(hood,seams) {
  const rows=54, cols=72, facing=10, stitch=22, centerStart=6633, tube=9
  const half=rows*(cols+facing)
  if (hood.length!==half*6 || seams.length!==13752*3) return
  // Imported files can have different vertex orders even for the same counts.
  if (Math.abs(hood[3*(cols-1)])>.0001 || Math.abs(hood[3*half+3*(cols-1)])>.0001 ||
      Math.abs(hood[1]-1.458)>.001 || Math.abs(seams[3*centerStart+1]-1.503)>.002) return
  const original=hood.slice()
  for (const base of [0,half]) for(let row=0;row<rows;row++) {
    for(let col=0;col<cols;col++) {
      if (row===stitch && col<=47) continue
      const top=13-6*ramp(34,70,col)
      const bottom=32+21*ramp(34,71,col)
      const at=row<stitch ? top+row*(stitch-top)/stitch :
        stitch+(row-stitch)*(bottom-stitch)/(rows-1-stitch)
      const lo=Math.floor(at)
      const a=3*(base+lo*cols+col), b=lo===rows-1 ? a : a+3*cols
      const i=3*(base+row*cols+col)
      for (let d=0;d<3;d++) hood[i+d]=original[a+d]+(original[b+d]-original[a+d])*(at-lo)
      // Keep a little lift over each shoulder and tuck the center back into
      // the fleece collar below the rolled edge. Coordinates are metres.
      hood[i+1]+=.012*ramp(32,50,row)*ramp(52,30,col)-.023*ramp(50,71,col)*ramp(13,0,row)
      hood[i+2]-=.0144*ramp(41,68,col)*ramp(18,0,row)
      // Leave space for the back of the head when Brandon looks up from
      // a crouch. Lower only the high part of the roll at the nape.
      const nape=ramp(47,64,col)*ramp(0,11,row)*ramp(33,21,row)
      hood[i+1]-=.013*nape
      hood[i+2]-=.008*nape
      if (row===stitch) {
        const roll=3*((base===0?5985:13104)+col*tube)
        for(let k=0;k<3*tube;k++) seams[roll+k]+=hood[i+k%3]-original[i+k%3]
      }
      if (col===0) {
        const rim=3*(base+rows*cols+row*facing)
        for(let k=0;k<3*facing;k++) hood[rim+k]+=hood[i+k%3]-original[i+k%3]
      } else if (base===0 && col===cols-1) {
        const seam=3*(centerStart+row*tube)
        for(let k=0;k<3*tube;k++) seams[seam+k]+=hood[i+k%3]-original[i+k%3]
      }
    }
  }
}
