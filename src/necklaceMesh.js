import * as THREE from 'three'
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js'

// Both the viewer and the Blender bridge work in Brandon's Y-up, metre space.
// Project along a diagonal so the same surface includes the shoulder tops and
// the front of the shirt. s increases down the chest, q faces up and forward.
const Y=1.52, pitch=.0015, x0=-.135, s0=-.03, cols=181, rows=381
const cache=new WeakMap()
const V=THREE.Vector3
const clamp=THREE.MathUtils.clamp
const pi=Math.PI

function rasterize(field,mesh,skin){
  const {index,attributes:{position}}=mesh.geometry
  const verts=new Float32Array(position.count*3), v=new V()
  for(let i=0;i<position.count;i++){
    v.fromBufferAttribute(position,i).applyMatrix4(mesh.matrixWorld)
    verts[3*i]=(v.x-x0)/pitch
    verts[3*i+1]=(v.z+Y-v.y-s0)/pitch
    verts[3*i+2]=v.z+v.y-Y
  }
  const count=index?.count??position.count
  for(let i=0;i<count;i+=3){
    const a=3*(index?index.getX(i):i), b=3*(index?index.getX(i+1):i+1), c=3*(index?index.getX(i+2):i+2)
    const ax=verts[a],ay=verts[a+1],bx=verts[b],by=verts[b+1],cx=verts[c],cy=verts[c+1]
    const left=Math.max(0,Math.ceil(Math.min(ax,bx,cx))), right=Math.min(cols-1,Math.floor(Math.max(ax,bx,cx)))
    if(left>right)continue
    const top=Math.max(0,Math.ceil(Math.min(ay,by,cy))), bottom=Math.min(rows-1,Math.floor(Math.max(ay,by,cy)))
    if(top>bottom)continue
    const det=(bx-ax)*(cy-ay)-(cx-ax)*(by-ay)
    if(Math.abs(det)<1e-9)continue
    for(let y=top;y<=bottom;y++)for(let x=left;x<=right;x++){
      const t=((x-ax)*(cy-ay)-(y-ay)*(cx-ax))/det
      const u=((y-ay)*(bx-ax)-(x-ax)*(by-ay))/det
      if(t<0||u<0||t+u>1)continue
      const q=verts[a+2]*(1-t-u)+verts[b+2]*t+verts[c+2]*u
      const s=s0+y*pitch
      // Ignore the chin, hairline and the reverse side of an open jacket.
      if(q+s<-.05||q-s>(skin ? .019 : .057))continue
      const cell=y*cols+x
      if(q>field[cell])field[cell]=q
    }
  }
}

function depth(meshes,skin=false){
  if(!meshes?.length)return null
  const stamp=meshes.map(m=>[m.geometry.uuid,m.geometry.attributes.position.version,...m.matrixWorld.elements].join(',')).join('|')
  const old=cache.get(meshes[0])
  if(old?.stamp===stamp&&old.skin===skin)return old.field
  const field=new Float32Array(rows*cols).fill(-Infinity)
  for(const mesh of meshes)rasterize(field,mesh,skin)
  cache.set(meshes[0],{stamp,skin,field})
  return field
}

function contacts(n,surfaces){
  const skin=depth(surfaces.skin,true)
  const shirt=n.surface!=='skin'?depth(surfaces.shirt):null
  const jacket=n.surface==='jacket'?depth(surfaces.jacket):null
  // A chain lying over an open jacket spans the opening between the two
  // plackets. On the shirt it can instead fall between them.
  const bridge=new Float32Array(rows).fill(-Infinity)
  if(jacket)for(let y=0;y<rows;y++){
    const k=y*cols+90
    if(isFinite(jacket[k]))continue
    let l=1,r=1
    while(l<88&&!isFinite(jacket[k-l]))l++
    while(r<88&&!isFinite(jacket[k+r]))r++
    if(l<88&&r<88)bridge[y]=Math.min((jacket[k-l]+jacket[k+r])/2,.005+.55*(s0+y*pitch))
  }
  function sample(x,s){
    const y=clamp(Math.round((s-s0)/pitch),0,rows-1)
    const k=y*cols+clamp(Math.round((x-x0)/pitch),0,cols-1)
    const q=Math.max(skin?.[k]??-Infinity,shirt?.[k]??-Infinity,jacket?.[k]??-Infinity,bridge[y])
    // Calibrated envelope only where the source has a hole or is loading.
    return Number.isFinite(q)?q:Math.min(.031,.005+.23*s,.32-s)
  }
  return {sample,bridge}
}

