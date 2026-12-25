import test from 'node:test'
import assert from 'node:assert/strict'
import {bodyModel} from '../src/bodyModel.js'
import {localEyes} from '../src/eyeMotion.js'

// Sample the generated mesh in the same millimetre space as the face rig.
// This also catches discrepancies between the sculpt and separate features.
function landmarks(model,height){
 const mm=1780/height
 const positions=name=>model.getObjectByName(name).geometry.attributes.position
 const face=positions('Head sculpt')
 function depth(x,y){
  let best=Infinity,z
  for(let i=0;i<face.count;i++){
   if(face.getZ(i)*mm<55)continue
   const d=(face.getX(i)*mm-x)**2+(face.getY(i)*mm-y)**2
   if(d<best){best=d;z=face.getZ(i)*mm}
  }
  assert.ok(best<2)
  return z
 }
 // Project the side of the head as seen from the 33° review camera.
 // Use skin only so the ear and the hair cannot hide a pinched cheek.
 function contour(sign,y,angle=33*Math.PI/180){
  let edge=-Infinity
  for(let i=0;i<face.count;i++){
   if(Math.abs(face.getY(i)*mm-y)>.6)continue
   edge=Math.max(edge,mm*(sign*face.getX(i)*Math.cos(angle)+face.getZ(i)*Math.sin(angle)))
  }
  assert.ok(Number.isFinite(edge))
  return edge
 }
 return {positions,depth,contour,mm}
}

test('Portrait jaw tapers below the arch and each skull has its own forehead slope',()=>{
 const jaw={},forehead={}
 for(const head of ['oval','round','square','tapered']){
  const {contour,depth}=landmarks(bodyModel({detail:'portrait',head,hair:'bald',height:1.78}),1.78)
  const width=y=>contour(1,y,0)+contour(-1,y,0)
  const chin=width(1565),angle=width(1584),ramus=width(1607),arch=width(1645)
  // Avoid the flared square jaw and the pinched lower third on tapered faces.
  assert.ok(chin<angle&&angle<ramus&&ramus<arch,head+' jaw contour')
  assert.ok(angle/arch>.69&&angle/arch<.84,head+' jaw to cheekbone ratio')
  jaw[head]=angle
  forehead[head]=depth(0,1682)-depth(0,1737)
 }
 assert.ok(jaw.tapered<jaw.oval&&jaw.oval<jaw.round&&jaw.round<jaw.square)
 assert.ok(forehead.round<forehead.tapered&&forehead.tapered<forehead.oval&&forehead.oval<forehead.square)
})

test('Portrait keeps a rounded nasal tip, recessed nares and a chin pad below the lip fold',()=>{
 for(const [head,height] of [['oval',1.78],['tapered',1.5],['round',2.1],['square',1.93]]){
  const {positions,depth,contour,mm}=landmarks(bodyModel({detail:'portrait',head,hair:'bald',height}),height)
  const tip=depth(0,1626)
  // Profile distances in reference mm. Check the sculpted socket behind
  // the separate eyeball, the nasal projection and the lower face planes.
  const projection=tip-depth(0,1594)
  assert.ok(projection>15&&projection<19,head+' nasal profile')
  const socket=depth(32,1676)-depth(32,1660)
  assert.ok(socket>12&&socket<17,head+' orbital depth')
  assert.ok(depth(47,1640)>depth(47,1594)+3,head+' cheekbone')
  assert.ok(depth(0,1565)-depth(0,1579)>5,head+' labiomental fold')
  for(const sign of [-1,1]){
   const [jaw,hollow,cheek,arch]=[1592,1608,1624,1640].map(y=>contour(sign,y))
   assert.ok(arch>hollow,head+' cheek projects above the hollow')
   assert.ok(Math.abs(hollow-(jaw+cheek)/2)<(head==='round'?.5:1),head+' smooth cheek to jaw')
   const wing=depth(sign*13,1621),nostril=depth(sign*8.8,1617.5)
   assert.ok(tip-wing>3&&tip-wing<10)
   assert.ok(wing-nostril>4&&wing-depth(sign*19,1621)>6)
   assert.ok(depth(sign*4,1626)>tip-4)
  }
  const upper=positions('Upper lip'),lower=positions('Lower lip')
  for(let i=0;i<=60;i++){
   assert.equal(upper.getZ(i),lower.getZ(i))
   assert.equal(upper.getY(i),lower.getY(i))
  }
  const crest=4*61+30
  assert.ok((upper.getZ(crest)-upper.getZ(30))*mm>1)
  assert.ok((lower.getZ(crest)-lower.getZ(0))*mm>6)
 }
})

test('corneas project past the tear ducts and both lids make contact in depth through a blink',()=>{
 for(const [head,height] of [['round',1.5],['tapered',2.1]]){
  const {positions,mm}=landmarks(bodyModel({detail:'portrait',head,hair:'bald',height}),height)
  for(const side of ['Left','Right']){
   const eye=positions(side+' eye'),center=73*11+36
   assert.ok((eye.getZ(center)-eye.getZ(center-36))*mm>1.5)
   assert.ok((eye.getZ(center)-eye.getZ(center+36))*mm>8)
   const upper=positions(side+' upper eyelid'),lower=positions(side+' lower eyelid')
   function closedDepth(p,i){
    let depth
    localEyes((name,dx,dy,dz)=>{
     if(name==='eyeBlink'+side)depth=p.getZ(i)*mm+dz
    },'Skin',p.getX(i)*mm,p.getY(i)*mm,true,'cornea-v3')
    return depth
   }
   for(let i=0;i<=36;i++){
    const gap=Math.abs(closedDepth(upper,i)-closedDepth(lower,i))
    assert.ok(gap<.001,head+' '+side+' eyelid depth gap at column '+i)
   }
  }
 }
})
