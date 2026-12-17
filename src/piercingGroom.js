import {Box3,BufferGeometry,Matrix3,Triangle,Vector3} from 'three'
import {headOffsetAt} from './proportion.js'

// The preview has static poses and camera-facing beard ribbons. Test their
// centre lines against the actual metal and stone triangles, allowing for
// strand width. Blender tests the fully triangulated, animated groom instead.
const fitted=new WeakMap(), overlays=new WeakMap(), obstacles=new WeakMap(), guideCache=new WeakMap()
const V=Vector3, reach=.00024
const directions=Array.from({length:8},(_,i)=>[Math.cos(i*Math.PI/4),Math.sin(i*Math.PI/4)])

// Keep small jewelry triangles in millimetre cells. Build the index lazily,
// only when a visible strand is close to the piece.
function cell(x,y,z){
  return Math.floor(x*1000)+4096*(Math.floor(y*1000)+4096*Math.floor(z*1000))
}

function contactTest(mount){
  const cells=new Map(), lo=new V(), hi=new V(), near=new V()
  const box=new Box3()
  mount.traverseVisible(node=>{
    if(!node.isMesh)return
    const {index,attributes:{position}}=node.geometry
    const points=Array.from({length:position.count},(_,i)=>
      new V().fromBufferAttribute(position,i).applyMatrix4(node.matrixWorld))
    const point=i=>points[index?index.getX(i):i]
    for(let i=0;i<(index||position).count;i+=3){
      const tri=new Triangle(point(i),point(i+1),point(i+2))
      box.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c).expandByScalar(reach)
      lo.copy(box.min).multiplyScalar(1000).floor()
      hi.copy(box.max).multiplyScalar(1000).floor()
      for(let x=lo.x;x<=hi.x;x++)for(let y=lo.y;y<=hi.y;y++)for(let z=lo.z;z<=hi.z;z++){
        const key=x+4096*(y+4096*z)
        if(!cells.has(key))cells.set(key,[])
        cells.get(key).push(tri)
      }
    }
  })
  return p=>{
    const list=cells.get(cell(p.x,p.y,p.z))
    if(list)for(const t of list){
      if(t.closestPointToPoint(p,near).distanceToSquared(p)<reach*reach)return true
    }
    return false
  }
}

function obstacle(mount){
  if(obstacles.has(mount))return obstacles.get(mount)
  mount.updateWorldMatrix(true,true)
  const box=new Box3().setFromObject(mount).expandByScalar(reach)
  const x=new V(1,0,0).transformDirection(mount.matrixWorld)
  const y=new V(0,1,0).transformDirection(mount.matrixWorld)
  const obj={mount,box,x,y}
  obstacles.set(mount,obj)
  return obj
}

// Borrow the mesh attributes for one draw only. Keep the original positions
// available for facial sculpting, changing styles and removing jewelry.
function overlay(geo){
  let other=overlays.get(geo)
  if(!other){
    other=new BufferGeometry()
    overlays.set(geo,other)
    geo.addEventListener('dispose',()=>{
      other.attributes={position:other.attributes.position}
      other.index=null
      other.dispose()
      overlays.delete(geo)
    })
  }
  const pos=geo.attributes.position
  const attr=other.attributes.position
  other.index=geo.index
  other.attributes={...geo.attributes,position:attr?.array.constructor===pos.array.constructor?attr:pos.clone()}
  other.attributes.position.copyArray(pos.array)
  other.attributes.position.needsUpdate=true
  other.boundingBox=geo.boundingBox
  other.boundingSphere=geo.boundingSphere
  other.drawRange=geo.drawRange
  return other
}

// A placement drag changes the jewelry, not the groom. Decode each guide
// once per facial edit and reject untouched bounds before sampling knots.
function guides(mesh,settings){
  const geo=mesh.geometry, {position,restPosition}=geo.attributes
  const dense=!!restPosition, width=dense?2:5
  const u=dense?mesh.material.uniforms:null
  const count=position.count
  mesh.updateWorldMatrix(true,false)
  const stamp=JSON.stringify([position.version,mesh.matrixWorld.elements,dense&&settings])
  const prior=guideCache.get(geo)
  if(prior?.stamp===stamp&&position===prior.position)return prior.data
  const data=new Float32Array(30*count/(8*width))
  const bounds=new Box3(), center=new V(), root=new V(), change=new V(), extra=[]
  for(let base=0,row=0;base<count;base+=8*width,row+=30){
    bounds.makeEmpty()
    for(let j=0;j<8;j++){
      const i=base+j*width
      center.fromBufferAttribute(position,i)
      if(dense){
        center.multiply(u.extent.value).add(u.lowCorner.value).applyMatrix4(mesh.matrixWorld)
        root.fromBufferAttribute(restPosition,i).multiply(u.extent.value).add(u.lowCorner.value)
          .applyMatrix4(mesh.matrixWorld).multiplyScalar(1000)
        headOffsetAt(root.x,root.y,root.z,settings,extra)
        center.add(change.fromArray(extra).multiplyScalar(.001))
      }else center.applyMatrix4(mesh.matrixWorld)
      center.toArray(data,row+6+3*j)
      bounds.expandByPoint(center)
    }
    bounds.min.toArray(data,row)
    bounds.max.toArray(data,row+3)
  }
  guideCache.set(geo,{stamp,data,position})
  return data
}