function projected(x,s,q){
  return new V(x,Y+(q-s)/2,(q+s)/2)
}

function solve(n,surfaces){
  const {sample,bridge}=contacts(n,surfaces)
  const mm=.001, gauge=n.width*mm
  const gap=(n.clearance*mm+gauge*.54+.00055)*Math.SQRT2
  const center=n.pendant?n.position*mm:0
  // The editable v48 neck is centred at the sides. At the nape the
  // original 5 mm offset remains, tapering inside the hood.
  const radius=.069+gap*.56+Math.max(0,gauge-.004)*.3, back=[]
  const count=64
  for(let i=0;i<=count;i++){
    const angle=pi*i/count, sin=Math.sin(angle)
    const depth=sin*(.068+gap*.45)
    const offset=.005*THREE.MathUtils.smoothstep(depth,.022,.045)
    back.push(new V(radius*Math.cos(angle)-offset,1.524+gap*.30+gauge*.13+.016*sin,-depth))
  }
  const start=Y-back[0].y
  const last=count*2
  const xs=new Float64Array(last+1),ss=xs.slice(),qs=xs.slice()
  function path(end){
    for(let i=0;i<=last;i++){
      const t=1-Math.abs(i-count)/count
      const u=t*t*1.25/(t+.25)
      const x=xs[i]=center*u+Math.sign(i-count)*radius*(1-u)
      const bend=clamp(.013/(end-start),.04,.17)
      const f=t>1-bend?1-(1-t)**2/(2*bend-bend*bend):t/(1-bend/2)
      const s=ss[i]=start+(end-start)*f
      const reach=gauge*.55
      const support=Math.max(sample(x,s),sample(x-reach,s),sample(x+reach,s),
        sample(x,s-reach)-reach*.5,sample(x,s+reach)-reach*.5)
      qs[i]=Math.max(support+gap,-start-.11*(s-start)-.8*Math.max(0,s-.153))
    }
    if(n.pendant){
      // The ring and rigid pendant need room at the lip of a thick collar.
      const size=n.size*mm
      for(let d=0;d<=size+.01;d+=.003)for(const dx of [-size*.4,0,size*.4]){
        const q=sample(center+dx,end+d)
        qs[count]=Math.max(qs[count],q+gap+.0015-.21*d)
      }
    }
    qs[0]=qs[last]=-start
    // Tension bridges concave folds and the abrupt jump at a crew neck.
    // One-sided fairing never pushes a link towards the underlying cloth.
    for(let pass=0;pass<90;pass++){
      for(let i=1;i<last;i++)qs[i]=Math.max(qs[i],(qs[i-1]+qs[i+1])*.5)
    }
    const points=back.slice()
    for(let i=1;i<last;i++)points.push(projected(xs[i],ss[i],qs[i]))
    let length=0
    for(let i=0;i<points.length;i++)length+=points[i].distanceTo(points[(i+1)%points.length])
    return {length,points}
  }
  let lo=n.surface==='jacket' ? .17 : .122,hi=.475
  const minimum=path(lo)
  const target=n.length*.01
  let result=minimum
  if(target>minimum.length){
    for(let i=0;i<13;i++){
      const mid=(lo+hi)*.5, trial=path(mid)
      if(Math.abs(trial.length-target)<Math.abs(result.length-target))result=trial
      if(trial.length<target)lo=mid
      else hi=mid
    }
  }
  const bail=result.points[2*count]
  const s=bail.z+Y-bail.y
  let warning=''
  if(minimum.length>target+.001)
    warning='Fit requires at least '+(Math.ceil(minimum.length*1000)/10)+' cm. Showing the shortest fit.'
  else if(Number.isFinite(bridge[Math.round((s-s0)/pitch)]))
    warning='The chain spans the open jacket. Choose Shirt to rest inside it.'
  // Tangent of the supporting surface below the chain, for a rigid pendant.
  const span=(n.size*.001+.009)*1.24
  const slope=clamp((sample(center,s+span)-sample(center,s))/span,-1.1,.29)
  const angle=-Math.atan2(1+slope,1-slope)
  const rotation=new THREE.Quaternion().setFromAxisAngle(new V(1,0,0),angle)
  return {...result,bail,rotation,warning,minimumLength:minimum.length}
}

