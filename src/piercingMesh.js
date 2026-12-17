import * as THREE from 'three'
import {centered,earHoop,earStud,hasStone} from './piercings.js'
import {earStuds} from './earStuds.js'
import {earHoops} from './earHoops.js'

const V=THREE.Vector3, mm=.001, pi=Math.PI

// v48 GLBs share triangle and corner order, including the two shaved
// surfaces and their lip variants. UV-split vertex numbers do change.
// Each row is the face and two barycentric coordinates, left then right
// from the character's perspective. +X is Brandon's left. The centre of
// the navel comes from the Torso diffuse atlas at (0.414, 0.724).
const landmarks={
  lobe:    [[4645,.049527,.859649], [980,.258614,.040616]],
  helix:   [[4896,.221936,.69682], [1093,.669572,.047313]],
  nostril: [[20610,.782312,.120264], [19904,.259341,.074047]],
  septum:  [[20232,.823966,.116918]],
  brow:    [[53621,.317191,.581603], [22709,.580816,.225645]],
  lip:     [[70148,.275769,.278376], [70560,.055934,.552124]],
  navel:   [[6639,.443217,0]]
}

// Keep an ear pick away from the neck and a lip pick away from the eye.
// The region travels with the edited landmark as proportions change.
const radius={lobe:17,helix:26,nostril:13,septum:10,brow:26,lip:20,navel:35}

function home(site,side){
  const [triangle,a,b]=landmarks[site][side==='right'?1:0]
  return {triangle,weights:[a,b,1-a-b],side}
}

function readTriangle(g,index,attr,target){
  const i=index*3
  target.a.fromBufferAttribute(attr,g.index.getX(i))
  target.b.fromBufferAttribute(attr,g.index.getX(i+1))
  target.c.fromBufferAttribute(attr,g.index.getX(i+2))
  return target
}

function sample(g,anchor){
  const tri=new THREE.Triangle()
  const [a,b,c]=anchor.weights
  function interpolate(attr){
    readTriangle(g,anchor.triangle,attr,tri)
    return new V().addScaledVector(tri.a,a).addScaledVector(tri.b,b).addScaledVector(tri.c,c)
  }
  const point=interpolate(g.attributes.position)
  const normal=g.attributes.normal?interpolate(g.attributes.normal).normalize():tri.getNormal(new V())
  return {point,normal,anchor}
}

// Centre the adjustment axes on the chosen triangle. Bias away from the
// pole at the underside of the septum, so a small change in the triangle
// normal cannot spin the entire ring.
function axes(contact,site){
  const z=contact.normal.clone()
  if(site==='septum')z.lerp(new V(0,-.78,.626),.72)
  if(site==='brow'||site==='lip')z.lerp(new V(0,0,1),.48)
  if(z.lengthSq()<1e-8)z.set(0,0,1)
  z.normalize()
  const x=new V(z.z,0,-z.x)
  if(x.lengthSq()<1e-6)x.set(1,0,0)
  x.normalize()
  const y=new V().crossVectors(z,x).normalize()
  return {x,y,z}
}

function nearby(site,base,point){
  if(point.distanceToSquared(base.point)>(radius[site]*mm)**2)return false
  if(!centered(site)&&point.x*base.point.x<=0)return false
  // The temporal skin is just a few mm behind the ear.
  if(site==='helix'||site==='lobe')return Math.abs(point.x)>Math.abs(base.point.x)-.008
  return true
}

