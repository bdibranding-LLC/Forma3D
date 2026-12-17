import * as THREE from 'three'
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js'

// Cross sections run from the back to the face, in units of half the
// stud width. Split the strips at each bevel to keep the table perfectly
// flat while letting the highlight travel smoothly around the perimeter.
function setting(profile,segments=48,square=false){
  const xyz=[],normals=[],ids=[]
  const outline=Array.from({length:segments},(_,i)=>{
    if(!square){
      const t=2*Math.PI*i/segments,x=Math.cos(t),y=Math.sin(t)
      return [x,y,x,y]
    }
    const n=segments/4,corner=Math.floor(i/n)
    const a=(corner+(i%n)/(n-1))*Math.PI/2
    const x=Math.cos(a),y=Math.sin(a)
    const cx=corner===0||corner===3 ? .88 : -.88
    const cy=corner<2 ? .88 : -.88
    return [cx+.12*x,cy+.12*y,x,y]
  })
  function cap([r,z],front){
    const start=xyz.length/3
    xyz.push(0,0,z)
    normals.push(0,0,front?1:-1)
    outline.forEach(([x,y],i)=>{
      xyz.push(x*r,y*r,z)
      normals.push(0,0,front?1:-1)
      const a=start+1+i,b=start+1+(i+1)%segments
      if(front)ids.push(start,a,b)
      else ids.push(start,b,a)
    })
  }
  cap(profile[0],false)
  for(let i=1;i<profile.length;i++){
    const [r,z]=profile[i-1],[s,h]=profile[i],start=xyz.length/3
    outline.forEach(([x,y,nx,ny],j)=>{
      xyz.push(r*x,r*y,z,s*x,s*y,h)
      const normal=new THREE.Vector3(nx*(h-z),ny*(h-z),(r-s)*(x*nx+y*ny)).normalize()
      normals.push(...normal,...normal)
      const a=start+2*j,b=start+2*((j+1)%segments)
      ids.push(a,b,a+1,b,b+1,a+1)
    })
  }
  cap(profile.at(-1),true)
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3))
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
  g.setIndex(ids)
  return g
}

// Square table, split star facets and a pointed pavilion. Each facet
// has its own normal, including when transferred to Blender.
function princess(){
  const xyz=[]
  for(let i=0;i<4;i++){
    const point=(x,y,z)=>[[x,y,z],[-y,x,z],[-x,-y,z],[y,-x,z]][i]
    const a=point(1,-1,0),b=point(1,-.31,0),c=point(1,.31,0),d=point(1,1,0)
    const p=point(.58,-.58,.41),q=point(.58,.58,.41),h=point(.74,0,.35)
    const tip=[0,0,-.62]
    xyz.push(...a,...b,...p, ...p,...b,...h, ...b,...c,...h, ...c,...q,...h,
      ...c,...d,...q, ...p,...h,...q, ...p,...q,0,0,.41,
      ...b,...a,...tip, ...c,...b,...tip, ...d,...c,...tip)
  }
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3))
  g.computeVertexNormals()
  return g
}

