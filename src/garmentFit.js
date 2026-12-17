// A single Y-up garment fitter for the preview worker and Blender's Node bridge.
// All positions are in metres. Corresponding body samples stay in the same
// order in each pose, even where the displayed triangles are split at UVs.
const poses = ['a','t','relaxed','rest']
const clamp = (v,lo,hi) => Math.max(lo,Math.min(hi,v))
const blend = (a,b,t) => a + (b-a)*t
const ramp = (a,b,x) => {
  const t = clamp((x-a)/(b-a),0,1)
  return t*t*(3-2*t)
}

export function readGarmentReference(buffer) {
  const [magic,shirt,arms,pants] = new Uint32Array(buffer,0,4)
  if (magic !== 0x314d5247 || !shirt || !arms || !pants ||
      buffer.byteLength !== 16 + 12*(4*(shirt+arms) + 2*pants))
    throw Error('Rebuild the garment reference for Brandon.')
  let cursor = 16
  function block(count, names) {
    const data = {}
    for (const name of names) {
      data[name] = new Float32Array(buffer,cursor,count*3)
      cursor += count*12
    }
    return data
  }
  return {shirt:block(shirt,poses), arms:block(arms,poses), pants:block(pants,['a','rest'])}
}

function bounds(points) {
  const lo=[Infinity,Infinity,Infinity], hi=[-Infinity,-Infinity,-Infinity]
  for (let i=0;i<points.length;i+=3) for(let j=0;j<3;j++) {
    lo[j] = Math.min(lo[j],points[i+j])
    hi[j] = Math.max(hi[j],points[i+j])
  }
  const size=hi.map((v,i)=>v-lo[i])
  if (!size.every(v=>Number.isFinite(v) && v>1e-8))
    throw Error('Fit to body needs a three-dimensional garment. Use manual placement for flat meshes.')
  return {lo,hi,size}
}

// Compare silhouettes in normalized space so scale, translation and differing
// vertex density don't select the wrong sleeve pose. Fold the two sides together.
const N = 26
function silhouette(points,box) {
  const mask = new Uint8Array(N*N)
  for(let i=0;i<points.length;i+=3) {
    const x=Math.abs(2*(points[i]-box.lo[0])/box.size[0]-1)
    const y=(points[i+1]-box.lo[1])/box.size[1]
    mask[Math.min(N-1,Math.floor(y*N))*N+Math.min(N-1,Math.floor(x*N))]=1
  }
  return mask
}

function armDistance(x,y) {
  return (Math.abs(x)-.1877 + 1.4268-y)*Math.SQRT1_2
}

function topReference(ref, pose, length) {
  if (!length) return ref.shirt[pose]
  const arm=ref.arms[pose], neutral=ref.arms.a
  const points=new Float32Array(ref.shirt[pose].length+arm.length)
  points.set(ref.shirt[pose])
  let n=ref.shirt[pose].length
  for(let i=0;i<arm.length;i+=3) {
    if (armDistance(neutral[i],neutral[i+1])>length) continue
    points[n++]=arm[i]
    points[n++]=arm[i+1]
    points[n++]=arm[i+2]
  }
  return points.subarray(0,n)
}

function identifyShirt(points,box,ref) {
  const source = silhouette(points,box)
  let best
  for (const pose of ['a','t','relaxed']) for (const length of [0,.31,.415,.515]) {
    const surface=topReference(ref,pose,length), target=bounds(surface)
    const mask=silhouette(surface,target)
    let error=length ? 8 : 0
    for (let i=0;i<mask.length;i++) if(mask[i]!==source[i]) error++
    if (!best || error<best.error) best={pose,length,error,surface,target}
  }
  return best
}

// Measurements of the two sides of the garment at successive heights.
// Average adjacent cross sections to accommodate uneven tessellation.
function sections(points,box,count) {
  const bins=Array.from({length:count},()=>[Infinity,-Infinity,Infinity,-Infinity])
  for(let i=0;i<points.length;i+=3) {
    const y=(points[i+1]-box.lo[1])/box.size[1]
    const b=bins[clamp(Math.floor(y*count),0,count-1)]
    const x=Math.abs(points[i]), z=points[i+2]
    b[0]=Math.min(b[0],x); b[1]=Math.max(b[1],x)
    b[2]=Math.min(b[2],z); b[3]=Math.max(b[3],z)
  }
  return bins.map((_,k)=>{
    let weight=0
    const avg=[0,0,0,0]
    for(let i=0;i<bins.length;i++) {
      if (!Number.isFinite(bins[i][0])) continue
      const w=Math.exp(-.36*(k-i)**2)
      weight+=w
      for(let j=0;j<4;j++)avg[j]+=w*bins[i][j]
    }
    return avg.map(v=>v/weight)
  })
}