// Cache only candidate indices. The actual closest points are evaluated
// on the edited triangles. The viewport increments position.version on a sculpt.
const cache=new WeakMap()
function candidates(g,site,base){
  const position=g.attributes.position
  let current=cache.get(g)
  if(current?.version!==position.version){
    current={version:position.version,regions:new Map()}
    cache.set(g,current)
  }
  const key=base.anchor.triangle
  if(!current.regions.has(key)){
    const ids=[],tri=new THREE.Triangle(),bounds=new THREE.Box3()
    // The clasp probe also needs the back of the ear and the skin beyond
    // it, including when the chosen point is near the edge of the lobe.
    const reach=radius[site]+(site==='lobe'?22:0)
    const box=new THREE.Box3().setFromCenterAndSize(base.point,new V().setScalar(2*reach*mm))
    for(let i=0;i<g.index.count/3;i++){
      readTriangle(g,i,position,tri)
      bounds.makeEmpty().expandByPoint(tri.a).expandByPoint(tri.b).expandByPoint(tri.c)
      if(box.intersectsBox(bounds))ids.push(i)
    }
    current.regions.set(key,ids)
  }
  return current.regions.get(key)
}

function project(g,site,base,origin,target){
  const tri=new THREE.Triangle(),point=new V(),bary=new V()
  const faces=candidates(g,site,base)
  // At the brows and lips, follow the visible surface first. The closest
  // triangle can be the inside of the mouth or beneath the brow ridge.
  if(site==='lip'||site==='brow'){
    const ray=new THREE.Ray(target.clone().add(new V(0,0,.015)),new V(0,0,-1))
    let front=target.z-.015,hit
    for(const i of faces){
      readTriangle(g,i,g.attributes.position,tri)
      if(!ray.intersectTriangle(tri.a,tri.b,tri.c,true,point)||point.z<=front)continue
      if(!nearby(site,base,point)||!tri.getBarycoord(point,bary))continue
      front=point.z
      hit=sample(g,{triangle:i,side:base.anchor.side,weights:bary.toArray()})
    }
    if(hit)return hit
  }
  let best=origin,score=Infinity
  for(const i of faces){
    readTriangle(g,i,g.attributes.position,tri)
    tri.closestPointToPoint(target,point)
    const d=target.distanceToSquared(point)
    if(d>=score||!nearby(site,base,point)||!tri.getBarycoord(point,bary))continue
    const value=sample(g,{triangle:i,side:base.anchor.side,weights:bary.toArray()})
    // Don't jump through a thin rim to its reverse side.
    if(value.normal.dot(origin.normal)<-.12)continue
    best=value
    score=d
  }
  return best
}

function locate(g,recipe,side){
  const {site,anchor}=recipe
  const base=sample(g,home(site,side))
  let start=base
  if(anchor && anchor.triangle<g.index.count/3){
    const picked=sample(g,anchor)
    if(anchor.side===side){
      if(nearby(site,base,picked.point))start=picked
    }else{
      // Mirror the displacement relative to the opposite landmark, not a
      // raw world X position. The two ear rims differ in depth by 8 mm.
      const opposite=sample(g,home(site,anchor.side))
      if(nearby(site,opposite,picked.point)){
        const mirrored=picked.point.clone().sub(opposite.point)
        mirrored.x*=-1
        start=project(g,site,base,base,mirrored.add(base.point))
      }
    }
  }
  if(!recipe.x&&!recipe.y)return start
  const {x,y}=axes(start,site)
  const target=start.point.clone()
    .addScaledVector(x,(side==='right'?-1:1)*mm*recipe.x)
    .addScaledVector(y,mm*recipe.y)
  // A diagonal move can be larger than the whole nasal wing. Clamp
  // the target before projecting, avoiding jumps between distant folds.
  target.sub(base.point).clampLength(0,radius[site]*mm).add(base.point)
  return project(g,site,base,start,target)
}

function surface(recipe,surfaces){
  return recipe.site==='navel'?surfaces.body:surfaces.head
}

export function pickPiercing(recipe,surfaces,raycaster){
  const mesh=surface(recipe,surfaces)
  if(!mesh?.geometry.index)return null
  mesh.updateWorldMatrix(true,false)
  const hit=raycaster.intersectObject(mesh,false)[0]
  if(!hit?.barycoord)return null
  const point=mesh.worldToLocal(hit.point.clone())
  const side=centered(recipe.site)?'center':point.x>0?'left':'right'
  const base=sample(mesh.geometry,home(recipe.site,side))
  if(!nearby(recipe.site,base,point))return null
  return {
    side:recipe.side==='both'?'both':side,x:0,y:0,
    anchor:{triangle:hit.faceIndex,weights:hit.barycoord.toArray(),side}
  }
}