export function describeNecklace(settings,surfaces={}){
  const result=solve(settings,surfaces)
  return {...result,points:result.points.map(p=>p.toArray()),bail:result.bail.toArray(),rotation:result.rotation.toArray()}
}

// Sample by arc length, starting at the pendant so the bail always meets
// a link even after a width change. An even count closes the alternating twist.
function chain({points,length},gauge){
  const links=Math.max(2,2*Math.round(length/(gauge*2.06)))
  const distance=length/links, step=points.length
  const lengths=[0], first=step*2/3
  const at=i=>points[(first+i)%step]
  for(let i=0;i<step;i++)lengths.push(lengths[i]+at(i).distanceTo(at(i+1)))
  function sample(d){
    d=(d+length)%length
    let lo=0,hi=step
    while(hi>lo+1){
      const m=(hi+lo)>>1
      if(lengths[m]>d)hi=m
      else lo=m
    }
    return at(lo).clone().lerp(at(hi),(d-lengths[lo])/(lengths[hi]-lengths[lo]))
  }
  const segments=20,sides=8,vertices=segments*sides*links
  const pos=new THREE.BufferAttribute(new Float32Array(vertices*3),3)
  const normal=new THREE.BufferAttribute(new Float32Array(vertices*3),3)
  const index=new (vertices>65535?Uint32Array:Uint16Array)(vertices*6)
  const linkStarts=[],wire=.124*gauge
  const long=distance/2+wire,short=.447*gauge
  const point=new V(),radial=new V(),dir=new V(),side=new V()
  for(let i=0;i<links;i++){
    const start=i*segments*sides, d=i*distance
    linkStarts.push(start)
    const center=sample(d)
    const along=sample(d+distance*.4).sub(sample(d-distance*.4)).normalize()
    const out=new V(center.x,Math.max(0,center.z*.28),center.z).normalize()
    side.crossVectors(out,along).normalize().applyAxisAngle(along,(i%2?1:-1)*.63)
    out.crossVectors(along,side)
    for(let j=0;j<segments;j++){
      const angle=2*pi*j/segments, x=Math.cos(angle),y=Math.sin(angle)
      point.copy(center).addScaledVector(along,x*long).addScaledVector(side,y*short)
      radial.copy(along).multiplyScalar(x/long).addScaledVector(side,y/short).normalize()
      for(let k=0;k<sides;k++){
        const phi=2*pi*k/sides
        dir.copy(radial).multiplyScalar(Math.cos(phi)).addScaledVector(out,Math.sin(phi))
        const a=start+j*sides+k,b=start+((j+1)%segments)*sides+k
        const delta=(k+1)%sides-k
        pos.setXYZ(a,point.x+dir.x*wire,point.y+dir.y*wire,point.z+dir.z*wire)
        normal.setXYZ(a,dir.x,dir.y,dir.z)
        index.set([a,b,a+delta,b,b+delta,a+delta],a*6)
      }
    }
  }
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',pos)
  geometry.setAttribute('normal',normal)
  geometry.setIndex(new THREE.BufferAttribute(index,1))
  return {geometry,linkStarts}
}

function disc(r,ratio){
  const profile=[[0,-.14],[.91,-.14],[.98,-.10],[1,-.04],[1,.08],
    [.97,.13],[.92,.15],[.86,.14],[.82,.09],[0,.09]]
  return new THREE.LatheGeometry(profile.map(([x,y])=>new THREE.Vector2(x*r,y*r)),48)
    .rotateX(pi/2).scale(ratio,1,1)
}