function comb(mesh,settings,parts){
  const geo=mesh.geometry, {position,restPosition,strandArc}=geo.attributes
  const dense=!!restPosition, width=dense?2:5
  const u=dense?mesh.material.uniforms:null
  const count=dense?position.count:mesh.userData.strandCount*40
  const data=guides(mesh,settings)
  const points=Array.from({length:8},()=>new V())
  const bounds=new Box3(), p=new V(), offset=new V()
  const inverse=new Matrix3().setFromMatrix4(mesh.matrixWorld).invert()
  let result
  function hit(){
    for(const part of parts){
      if(!part.box.intersectsBox(bounds))continue
      part.touches??=contactTest(part.mount)
      for(let j=1;j<8;j++){
        const n=Math.max(1,Math.ceil(points[j].distanceTo(points[j-1])/.00025))
        for(let k=0;k<=n;k++){
          p.lerpVectors(points[j-1],points[j],k/n).add(offset)
          if(part.touches(p))return part
        }
      }
    }
  }
  const close=part=>part.box.intersectsBox(bounds)
  for(let base=0,row=0;base<count;base+=8*width,row+=30){
    if(dense&&strandArc.getX(base)>=u.visibleGuides.value)continue
    bounds.min.fromArray(data,row)
    bounds.max.fromArray(data,row+3)
    if(!parts.some(close))continue
    for(let j=0;j<8;j++)points[j].fromArray(data,row+6+3*j)
    offset.set(0,0,0)
    const contact=hit()
    if(!contact)continue
    bounds.expandByScalar(.0035)
    // A small translation keeps the original tangent and taper intact.
    search:for(const r of [.25,.5,.8,1.15,1.55,2,2.5,3,3.5])for(const [x,y] of directions){
      offset.copy(contact.x).multiplyScalar(x).addScaledVector(contact.y,y).multiplyScalar(.001*r)
      if(hit())continue
      result??=overlay(geo)
      offset.applyMatrix3(inverse)
      if(dense)offset.divide(u.extent.value)
      for(let i=base;i<base+8*width;i++){
        p.fromBufferAttribute(position,i).add(offset)
        if(position.normalized)p.clampScalar(0,1)
        result.attributes.position.setXYZ(i,p.x,p.y,p.z)
      }
      break search
    }
  }
  return result
}

export function preparePiercingGroom(entry,records){
  if(!entry?.eyeHair)return
  const mounts=[]
  for(const {group} of records.values())for(const mount of group?.children||[]){
    // Keep arbitrary imported triangle sizes out of the interactive solver.
    if(mount.name.startsWith('navel')||mount.children[0]?.name==='Custom piercing')continue
    mounts.push(obstacle(mount))
  }
  if(!mounts.length)return fitted.delete(entry)
  const meshes=Object.values(entry.eyeHair.meshes).filter(m=>m.visible)
  if(entry.fibers&&mounts.some(p=>!p.mount.name.startsWith('brow')))meshes.push(...entry.fibers.children)
  const stamp=JSON.stringify([mounts.map(p=>p.mount.id),entry.groomLook,
    entry.head.geometry.attributes.position.version,
    meshes.map(m=>[m.id,m.geometry.attributes.position.version,m.userData.strandCount])])
  if(fitted.get(entry)?.stamp===stamp)return false
  // The packed facial layer has a manually assigned attachment matrix.
  // Resolve it even on the first draw after loading a different beard.
  entry.fibers?.updateWorldMatrix(true,true,true)
  const rows=[]
  for(const mesh of meshes){
    const part=comb(mesh,entry.lastSculpt,mounts)
    if(part)rows.push({mesh,part,original:mesh.geometry})
  }
  fitted.set(entry,{stamp,rows})
  return true
}

export function withPiercingGroom(entry,render){
  const rows=fitted.get(entry)?.rows
  if(!rows?.length)return render()
  for(const {mesh,part} of rows)mesh.geometry=part
  try{return render()}finally{for(const {mesh,original} of rows)mesh.geometry=original}
}