export function buildPiercing(recipe,surfaces){
  const mesh=surface(recipe,surfaces), {site}=recipe
  if(!mesh?.geometry.index)throw Error('The piercing needs its skin surface.')
  mesh.updateWorldMatrix(true,false)
  const group=new THREE.Group()
  group.name='Piercing'
  const sides=recipe.side==='both'?['left','right']:[recipe.side]
  for(const side of sides){
    const contact=locate(mesh.geometry,recipe,side)
    const {x,y,z}=axes(contact,site)
    const mount=new THREE.Group()
    mount.name=site+' '+side
    mount.userData.anchor=contact.anchor
    mount.position.copy(contact.point).addScaledVector(z,recipe.clearance*mm).applyMatrix4(mesh.matrixWorld)
    const basis=new THREE.Matrix4().makeBasis(x,y,z)
    mount.quaternion.setFromRotationMatrix(new THREE.Matrix4().extractRotation(mesh.matrixWorld).multiply(basis))
    mount.rotateZ(THREE.MathUtils.degToRad(recipe.angle)*(side==='right'?-1:1))
    if(recipe.style!=='import')jewelry(mount,recipe,side,mesh,contact)
    group.add(mount)
  }
  group.updateMatrixWorld(true)
  return group
}

// A closed, brilliant-cut crown with an octagonal table. Split the facet
// vertices so each triangle keeps its own highlight in both renderers.
function brilliant(radius){
  const crown=[],n=8
  function vertex(i,r,h){
    const a=i*2*pi/n
    return [radius*r*Math.cos(a),radius*r*Math.sin(a),radius*h]
  }
  function face(a,b,c){crown.push(...a,...b,...c)}
  for(let i=0;i<n;i++){
    const a=vertex(i,1,0), b=vertex(i+.5,1,0), c=vertex(i+1,1,0)
    const p=vertex(i,.56,.39), q=vertex(i+1,.56,.39), tip=vertex(0,0,-.52)
    face(a,b,p)
    face(b,q,p)
    face(b,c,q)
    face(p,q,vertex(0,0,.39))
    face(b,a,tip)
    face(c,b,tip)
  }
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(crown,3))
  geometry.computeVertexNormals()
  return geometry
}

// Read the skin height under each barbell end in the local mount frame.
// In particular the lower lip projects several mm past the surrounding skin.
function barHeight(mount,mesh,contact,site,y){
  const g=mesh.geometry
  const inverse=mesh.matrixWorld.clone().invert()
  const z=new V(0,0,1).applyQuaternion(mount.quaternion).transformDirection(inverse)
  const up=new V(0,1,0).applyQuaternion(mount.quaternion).transformDirection(inverse)
  const origin=contact.point.clone().addScaledVector(up,y).addScaledVector(z,.01)
  const ray=new THREE.Ray(origin,z.negate())
  const tri=new THREE.Triangle(),point=new V()
  let nearest=Infinity
  const base=sample(g,home(site,contact.anchor.side))
  for(const i of candidates(g,site,base)){
    readTriangle(g,i,g.attributes.position,tri)
    if(ray.intersectTriangle(tri.a,tri.b,tri.c,true,point))
      nearest=Math.min(nearest,point.distanceTo(origin))
  }
  return nearest<.018 ? .01-nearest : 0
}