export function buildNecklace(settings,surfaces={}){
  const group=new THREE.Group()
  group.name='Necklace'
  const path=solve(settings,surfaces)
  const {bail,rotation,warning,minimumLength,length}=path
  const gauge=.001*settings.width
  const {geometry,linkStarts}=chain(path,gauge)
  group.userData={bail,rotation,warning,minimumLength,length,linkStarts,settings}
  function add(name,geo,color,metalness=.75,roughness=settings.roughness){
    const mat=new THREE.MeshStandardMaterial({color,metalness,roughness})
    const mesh=new THREE.Mesh(geo,mat)
    mesh.name=mat.name=name
    mesh.castShadow=mesh.receiveShadow=true
    group.add(mesh)
  }
  add('Chain',geometry,settings.metal)
  if(!settings.pendant)return group
  const r=settings.size*.0005
  const loop=gauge*.54+.00055, tube=clamp(.078*r,.00055,.00115)
  const mount=new V(0,-loop*1.8,.00075).applyQuaternion(rotation).add(bail)
  group.userData.mount=mount
  function place(shape,center){
    return shape.applyQuaternion(rotation).translate(center.x,center.y,center.z)
  }
  const loopMesh=new THREE.TorusGeometry(loop,tube,10,32)
    .scale(1,1.34,1).rotateY(pi*.43).translate(0,-.57*loop,.0009)
  add('Bail',place(loopMesh,bail),settings.bezel)
  if(settings.shape==='import')return group
  const center=new V(0,-r,0).applyQuaternion(rotation).add(mount)
  const ratio=settings.shape==='oval' ? .72 : 1
  const bar=settings.shape==='bar'
  const bezel=bar?new RoundedBoxGeometry(.96*r,2*r,.31*r,3,.105*r):disc(r,ratio)
  const stone=bar?new RoundedBoxGeometry(.69*r,1.70*r,.14*r,3,.07*r).translate(0,0,.17*r):
    new THREE.SphereGeometry(1,40,20).scale(.85*r*ratio,.85*r,.25*r).translate(0,0,.062*r)
  add('Bezel',place(bezel,center),settings.bezel)
  add('Stone',place(stone,center),settings.stone,.09,.19)
  return group
}

export function applyNecklaceFinish(group,settings){
  group.userData.settings=settings
  for(const mesh of group.children){
    if(!mesh.isMesh)continue
    const stone=mesh.name==='Stone'
    const color=stone?settings.stone:mesh.name==='Chain'?settings.metal:settings.bezel
    mesh.material.color.set(color)
    if(!stone)mesh.material.roughness=settings.roughness
  }
}

// Bounds refer to the imported asset in its original Y-up orientation.
// Translate the chosen loop to the origin *before* rotating and scaling.
export function pendantTransform(group,min,max){
  const {settings:n,rotation,mount}=group.userData
  const h=max[1]-min[1]
  if(!mount||![...min,...max].every(Number.isFinite)||!(h>1e-9))
    throw Error('The pendant needs an upright mesh with a measurable height.')
  const scale=n.size*.001/h
  const pivot=new V(min[0]+(.5+n.loopX*.01)*(max[0]-min[0]),max[1]-n.loopY*.01*h,(min[2]+max[2])*.5)
  const turn=new THREE.Quaternion().setFromAxisAngle(new V(0,1,0),n.turn*pi/180)
  const matrix=new THREE.Matrix4().compose(mount,rotation.clone().multiply(turn),new V(scale,scale,scale))
  return matrix.multiply(new THREE.Matrix4().makeTranslation(-pivot.x,-pivot.y,-pivot.z))
}

export function fitPendant(group,root){
  root.removeFromParent()
  root.position.set(0,0,0)
  root.quaternion.identity()
  root.scale.setScalar(1)
  root.updateMatrixWorld(true)
  const bounds=new THREE.Box3().setFromObject(root,true)
  pendantTransform(group,bounds.min.toArray(),bounds.max.toArray()).decompose(root.position,root.quaternion,root.scale)
  group.add(root)
  root.updateMatrixWorld(true)
  return root
}
