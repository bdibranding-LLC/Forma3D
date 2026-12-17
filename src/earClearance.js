import {Box3,BufferAttribute,Matrix4,Vector3} from 'three'

// Work on the existing dense hair, after its pose, hairline and head fit.
// Keep the original packed geometry, root offsets and piercings intact.
const fits=new WeakMap(), guides=new WeakMap(), footprints=new WeakMap()
const pad=.00065, behind=.0025, feather=.011
const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x)
const guide=(arc,i)=>arc.getX(i)+((arc.getY(i)>>10)<<16)

// A guide has a variable number of knots and never spans two draw chunks.
// Cache its bounds in the original packed coordinates. Edits to a piece
// only need to decode the small set of guides near the new mount.
function strandBounds(geometry){
  if(guides.has(geometry))return guides.get(geometry)
  const {position,strandArc}=geometry.attributes
  const xyz=position.array, boxes=[]
  for(let i=0;i<position.count;){
    const start=i,id=guide(strandArc,i)
    let x0=65535,y0=65535,z0=65535,x1=0,y1=0,z1=0
    do{
      const x=xyz[i*3],y=xyz[i*3+1],z=xyz[i*3+2]
      x0=Math.min(x0,x);y0=Math.min(y0,y);z0=Math.min(z0,z)
      x1=Math.max(x1,x);y1=Math.max(y1,y);z1=Math.max(z1,z)
      i+=2
    }while(i<position.count&&guide(strandArc,i)===id)
    boxes.push(x0,y0,z0,x1,y1,z1,start,i)
  }
  const data=new Uint16Array(boxes)
  guides.set(geometry,data)
  return data
}

// Rasterize the actual metal, stones and backs into short columns along
// the head's X axis. A single box around a pendant would pull the hair
// over empty space between the hoop and the ends of its cross.
const step=.0015
function obstacle(mount){
  if(footprints.has(mount))return footprints.get(mount)
  const sign=mount.name.endsWith('left')?1:-1
  mount.updateWorldMatrix(true,true)
  const box=new Box3().setFromObject(mount,true).expandByScalar(pad)
  const y0=box.min.y,z0=box.min.z
  const rows=1+Math.floor((box.max.y-y0)/step),cols=1+Math.floor((box.max.z-z0)/step)
  const near=new Float32Array(rows*cols).fill(Infinity)
  const far=new Float32Array(rows*cols).fill(-Infinity)
  const bounds=new Box3()
  for(const mesh of mount.children){
    const {index,attributes:{position}}=mesh.geometry
    const points=Array.from({length:position.count},(_,i)=>
      new Vector3().fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld))
    const vertex=i=>points[index?index.getX(i):i]
    for(let i=0;i<(index||position).count;i+=3){
      bounds.makeEmpty().expandByPoint(vertex(i)).expandByPoint(vertex(i+1)).expandByPoint(vertex(i+2)).expandByScalar(pad)
      const {min,max}=bounds
      const a=Math.floor((min.y-y0)/step),b=Math.floor((max.y-y0)/step)
      const c=Math.floor((min.z-z0)/step),d=Math.floor((max.z-z0)/step)
      for(let y=a;y<=b;y++)for(let z=c;z<=d;z++){
        const k=y*cols+z
        near[k]=Math.min(near[k],sign>0?min.x:-max.x)
        far[k]=Math.max(far[k],sign>0?max.x:-min.x)
      }
    }
  }
  const result={box,sign,y0,z0,rows,cols,near,far}
  footprints.set(mount,result)
  return result
}

// A segment can span a ring with both knots outside it. Project its
// length into the grid, one row at a time, then test its lateral range.
function sweep(a,b,item,span){
  const {box:{min,max},sign}=item
  if(a.y<min.y&&b.y<min.y||a.y>max.y&&b.y>max.y||
     a.z<min.z&&b.z<min.z||a.z>max.z&&b.z>max.z||
     (a.x+b.x)*sign<0)return
  const {y0,z0,rows,cols,near,far}=item
  const start=Math.max(0,Math.floor((Math.min(a.y,b.y)-y0)/step))
  const end=Math.min(rows-1,Math.floor((Math.max(a.y,b.y)-y0)/step))
  const dy=b.y-a.y,dz=b.z-a.z
  const x0=Math.min(sign*a.x,sign*b.x),x1=Math.max(sign*a.x,sign*b.x)
  for(let y=start;y<=end;y++){
    const edge=y0+y*step-a.y
    const lo=dy?Math.max(0,(dy>0?edge:edge+step)/dy):0
    const hi=dy?Math.min(1,(dy>0?edge+step:edge)/dy):1
    const first=Math.max(0,Math.floor((a.z+dz*(dz>0?lo:hi)-z0)/step))
    const last=Math.min(cols-1,Math.floor((a.z+dz*(dz>0?hi:lo)-z0)/step))
    for(let z=first;z<=last;z++){
      const k=y*cols+z
      if(near[k]===Infinity)continue
      span.sign=sign
      span.lower=Math.min(span.lower,near[k])
      span.upper=Math.max(span.upper,far[k])
      if(x1>=near[k]&&x0<=far[k])span.hit=true
    }
  }
}