// A straight post through the right lobe can reach the skull. Angle the
// post a little down and out. Find the first exit from skin, then fit the
// back against the lobe only if its entire footprint has room to sit.
function studBack(mesh,contact,sign,recipe,r,wire){
  const {x,y,z}=axes(contact,'lobe'),g=mesh.geometry
  const local=new V(.268*sign,-.268,-1).normalize()
  const axis=local.clone().transformDirection(new THREE.Matrix4().makeBasis(x,y,z))
  const right=new V().crossVectors(y,axis).normalize()
  const basis=new THREE.Matrix4().makeBasis(right,new V().crossVectors(axis,right),axis)
  const origin=contact.point.clone().addScaledVector(z,recipe.clearance*mm)
  const frame=basis.setPosition(origin).invert()
  const tri=new THREE.Triangle(),hit=new V(),faces=[],entries=[]
  const ray=new THREE.Ray(new V(),new V(0,0,1))
  const base=sample(g,home('lobe',contact.anchor.side))
  const maxRadius=THREE.MathUtils.clamp(.8*r,.0012,.0028)
  const box=new THREE.Box3(new V(-maxRadius,-maxRadius,0),new V(maxRadius,maxRadius,.019))
  let exit=Infinity
  for(const index of candidates(g,'lobe',base)){
    readTriangle(g,index,g.attributes.position,tri)
    for(const v of [tri.a,tri.b,tri.c])v.applyMatrix4(frame)
    if(!box.intersectsTriangle(tri))continue
    faces.push(tri.clone())
    // Reverse winding selects the inside of the first back-facing surface.
    if(ray.intersectTriangle(tri.c,tri.b,tri.a,true,hit))exit=Math.min(exit,hit.z)
    else if(ray.intersectTriangle(tri.a,tri.b,tri.c,true,hit))entries.push(hit.z)
  }
  if(exit<.001||exit>.0165)return
  // Do not accept a small box that would fit entirely inside the skull.
  const limit=Math.min(.019,...entries.filter(t=>t>exit))-.0015
  const direction=local.applyAxisAngle(new V(0,0,1),-sign*THREE.MathUtils.degToRad(recipe.angle))
  for(const radius of new Set([maxRadius,.72*maxRadius,.0012])){
    if(radius<Math.max(.0012,wire))continue
    for(let depth=exit+.0001;depth<=Math.min(limit,exit+.0029);depth+=.00015){
      box.min.set(-radius,-radius,depth)
      box.max.set(radius,radius,depth+.0015)
      if(!faces.some(face=>box.intersectsTriangle(face)))return {direction,depth,radius}
    }
  }
  // Custom placements against the head have no free space for a clasp.
}

