import * as THREE from 'three'
import {mergeGeometries,mergeVertices,toCreasedNormals} from 'three/addons/utils/BufferGeometryUtils.js'

const V=THREE.Vector3,pi=Math.PI,mm=.001

// Sweep a round wire or a softly edged rectangular band around X. Roll
// the normals over the cut ends so the hinge picks up a narrow highlight.
function arc(r,width,depth,start,end,round=false){
  const corner=round?depth:depth*.27
  const bevel=corner*(round ? .32 : .83)
  const xyz=[],normals=[],ids=[],n=16
  const contour=Array.from({length:n},(_,i)=>{
    const quadrant=Math.floor(i/4)
    const a=round?2*pi*i/n:(quadrant+(i%4)/3)*pi/2
    const nx=Math.cos(a),ny=Math.sin(a)
    const x=(quadrant===1||quadrant===2?-1:1)*(width-corner)
    const y=(quadrant>=2?-1:1)*(depth-corner)
    return [x,y,nx,ny]
  })
  function row(angle,roll){
    const c=Math.cos(angle),s=Math.sin(angle),u=Math.cos(roll),v=Math.sin(roll)
    const radius=corner-bevel*(1-u),base=xyz.length/3
    for(const [i,[x,y,nx,ny]] of contour.entries()){
      const distance=r+y+ny*radius
      xyz.push(x+nx*radius,distance*c,distance*s)
      normals.push(nx*u,ny*u*c-v*s,ny*u*s+v*c)
      const a=base+i,b=base+(i+1)%n
      if(base)ids.push(a-n,b-n,a,b-n,b,a)
    }
  }
  const span=bevel/r,steps=Math.ceil((end-start)*12)
  for(let i=3;i>0;i--)row(start+span*(1-Math.sin(i*pi/6)),-i*pi/6)
  for(let i=0;i<=steps;i++)row(start+span+(end-start-2*span)*i/steps,0)
  for(let i=1;i<=3;i++)row(end-span*(1-Math.sin(i*pi/6)),i*pi/6)
  const last=xyz.length/3-n
  for(const [angle,direction] of [[start,-1],[end,1]]){
    const center=xyz.length/3,base=direction<0?0:last
    xyz.push(0,r*Math.cos(angle),r*Math.sin(angle))
    normals.push(0,-direction*Math.sin(angle),direction*Math.cos(angle))
    for(let i=0;i<n;i++){
      const a=base+i,b=base+(i+1)%n
      if(direction<0)ids.push(center,b,a)
      else ids.push(center,a,b)
    }
  }
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3))
  g.setAttribute('normal',new THREE.Float32BufferAttribute(normals,3))
  g.setIndex(ids)
  return g
}

// The jump ring runs through a real hole in the charm. Work in mm here
// so the weld and normal tolerances preserve the tiny bevels.
function pendant(parts,bottom,length){
  const unit=THREE.MathUtils.clamp(length/16,.55,1.25)
  const eye=bottom-.88*unit,link=1.42*unit
  parts.push(new THREE.TorusGeometry(.84*unit,.27*unit,10,28)
    .translate(0,eye,0).deleteAttribute('uv'))
  parts.push(new THREE.TorusGeometry(link,.25*unit,10,32)
    .rotateY(pi/2).translate(0,eye-link,0).deleteAttribute('uv'))
  const bevel=.13*unit,h=.08*length-bevel,w=.3*length-bevel
  const arm=-.34*length,hole=-1.18*unit,cut=.086*unit
  const shape=new THREE.Shape()
  shape.moveTo(-h+cut,-bevel)
  for(const sign of [1,-1]){
    const a=arm+h*sign,b=arm-h*sign
    const top=sign>0?-bevel:-length+bevel,end=sign>0?-length+bevel:-bevel
    shape.lineTo(sign*(h-cut),top)
    shape.lineTo(sign*h,top-sign*cut)
    shape.lineTo(sign*h,a)
    shape.lineTo(sign*(w-cut),a)
    shape.lineTo(sign*w,a-sign*cut)
    shape.lineTo(sign*w,b+sign*cut)
    shape.lineTo(sign*(w-cut),b)
    shape.lineTo(sign*h,b)
    shape.lineTo(sign*h,end+sign*cut)
    shape.lineTo(sign*(h-cut),end)
  }
  const bore=new THREE.Path()
  bore.absarc(0,hole,.61*unit+bevel,0,2*pi)
  shape.holes.push(bore)
  const depth=1.04*unit-2*bevel
  const charm=new THREE.ExtrudeGeometry(shape,{
    curveSegments:10,depth,bevelSize:bevel,bevelThickness:bevel,bevelSegments:3
  }).deleteAttribute('uv')
  // Keep both large faces optically flat. Averaging the bevel normals
  // across these triangles would stretch a highlight from hole to arm.
  const {position,normal}=toCreasedNormals(charm).attributes
  for(let i=0;i<position.count;i++){
    const z=position.getZ(i)
    if(z<-bevel+1e-5||z>depth+bevel-1e-5)normal.setXYZ(i,0,0,Math.sign(z))
  }
  parts.push(mergeVertices(charm).translate(0,eye-2*link-hole,-depth/2))
}

export function earHoops(style,r,wire,add,sign,site,drop=.016,normal){
  r/=mm
  wire/=mm
  const slim=style==='slim',rim=site==='helix'
  const width=slim?wire:Math.min(.38*r,2.35*wire)
  const start=rim ? .69 : 1,end=2*pi-(rim ? .91 : 1.32)
  const hinge=pi*1.21,gap=.046*wire/r
  const parts=[
    arc(r,width,wire,start,hinge-gap,slim),
    arc(r,width,wire,hinge+gap,end,slim),
    new THREE.CylinderGeometry(.46*wire,.46*wire,2*width+.11*wire,16)
      .rotateZ(pi/2).translate(0,r*Math.cos(hinge),r*Math.sin(hinge)).deleteAttribute('uv')
  ]
  if(style==='cross')pendant(parts,-r-wire,drop/mm)

  // In the skin tangent frame, undo the lobe normal's upward tilt. The
  // charm hangs vertically at zero rotation, including on mirrored ears.
  const ny=normal?.y??0
  const up=rim?new V(-sign,.11,0).normalize():new V(0,Math.sqrt(Math.max(0,1-ny*ny)),ny)
  const front=rim?new V(0,0,1):new V(0,-up.z,up.y).applyAxisAngle(up,-sign*.37)
  const basis=new THREE.Matrix4().makeBasis(new V().crossVectors(up,front),up,front)
  // The picked point is the front of the lobe. Seat the thin arc through
  // that point and set the wider band back around the ear.
  const inset=Math.min(.42*r,rim?2.6:3.4)
  const center=new V(0,-Math.sqrt(r*r-inset*inset),-inset)
  function placed(g){
    return g.translate(...center).scale(mm,mm,mm).applyMatrix4(basis)
  }
  const post=.63*wire
  add('Post',placed(arc(r,post,post,end-.22*wire/r,2*pi+start+.22*wire/r,true)))
  add('Metal',placed(mergeGeometries(parts)))
}