function align(points,box,surface,target,pants) {
  const p = new Float32Array(points.length)
  const sx=target.size.map((d,i)=>d/box.size[i])
  for(let i=0;i<p.length;i+=3)for(let j=0;j<3;j++)
    p[i+j]=(points[i+j]-box.lo[j])*sx[j]+target.lo[j]
  const n=pants?24:18
  const from=sections(p,target,n), to=sections(surface,target,n)
  for(let i=0;i<p.length;i+=3) {
    const h=(p[i+1]-target.lo[1])/target.size[1]
    const a=clamp(h*n-.5,0,n-1), k=Math.min(n-2,Math.floor(a)), t=a-k
    const x=Math.abs(p[i]), sign=Math.sign(p[i])
    // Fit the legs separately below the crotch. Preserve pleats and the
    // waistband by fading the lateral shift to zero at the hip.
    const leg=pants?ramp(.80,.62,h):0
    const sample=(rows,j)=>blend(rows[k][j],rows[k+1][j],t)
    const inner=leg*sample(from,0), outer=sample(from,1)
    const goal=leg*sample(to,0), edge=sample(to,1)
    const shift=(x-inner)*clamp((edge-goal)/Math.max(.01,outer-inner),.65,1.6)+goal-x
    // Bring narrow or wide stances back to the actual ankle centres. The
    // bottom of each trouser leg needs to enter its own shoe opening.
    const limit=pants ? .155 : .035
    const amount=pants ? 1-.08*ramp(.10,.55,h) : .78*ramp(.95,.79,h)
    p[i]+=sign*amount*clamp(shift,-limit,limit)
    const lo=sample(from,2), hi=sample(from,3)
    const front=sample(to,3), back=sample(to,2)
    const dz=(p[i+2]-lo)*clamp((front-back)/Math.max(.01,hi-lo),.65,1.65)+back-p[i+2]
    p[i+2]+=clamp(dz,-.04,.04)*(pants ? .82 : .75)
  }
  return p
}

// Blend local motions instead of snapping each vertex to its nearest sample.
// A compact radial kernel keeps neighbouring seams and duplicate UVs together.
const cell=.04
const hash=(x,y,z)=>(x+256)*1048576+(y+256)*1024+z+256
function grid(surface) {
  const cells=new Map()
  for(let i=0;i<surface.length;i+=3){
    const key=hash(Math.floor(surface[i]/cell),Math.floor(surface[i+1]/cell),Math.floor(surface[i+2]/cell))
    if(!cells.has(key))cells.set(key,[])
    cells.get(key).push(i)
  }
  return cells
}

function move(p, surface, targets) {
  const outputs=targets.map(()=>new Float32Array(p.length))
  const sums=new Float64Array(targets.length*3)
  const cells=grid(surface)
  for(let i=0;i<p.length;i+=3) {
    const x=p[i], y=p[i+1], z=p[i+2]
    const ix=Math.floor(x/cell),iy=Math.floor(y/cell),iz=Math.floor(z/cell)
    sums.fill(0)
    let total=0
    for(let r=1;r<=4 && total===0;r++){
      const radius2=(r*cell)**2
      for(let j=ix-r;j<=ix+r;j++)for(let k=iy-r;k<=iy+r;k++)for(let l=iz-r;l<=iz+r;l++) {
        const bucket=cells.get(hash(j,k,l))
        if(!bucket)continue
        for(let b=0;b<bucket.length;b++) {
          const m=bucket[b]
          const dx=x-surface[m],dy=y-surface[m+1],dz=z-surface[m+2]
          const d2=dx*dx+dy*dy+dz*dz
          if(d2>=radius2) continue
          const w=((radius2-d2)/(.000035+d2))**2
          total+=w
          for(let a=0;a<targets.length;a++) {
            const dest=targets[a]
            sums[a*3]+=w*(dest[m]-surface[m])
            sums[a*3+1]+=w*(dest[m+1]-surface[m+1])
            sums[a*3+2]+=w*(dest[m+2]-surface[m+2])
          }
        }
      }
    }
    for(let a=0;a<targets.length;a++)for(let j=0;j<3;j++)
      outputs[a][i+j]=p[i+j]+sums[3*a+j]/(total||1)
  }
  return outputs
}

// Two connected arm segments in the studio rig. Project into each sleeve's
// local cross section, then carry the section to the posed elbow and wrist.
// The weights fade at the shoulder, where the torso samples drive the cloth.
const shoulder=[.1877,1.4268,.0141]
const joints={
  a:[[.3699,1.2446,.0141],[.5559,1.0586,.0141]],
  t:[[.4454,1.4268,.0141],[.7085,1.4268,.0141]],
  relaxed:[[.2413,1.1748,.0141],[.255,.9143,.048]],
  rest:[[.359,1.234,.018],[.492,1.108,.207]]
}
function axes(origin,end) {
  const d=end.map((v,i)=>v-origin[i])
  const axis=d.map(v=>v/Math.hypot(...d))
  const [x,y,z]=axis, h=Math.hypot(x,y)
  return {origin,axis,across:[-y/h,x/h,0],front:[-z*x/h,-z*y/h,h]}
}
const frames=Object.fromEntries(Object.entries(joints).map(([name,[elbow,wrist]])=>
  [name,[axes(shoulder,elbow),axes(elbow,wrist)]]))