function jewelry(mount,recipe,side,mesh,contact){
  const {site,style,gem}=recipe
  const r=recipe.size*mm/2, wire=recipe.gauge*mm/2
  const sign=side==='right'?-1:1
  const metal=new THREE.MeshStandardMaterial({color:recipe.metal,metalness:.78,roughness:recipe.roughness})
  const stone=hasStone(recipe)?new THREE.MeshStandardMaterial({color:recipe.stone,metalness:.13,roughness:.1}):null
  function add(name,geometry,center=new V()){
    const part=new THREE.Mesh(geometry,name==='Stone'?stone:metal)
    part.name=name
    part.castShadow=part.receiveShadow=true
    part.position.copy(center)
    mount.add(part)
    return part
  }
  function pin(d,z0,z1){
    add('Post',new THREE.CylinderGeometry(d,d,z1-z0,20).rotateX(pi/2),new V(0,0,(z1+z0)/2))
  }
  function end(center,radius,withGem){
    if(!withGem){
      add('Metal',new THREE.SphereGeometry(radius,28,18),center)
      return
    }
    const section=[[0,-.51],[.74,-.51],[.95,-.32],[1,-.23],[1,.17],
      [.98,.23],[.92,.26],[.84,.245],[.8,.14],[0,.14]]
    const profile=section.map(([x,y])=>new THREE.Vector2(x*radius,y*radius))
    add('Bezel',new THREE.LatheGeometry(profile,40).rotateX(pi/2),center)
    add('Stone',brilliant(radius*.86),center.clone().add(new V(0,0,.24*radius)))
  }
  if(earStud(style)){
    const back=site==='lobe'?studBack(mesh,contact,sign,recipe,r,wire):undefined
    return earStuds(style,r,wire,add,pin,brilliant,back,site==='helix')
  }
  if(earHoop(style))return earHoops(style,r,wire,add,sign,site,(recipe.drop??16)*mm,contact.normal)
  if(style==='stud'){
    const height=(gem ? .55 : .89)*r
    pin(Math.min(wire,r*.75),-.0017,height)
    end(new V(0,0,height),r,gem)
    return
  }
  if(style==='hoop'){
    // A helix wraps around the outer ear rim. A lip ring returns over
    // the lower lip. The septum hangs below the underside of the nose.
    const along=new V(0,-1,.11)
    const outside=new V((site==='lobe' ? .62 : .31)*sign,0,1)
    if(site==='helix')along.set(sign,-.11,.05)
    if(site==='lip')along.set(0,1,.78)
    if(site==='nostril')along.set(0,-1,.04)
    if(site==='septum'){
      along.set(0,-.37,.93)
      outside.set(1,0,0)
    }
    along.normalize()
    outside.projectOnPlane(along).normalize()
    const top=along.clone().negate()
    const basis=new THREE.Matrix4().makeBasis(outside,top,new V().crossVectors(outside,top))
    // The septum passes through the soft tissue above the nostril edge.
    const seat=site==='septum'?Math.min(.0016,.44*r):0
    const center=along.clone().multiplyScalar(r-seat)
    add('Metal',new THREE.TorusGeometry(r,wire,14,72).applyMatrix4(basis),center)
    if(gem){
      // Keep the gem face clear of the wire. A helix setting faces
      // outward along the ear rim, a septum setting toward the front.
      const q=new THREE.Quaternion()
      if(site==='septum')q.setFromAxisAngle(new V(1,0,0),-1.12)
      if(site==='helix')q.setFromAxisAngle(new V(0,1,0),.73*sign)
      // Mount on the front arc. At the very bottom the wire runs
      // through the front of a side-facing earring.
      const d=site==='septum'?1:site==='helix' ? .65 : .38
      const bead=center.clone().addScaledVector(along,r*d).addScaledVector(outside,r*Math.sqrt(1-d*d))
      const start=mount.children.length
      end(new V(0,0,wire*1.05),Math.min(.7*r,wire*2.28),true)
      for(const part of mount.children.slice(start)){
        part.position.applyQuaternion(q).add(bead)
        part.quaternion.copy(q)
      }
    }else{
      // The closure sleeve follows the ring rather than cutting across it.
      const arc=Math.min(.54,2.9*wire/r)
      const sleeve=new THREE.TorusGeometry(r,wire*1.26,14,12,arc)
        .rotateZ(-pi/2-arc/2).applyMatrix4(basis)
      add('Metal',sleeve,center)
    }
    return
  }
  // Curved bar with a polished ball at one end and a stone or second
  // ball at the other. The ends straddle the selected anchor.
  const ball=Math.min(.75*r,wire*2.65)
  const lower=ball*(site==='navel'?1.35:1.05)
  const a=new V(0,r,ball*.82+barHeight(mount,mesh,contact,site,r))
  const b=new V(0,-r,lower*(gem ? .58 : .82)+barHeight(mount,mesh,contact,site,-r))
  // At t=.5 the centreline sits below the anchor by at least a wire
  // radius. The middle of the curved bar passes beneath the skin.
  const mid=-.5*(a.z+b.z)-2*(wire+Math.min(.00165,r*.31))
  const bow=new THREE.QuadraticBezierCurve3(a,new V(0,0,mid),b)
  add('Post',new THREE.TubeGeometry(bow,28,wire,14,false))
  end(a,ball,false)
  end(b,lower,gem)
}