// Follow one side of the mounting for a continuous run of segments.
// Strands emerging behind the ear must stay tucked inside if moving the
// first free knot outwards would thread the strand through the earring.
function comb(points,count,items,spans,arc,bend){
  let changed=false
  for(let j=1;j<count;j++){
    const span=spans[j]??={}
    span.lower=Infinity;span.upper=-Infinity;span.hit=false;span.direction=0;span.stroke=0
    for(const item of items)sweep(points[j-1],points[j],item,span)
    changed||=span.hit
  }
  if(!changed)return false
  for(let j=1;j<count;){
    if(spans[j].lower===Infinity){j++;continue}
    const start=j-1,sign=spans[j].sign
    let hit=false
    do{
      hit||=spans[j].hit
      j++
    }while(j<count&&spans[j].lower!==Infinity)
    if(!hit)continue
    const x=points[start].x*sign
    const first=spans[start+1]
    let tuck=0,lift=0
    for(let k=Math.max(1,start);k<j;k++){
      const a=spans[Math.max(start+1,k)],b=spans[Math.min(j-1,k+1)]
      const current=points[k].x*sign
      const inner=Math.min(a.lower,b.lower),outer=Math.max(a.upper,b.upper)
      tuck=Math.max(tuck,current-inner)
      lift=Math.max(lift,outer-current)
      spans[k].tuck=Math.min(0,inner-current)
      spans[k].lift=Math.max(0,outer-current)
    }
    const inside=start===0?x<(first.upper+first.lower)*.5:lift>tuck+behind
    for(let k=Math.max(1,start);k<j;k++){
      bend[k]=spans[k].stroke=(inside?spans[k].tuck:spans[k].lift)*sign
      spans[k].direction=inside?-sign:sign
    }
  }
  // Spread each bend in both directions along the actual arc length.
  for(let j=1;j<count;j++){
    const value=spans[j].stroke
    if(!value)continue
    const radius=Math.max(feather,2.5*Math.abs(value))
    for(let k=1;k<count;k++){
      if(spans[k].direction?spans[k].direction*value<0:
        spans[k].lower!==Infinity||k+1<count&&spans[k+1].lower!==Infinity)continue
      const amount=value*smooth(1-Math.abs(arc[k]-arc[j])/radius)
      if(Math.abs(amount)>Math.abs(bend[k]))bend[k]=amount
    }
  }
  return true
}

// Reject long guides whose overall box reaches the ear while the actual
// segments miss it. This avoids reposing most knots during a slider drag.
function nearby(xyz,start,end,x0,y0,z0,x1,y1,z1){
  for(let p=start*3+6;p<end*3;p+=6){
    if((xyz[p]<x0&&xyz[p-6]<x0)||(xyz[p]>x1&&xyz[p-6]>x1)||
       (xyz[p+1]<y0&&xyz[p-5]<y0)||(xyz[p+1]>y1&&xyz[p-5]>y1)||
       (xyz[p+2]<z0&&xyz[p-4]<z0)||(xyz[p+2]>z1&&xyz[p-4]>z1))continue
    return true
  }
  return false
}