function armPoint([upper,lower],s,u,v,k) {
  const a=upper.origin[k]+upper.axis[k]*s+upper.across[k]*u+upper.front[k]*v
  const b=lower.origin[k]+lower.axis[k]*(s-.258)+lower.across[k]*u+lower.front[k]*v
  return blend(a,b,ramp(.20,.31,s))
}

function sleeve(aligned,src,output,dest) {
  const [upper,lower]=frames[src]
  for(let i=0;i<aligned.length;i+=3) {
    const sign=Math.sign(aligned[i]), x=Math.abs(aligned[i]),y=aligned[i+1],z=aligned[i+2]
    if (x<.14) continue
    const dot=(f,d)=>(x-f.origin[0])*d[0]+(y-f.origin[1])*d[1]+(z-f.origin[2])*d[2]
    const along=dot(upper,upper.axis), bend=ramp(.20,.31,along)
    const s=blend(along,.258+dot(lower,lower.axis),bend)
    const u=blend(dot(upper,upper.across),dot(lower,lower.across),bend)
    const v=blend(dot(upper,upper.front),dot(lower,lower.front),bend)
    const r=Math.hypot(u,v)
    // Keep torso points out of the sleeves, even with arms by the sides.
    let weight=ramp(.045,.137,s)*ramp(.135,.103,r)
    if(src==='relaxed')weight*=ramp(.16,.197,x)
    if(!weight || r<.005)continue
    // Smooth lower bound on the sleeve radius, including a few mm
    // past the bicep. The tapered section leaves space around the wrist.
    // The underside requires more ease than the outside of the arm.
    // Keep the shoulder contour continuous above the bicep.
    const inside=ramp(.28,-.45,u/r)
    const radius=.065+(.005+.023*inside)*ramp(.225,.115,s)-.026*ramp(.32,.50,s)
    const clearance=.5*(radius-r+Math.hypot(radius-r,.005))
    const scale=1+clearance/r
    for(let k=0;k<3;k++){
      const q=armPoint(frames[dest],s,u*scale,v*scale,k)
      output[i+k]=blend(output[i+k],k===0?sign*q:q,weight)
    }
  }
}

function easeShirt(points,pose) {
  for(let i=0;i<points.length;i+=3) {
    const x=Math.abs(points[i]),y=points[i+1],z=Math.abs(points[i+2])
    // A few mm of ease at the chest / sleeve seam, where the shoulder
    // extends outwards when the upper arm rotates into the T pose.
    const w=ramp(.125,.170,x)*ramp(.270,.220,x)*ramp(1.225,1.275,y)*
      ramp(1.400,1.340,y)*ramp(.085,.025,z)
    const extra=(pose==='t' ? .004 : .0025)*w
    points[i]+=Math.sign(points[i])*extra
    points[i+1]-=extra
    const chest=pose==='relaxed' ? 0 : ramp(.11,.164,x)*ramp(.224,.18,x)*ramp(1.18,1.26,y)*ramp(1.44,1.33,y)
    points[i]+=.003*chest*Math.sign(points[i])
    points[i+2]+=.003*chest*clamp((points[i+2]-.015)/.04,-1,1)
    if(pose==='relaxed'){
      const fold=ramp(.14,.165,x)*ramp(.198,.172,x)*ramp(1.30,1.335,y)*
        ramp(1.38,1.346,y)*ramp(-.008,-.034,points[i+2])*ramp(-.095,-.063,points[i+2])
      points[i]-=.0035*Math.sign(points[i])*fold
      points[i+2]-=.004*fold
    }
  }
}

export function fitGarment(points,slot,requested,ref) {
  if (!['top','trousers'].includes(slot) || !requested.every(name=>poses.includes(name)) ||
      !points.length || points.length%3) throw Error('Invalid garment fit request.')
  const pants=slot==='trousers', box=bounds(points)
  const match=pants ? {pose:'a',surface:ref.pants.a,target:bounds(ref.pants.a)} : identifyShirt(points,box,ref)
  const aligned=align(points,box,match.surface,match.target,pants)
  const other=requested.filter(name=>name!==match.pose && (!pants || name==='rest'))
  const targets=other.map(pose=>pants?ref.pants.rest:topReference(ref,pose,match.length))
  const moved=other.length ? move(aligned, match.surface, targets) : []
  const result={sourcePose:match.pose,sleeve:match.length}
  for(const pose of requested) {
    const positions=moved[other.indexOf(pose)] ?? (pants?aligned:aligned.slice())
    if(!pants) {
      if(match.length) sleeve(aligned,match.pose,positions,pose)
      easeShirt(positions,pose)
    }
    result[pose]=positions
  }
  return result
}