// The rear parts share an axis with the through-post. Its positive depth
// starts at the mount and points toward the back of the lobe.
function clasp(style,r,wire,add,{direction,depth,radius}){
  const d=Math.min(wire,.84*radius)
  // Keep the rear disc low enough to clear the sideburns. Its seating
  // surface stays fixed and the through-post ends inside the back.
  const flat=style==='disc'||style==='bezel'
  const thickness=Math.min(flat ? .0009 : .00136,.68*radius)
  const axis=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,-1),direction)
  const align=g=>g.rotateY(Math.PI).applyQuaternion(axis)
  const post=setting([[d,-.2*r],[d,depth+.5*thickness]],24)
  add('Post',align(post))

  const pieces=[]
  if(flat){
    // Beveled flat back with a shallow machined groove around the edge.
    pieces.push(setting([[.88,0],[.965,.052],[1,.15],[1,.62],[.964,.68],
      [.964,.744],[1,.795],[1,.87],[.975,.95],[.92,1]],40))
  }else{
    // Two rolled wings grip the central sleeve. Larger gauges leave only
    // enough space for the sleeve and its flared pressure plate.
    const sleeve=Math.max(.316,d/radius+.075)
    const lip=Math.max(.55,sleeve+.075)
    pieces.push(setting([[lip-.09,0],[lip,.062],[lip,.17],[sleeve,.26],
      [sleeve,.83],[sleeve-.04,.9]],32))
    if(sleeve<.65){
      for(const side of [-1,1]){
        const loop=new THREE.TorusGeometry(.318,.078,20,28)
        pieces.push(loop.deleteAttribute('uv').scale(1,1.16,4.5).translate(side*.596,0,.46))
      }
    }
  }
  const back=mergeGeometries(pieces).scale(radius,radius,thickness)
  add('Back',align(back),direction.clone().multiplyScalar(depth))
}

export function earStuds(style,r,wire,add,pin,brilliant,back,rim=false){
  const metal=[],gems=[]
  // Keep the point relative to each stone's own girdle for the light
  // reflected back through its table, including all nine pavé stones.
  function cut(shape,radius){
    shape.setAttribute('gemPoint',shape.attributes.position.clone())
    return shape.scale(radius,radius,radius)
  }
  const postRadius=Math.min(wire,.58*r)
  // The upper rim curves back under the setting. Allow for its raised
  // edge without moving the skin anchor or reducing the post depth.
  const seat=rim ? .00028 : 0
  if(back)clasp(style,r,postRadius,add,back)
  else pin(postRadius,-.0017,.23*r+seat)
  if(style==='disc'||style==='bezel'){
    const body=[[.63,.085],[.94,.14],[.985,.18],[1,.22],[1,.58],[.986,.62],[.95,.64]]
    if(style==='bezel'){
      body.push([.52,.64],[.48,.667],[.449,.655],[.427,.598],[.4,.5])
      gems.push(cut(brilliant(1),.455).translate(0,0,.643))
    }
    metal.push(setting(body))
  }else if(style==='pave'){
    // The recess leaves a narrow polished rim around nine independent stones.
    metal.push(setting([[.55,.085],[.91,.16],[.97,.22],[.97,.61],[.94,.662],
      [.85,.662],[.812,.626],[.812,.513]],24,true))
    for(const x of [-.54,0,.54])for(const y of [-.54,0,.54]){
      gems.push(cut(brilliant(1),.26).translate(x,y,.607))
    }
    for(const x of [-1,1])for(const y of [-1,1]){
      metal.push(setting([[.072,.18],[.086,.232],[.086,.647],[.067,.707],[.04,.719]],12)
        .translate(x*.914,y*.914,0))
      metal.push(setting([[.11,.485],[.118,.567],[.081,.626],[.045,.642]],12)
        .translate(x*.27,y*.27,0))
    }
  }else{
    const square=style==='princess'
    const corner=square ? .892 : .65
    metal.push(setting([[.49,.085],[.63,.15],[.953,.382],[.953,.463],[.91,.493],
      [.837,.493],[.724,.362],[.6,.305]],square?24:40,square))
    // Four bright claws overlap just the outer corners of the crown.
    for(const x of [-1,1])for(const y of [-1,1]){
      metal.push(setting([[.083,.39],[.108,.46],[.108,.875],[.094,.956],[.053,.997]],16)
        .translate(x*corner,y*corner,0))
    }
    const stone=square?cut(princess(),.924):cut(brilliant(1),1)
    gems.push(stone.translate(0,0,.84))
  }
  add('Metal',mergeGeometries(metal).scale(r,r,r).translate(0,0,seat))
  if(gems.length)add('Stone',mergeGeometries(gems).scale(r,r,r).translate(0,0,seat))
}