function fitChunk(geometry,items,u,matrix){
  const {position,strandArc}=geometry.attributes
  const ranges=strandBounds(geometry)
  const low=u.lowCorner.value,extent=u.extent.value
  const offsets=u.shapeHairline.value&&u.rootOffsets.value.image.data
  const shape=u.headShape.value,lift=u.neckLift.value
  const near=[],points=[],arc=[],spans=[],bend=[],shift=new Vector3()
  const sx=65535/extent.x,sy=65535/extent.y,sz=65535/extent.z
  let attr=geometry.attributes.earBend
  if(attr)attr.array.fill(0)
  for(let i=0;i<ranges.length;i+=8){
    const start=ranges[i+6],end=ranges[i+7],count=(end-start)/2
    if(offsets)shift.fromArray(offsets,guide(strandArc,start)*4)
    near.length=0
    for(const item of items){
      const {min,max}=item.packed
      const x0=min.x-Math.max(0,shift.x)*sx,x1=max.x-Math.min(0,shift.x)*sx
      const y0=min.y-Math.max(0,shift.y)*sy,y1=max.y-Math.min(0,shift.y)*sy
      const z0=min.z-Math.max(0,shift.z)*sz,z1=max.z-Math.min(0,shift.z)*sz
      if(ranges[i]>x1||ranges[i+1]>y1||ranges[i+2]>z1||
         ranges[i+3]<x0||ranges[i+4]<y0||ranges[i+5]<z0)continue
      if(nearby(position.array,start,end,x0,y0,z0,x1,y1,z1))near.push(item)
    }
    if(!near.length)continue
    for(let j=0;j<count;j++){
      const k=start+2*j
      const p=points[j]??=new Vector3()
      p.fromBufferAttribute(position,k).multiply(extent).add(low)
      if(offsets)p.addScaledVector(shift,1-smooth((strandArc.getY(k)&1023)/1023))
      p.applyMatrix4(matrix)
      const w=smooth((p.y-1.526)/.056)
      p.x+=p.x*w*(shape.x+shape.w*smooth((p.y-1.655)/.065))
      p.z+=(p.z-.012)*shape.z*w
      p.y+=(p.y-1.610)*shape.y*w+lift*smooth((p.y-1.501)/.048)
      arc[j]=j?arc[j-1]+p.distanceTo(points[j-1]):0
      bend[j]=0
    }
    if(!comb(points,count,near,spans,arc,bend))continue
    if(!attr){
      attr=new BufferAttribute(new Int16Array(position.count*2),2)
      geometry.setAttribute('earBend',attr)
    }
    for(let j=0;j<count;j++){
      const a=Math.max(0,j-1),b=Math.min(j+1,count-1)
      const slope=(bend[b]-bend[a])/Math.max(.0001,points[a].distanceTo(points[b]))
      const dx=Math.round(5e5*Math.max(-.065,Math.min(.065,bend[j])))
      const tangent=Math.round(1000*Math.max(-32,Math.min(32,slope)))
      const k=start+2*j
      attr.setXY(k,dx,tangent)
      attr.setXY(k+1,dx,tangent)
    }
  }
  if(attr)attr.needsUpdate=true
}

export function prepareEarClearance(groom,records){
  const u=groom?.children[0]?.material?.uniforms
  if(!u?.earAxis||!groom.userData.setHairline)return false
  const mounts=[]
  for(const {group} of records.values())for(const m of group?.children||[]){
    if(/^(lobe|helix) /.test(m.name)&&m.children.length&&m.children[0].name!=='Custom piercing')mounts.push(m)
  }
  if(!mounts.length){
    if(!fits.delete(groom))return false
    u.earAxis.value.setScalar(0)
    return true
  }
  groom.updateWorldMatrix(true,false,true)
  const shape=u.headShape.value,low=u.lowCorner.value,extent=u.extent.value
  const stamp=JSON.stringify([mounts.map(m=>m.id),groom.matrixWorld.elements,shape,u.neckLift.value,
    u.shapeHairline.value&&u.rootOffsets.value.version])
  if(fits.get(groom)===stamp)return false
  const inverse=new Matrix4().copy(groom.matrixWorld).invert()
  u.earAxis.value.set(1,0,0).transformDirection(inverse)
  // Enlarge the broad phase by the maximum possible head displacement.
  const {min,max}=new Box3(low.clone(),low.clone().add(extent)).applyMatrix4(groom.matrixWorld)
  const margin=new Vector3(
    Math.max(Math.abs(min.x),Math.abs(max.x))*Math.max(Math.abs(shape.x),Math.abs(shape.x+shape.w)),
    Math.max(Math.abs(min.y-1.61),Math.abs(max.y-1.61))*Math.abs(shape.y)+Math.abs(u.neckLift.value),
    Math.max(Math.abs(min.z-.012),Math.abs(max.z-.012))*Math.abs(shape.z))
  const items=mounts.map(obstacle)
  for(const item of items){
    const box=item.packed=item.box.clone().expandByVector(margin).applyMatrix4(inverse)
    for(const p of [box.min,box.max])p.sub(low).divide(extent).multiplyScalar(65535)
  }
  for(const mesh of groom.children)fitChunk(mesh.geometry,items,u,groom.matrixWorld)
  fits.set(groom,stamp)
  return true
}
