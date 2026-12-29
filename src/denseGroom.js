import * as THREE from 'three'
import {createHairDye,isHair} from './strandColor.js'
import {lightUniforms} from './studioLighting.js'
import {setNodeVersion} from './nodeEdits.js'

export function groomKey(project){
 const {source,hair}=project
 if(source==='brandon'&&[1,2,3,4].includes(hair))return 'hair:studio-'+hair
 return typeof hair==='string'&&/^[a-f0-9]{16}$/.test(hair)?'hair:'+hair:null
}

// Each knot supplies the center, tangent, pigment, radius and light exposure.
// Project across the view ray so a fine fiber never turns edge-on.
const vertexShader=`
 uniform vec3 lowCorner;
 uniform vec3 extent;
 uniform float viewportHeight;
 uniform float motionScale;
 uniform vec3 strandMotion[8];
 uniform float strandContact;
 uniform bool hasHairDye;
 uniform vec3 hairDye;
 uniform vec3 keyDirection, fillDirection, rimDirection;
 uniform vec3 keyLight, fillLight, rimLight, skyLight, groundLight;
 uniform float fiberBase;
 uniform vec4 headShape;
 uniform float neckLift;
 uniform mat4 groomToHead;
 uniform mat3 headToGroom;
 uniform bool shapeHairline;
 uniform highp sampler2D rootOffsets;
 attribute vec2 strandArc;
 attribute vec4 flow;
 #ifdef FACE_FIBER
  attribute vec3 restPosition;
  attribute vec4 restFlow;
  uniform int visibleGuides;
  uniform int lipStart;
  uniform float lipWidthScale;
 #else
  uniform vec3 earAxis;
  attribute vec2 earBend;
 #endif
 attribute vec4 pigment;
 varying vec3 shadedFiber;
 void main(){
  #ifdef FACE_FIBER
   // Every vertex of each whisker has the same guide ID. Suppress it
   // in both the visible and shadow passes, with no geometry reload.
   int guide=int(strandArc.x)+((int(strandArc.y)>>10)<<16);
   if(guide>=visibleGuides){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
   }
  #endif
  vec3 center=lowCorner+position*extent;
  vec3 direction=flow.xyz;
  if(shapeHairline){
   ivec2 packedArc=ivec2(strandArc);
   float t=float(packedArc.y&1023)/1023.;
   if(t<1.){
    int id=packedArc.x+((packedArc.y>>10)<<16);
    int width=textureSize(rootOffsets,0).x;
    vec3 offset=texelFetch(rootOffsets,ivec2(id%width,id/width),0).xyz;
    center+=offset*(1.-smoothstep(0.,1.,t));
    // Differentiate the same falloff so ribbons and highlights bend together.
    direction-=offset*(6.*t*(1.-t)/.073);
   }
  }
  // The same head field as headOffsetAt(), in metres. Apply it *after*
  // the local hairline edit, to both shadow and beauty passes. Transform
  // the tangent with the field's derivative, without changing strand data.
  if(neckLift!=0.||any(notEqual(headShape,vec4(0.)))){
   // Lip motion is additive in rest space. Never scale that offset twice.
   #ifdef FACE_FIBER
    vec3 p=(groomToHead*vec4(lowCorner+restPosition*extent,1.)).xyz;
    vec3 d=mat3(groomToHead)*restFlow.xyz;
   #else
    vec3 p=(groomToHead*vec4(center,1.)).xyz;
    vec3 d=mat3(groomToHead)*direction;
   #endif
   vec2 widths=vec2(.056,.065);
   vec2 t=clamp((p.y-vec2(1.526,1.655))/widths,0.,1.);
   vec2 weights=t*t*(3.-2.*t);
   vec2 slopes=6.*t*(1.-t)*d.y/widths;
   vec3 factors=headShape.xyz;
   factors.x+=headShape.w*weights.y;
   vec3 q=p-vec3(0.,1.610,.012);
   vec3 delta=q*factors;
   vec3 gradient=d*factors;
   gradient.x+=q.x*headShape.w*slopes.y;
   center+=headToGroom*(delta*weights.x);
   direction+=headToGroom*(gradient*weights.x+delta*slopes.x);
   float w=clamp((p.y-1.501)/.048,0.,1.);
   center+=headToGroom*vec3(0.,neckLift*w*w*(3.-2.*w),0.);
   direction+=headToGroom*vec3(0.,neckLift*6.*w*(1.-w)*d.y/.048,0.);
  }
  #ifndef FACE_FIBER
   if(strandContact>=0.){
    float t=float(int(strandArc.y)&1023)/1023.;
    vec2 radial=center.xz-(lowCorner+.5*extent).xz;
    radial=length(radial)>.00001?normalize(radial):vec2(1.,0.);
    float sector=fract(atan(radial.y,radial.x)/6.2831853+1.)*8.;
    int k=int(floor(sector))%8;
    vec3 swing=mix(strandMotion[k],strandMotion[(k+1)%8],fract(sector));
    swing.xz-=radial*min(0.,dot(radial,swing.xz)+.001)*strandContact;
    center+=swing*t*t;
    direction+=swing*(2.*t/.073);
   }
   // Bend both sides of the ribbon after the hairline and head sculpt.
   // This shader also draws the shadow map.
   center+=earAxis*(earBend.x*.000002);
   direction+=earAxis*(earBend.y*.001);
  #endif
  vec4 eye=modelViewMatrix*vec4(center,1.);
  #ifdef GROOM_DEPTH
   vec3 look=vec3(0.,0.,1.);
  #else
   vec3 look=normalize(-eye.xyz);
  #endif
  vec3 axis=normalize(normalMatrix*direction);
  vec3 side=cross(look,axis);
  side=dot(side,side)<.000001?vec3(1.,0.,0.):normalize(side);
  float scale=length(modelViewMatrix[0].xyz);
  float pixelSize=2.*abs(eye.z)/(viewportHeight*projectionMatrix[1][1]);
  float microns=pigment.a*255.;
  #ifdef FACE_FIBER
   if(guide>=lipStart)microns*=lipWidthScale;
  #endif
  float radius=microns*.000001*scale;
  #ifdef GROOM_DEPTH
   // The shadow map uses one strand per six, widened to preserve coverage.
   float width=radius*5.5;
  #else
   // Taper the last few samples instead of drawing a constant-width wire.
   float minWidth=min(pixelSize*.175,.00029*scale)*smoothstep(0.,31.,microns);
   float width=max(radius*1.36,minWidth)*motionScale;
  #endif
  eye.xyz+=side*width*((gl_VertexID&1)==0?-1.:1.);
  gl_Position=projectionMatrix*eye;

  #ifndef GROOM_DEPTH
  // A fiber scatters less light when illuminated parallel to its tangent.
  // Combine this cylindrical response with clump orientation and the
  // decoder's density field for the light reaching each interior knot.
  #ifdef FACE_FIBER
   vec3 radial=center-vec3(-.005,1.573,.008);
   radial.y=min(0.,radial.y)*.72;
  #else
   vec3 radial=center-vec3(-.005,clamp(center.y,1.50,1.646),-.008);
   radial.y=max(radial.y,-.045);
  #endif
  vec3 normal=normalize(normalMatrix*(radial+vec3(0.,.0001,0.)));
  float keyN=max(dot(normal,keyDirection),0.);
  float fillN=max(dot(normal,fillDirection),0.);
  float rimN=max(dot(normal,rimDirection),0.);
  float grazing=1.-clamp(dot(normal,look),0.,1.);
  vec3 dots=vec3(dot(axis,keyDirection),dot(axis,fillDirection),dot(axis,rimDirection));
  vec3 diffuse=sqrt(max(vec3(.02),1.-dots*dots));
  vec3 ambient=mix(groundLight,skyLight,.5+.5*normal.y);
  vec3 light=ambient+keyLight*diffuse.x*(.09+.91*keyN)
             +fillLight*diffuse.y*fillN+rimLight*diffuse.z*(.56*rimN);
  float luma=dot(pigment.rgb,vec3(.2126,.7152,.0722));
  float variation=clamp(pow(luma/fiberBase,.50),.42,1.78);
  // Vary the cuticle tilt per guide. Hash its packed index, never the
  // screen position, so highlights don't crawl as the camera moves.
  float seed=fract(strandArc.x*.618034+floor(strandArc.y/1024.)*.317);
  float tilt=.067+seed*.067;
  float shifted=dot(axis,normalize(keyDirection+look))+tilt;
  float secondary=dot(axis,normalize(rimDirection+look))-.12;
  float sheen=exp(-19.*shifted*shifted)*(.12+.88*keyN);
  float edge=exp(-12.*secondary*secondary)*rimN*(.28+grazing);
  #ifdef FACE_FIBER
   vec3 base=hasHairDye?hairDye*clamp(pow(luma/.13,.4),.4,1.7):pigment.rgb;
   vec3 glint=.047*keyLight*sheen+.033*rimLight*edge;
   float exposure=.39+.87*flow.w;
  #else
   float shineLimit=mix(.095,.23,smoothstep(.25,.9,radius/pixelSize));
   vec3 base=hasHairDye?hairDye*variation:pigment.rgb*min(1.,shineLimit/max(luma,.001));
   // Broader secondary reflection takes on a little of the strand color.
   float back=dot(axis,normalize(keyDirection+look))-.20;
   float crown=smoothstep(.12,.86,normal.y);
   vec3 glint=keyLight*(.108*sheen+.064*exp(-11.*back*back)*keyN*sqrt(base))
             +rimLight*(.145*edge+(.029+.075*crown)*rimN*diffuse.z);
   float exposure=.12+1.37*flow.w;
  #endif
  shadedFiber=(base*light+glint*(.84+.32*seed))*exposure;
  #endif
 }`
const fragmentShader=`
 varying vec3 shadedFiber;
 void main(){
  gl_FragColor=vec4(shadedFiber,1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
 }`

// The same strand shader as nodes, for WebGPU. Keep it in step with the shader
// above, line for line. Two differences in form, not in result: the ribbon is
// moved in the mesh's own space, so three can draw the shadow pass from it,
// and a hidden whisker gets no width instead of a position off screen.
// `ear` is true for a chunk that carries the earBend attribute.
export function strandNodes({t,MeshBasicNodeMaterial},u,face,ear){
 const {vec2,vec3,vec4,float,select,dot,normalize,smoothstep,clamp,max,min,exp,sqrt,pow,fract,floor,mix}=t
 const shared=name=>t.uniform(u[name].value)
 const number=(name,type='float')=>t.reference('value',type,u[name])
 const low=shared('lowCorner'),extent=shared('extent')
 const strandArc=t.attribute('strandArc','uvec2')
 const arc=t.ivec2(strandArc),arcF=vec2(strandArc)
 const guide=arc.x.add(arc.y.shiftRight(10).shiftLeft(16))
 const along=float(arc.y.bitAnd(1023)).div(1023)
 const flow=t.attribute('flow','vec4'),pigment=t.attribute('pigment','vec4')
 const columns=m=>t.mat3(m.element(0).xyz,m.element(1).xyz,m.element(2).xyz)

 let center=low.add(t.positionGeometry.mul(extent)),direction=flow.xyz
 // Hairline edit: one offset per strand, fading out along it.
 const empty=new THREE.DataTexture(new Float32Array(4),1,1,THREE.RGBAFormat,THREE.FloatType)
 empty.needsUpdate=true
 const offsets=t.texture(empty).onRenderUpdate((frame,self)=>{self.value=u.rootOffsets.value??empty})
 const columnsWide=t.textureSize(offsets).x
 const offset=offsets.load(t.ivec2(guide.mod(columnsWide),guide.div(columnsWide))).xyz
 const shaped=number('shapeHairline','bool').and(along.lessThan(1))
 center=center.add(select(shaped,offset.mul(float(1).sub(smoothstep(0,1,along))),vec3(0)))
 direction=direction.sub(select(shaped,offset.mul(along.mul(6).mul(float(1).sub(along)).div(.073)),vec3(0)))

 // Head sculpt field. With no sculpt every term is zero, so it is not skipped.
 const groomToHead=shared('groomToHead'),headToGroom=shared('headToGroom')
 const headShape=shared('headShape'),neckLift=number('neckLift')
 const p=groomToHead.mul(vec4(face?low.add(t.attribute('restPosition','vec3').mul(extent)):center,1)).xyz
 const d=columns(groomToHead).mul(face?t.attribute('restFlow','vec4').xyz:direction)
 const widths=vec2(.056,.065)
 const reach=clamp(p.y.sub(vec2(1.526,1.655)).div(widths),0,1)
 const weights=reach.mul(reach).mul(float(3).sub(reach.mul(2)))
 const slopes=reach.mul(6).mul(float(1).sub(reach)).mul(d.y).div(widths)
 const factors=vec3(headShape.x.add(headShape.w.mul(weights.y)),headShape.y,headShape.z)
 const q=p.sub(vec3(0,1.610,.012))
 const delta=q.mul(factors)
 const gradient=d.mul(factors).add(vec3(q.x.mul(headShape.w).mul(slopes.y),0,0))
 const w=clamp(p.y.sub(1.501).div(.048),0,1)
 center=center.add(headToGroom.mul(delta.mul(weights.x)))
  .add(headToGroom.mul(vec3(0,neckLift.mul(w).mul(w).mul(float(3).sub(w.mul(2))),0)))
 direction=direction.add(headToGroom.mul(gradient.mul(weights.x).add(delta.mul(slopes.x))))
  .add(headToGroom.mul(vec3(0,neckLift.mul(6).mul(w).mul(float(1).sub(w)).mul(d.y).div(.048),0)))

 if(!face){
  // Swing while the camera or body moves, in eight sectors around the head.
  const contact=number('strandContact'),motion=t.uniformArray(u.strandMotion.value)
  const out=center.xz.sub(low.add(extent.mul(.5)).xz),far=out.length()
  const radial=select(far.greaterThan(.00001),out.div(max(far,.00001)),vec2(1,0))
  const sector=fract(t.atan(radial.y,radial.x).div(6.2831853).add(1)).mul(8)
  const k=t.int(floor(sector)).mod(8)
  const free=mix(motion.element(k),motion.element(k.add(1).mod(8)),fract(sector))
  const held=radial.mul(min(0,dot(radial,free.xz).add(.001))).mul(contact)
  const swing=vec3(free.x.sub(held.x),free.y,free.z.sub(held.y))
  const moving=contact.greaterThanEqual(0)
  center=center.add(select(moving,swing.mul(along).mul(along),vec3(0)))
  direction=direction.add(select(moving,swing.mul(along.mul(2).div(.073)),vec3(0)))
  if(ear){
   const earAxis=shared('earAxis'),earBend=vec2(t.attribute('earBend','ivec2'))
   center=center.add(earAxis.mul(earBend.x.mul(.000002)))
   direction=direction.add(earAxis.mul(earBend.y.mul(.001)))
  }
 }

 const view=t.modelViewMatrix,turn=columns(view)
 const eye=view.mul(vec4(center,1)).xyz
 const axis=normalize(turn.mul(direction))
 const scale=view.element(0).xyz.length()
 const pixelSize=eye.z.abs().mul(2).div(number('viewportHeight').mul(t.cameraProjectionMatrix.element(1).element(1)))
 let microns=pigment.a.mul(255)
 if(face)microns=microns.mul(select(guide.greaterThanEqual(number('lipStart','int')),number('lipWidthScale'),1))
 const radius=microns.mul(.000001).mul(scale)
 const flip=select(t.vertexIndex.bitAnd(1).equal(0),-1,1)
 // The ribbon faces `look`. The offset is turned back into the mesh's space.
 function ribbon(look,width){
  const across=t.cross(look,axis)
  const side=select(dot(across,across).lessThan(.000001),vec3(1,0,0),normalize(across))
  if(face)width=select(guide.greaterThanEqual(number('visibleGuides','int')),0,width)
  return center.add(t.transpose(turn).mul(side.mul(width).mul(flip)).div(scale.mul(scale)))
 }
 const look=normalize(eye.negate())
 const minWidth=min(pixelSize.mul(.175),scale.mul(.00029)).mul(smoothstep(0,31,microns))
 const material=new MeshBasicNodeMaterial({side:THREE.DoubleSide,fog:false})
 material.positionNode=ribbon(look,max(radius.mul(1.36),minWidth).mul(number('motionScale')))
 // The shadow map uses one strand per six, widened to preserve coverage.
 material.castShadowPositionNode=ribbon(vec3(0,0,1),radius.mul(5.5))

 const light=name=>shared(name)
 const from=face?center.sub(vec3(-.005,1.573,.008)):center.sub(vec3(-.005,clamp(center.y,1.50,1.646),-.008))
 const outward=vec3(from.x,face?min(0,from.y).mul(.72):max(from.y,-.045),from.z)
 const normal=normalize(turn.mul(outward.add(vec3(0,.0001,0))))
 const keyN=max(dot(normal,light('keyDirection')),0)
 const fillN=max(dot(normal,light('fillDirection')),0)
 const rimN=max(dot(normal,light('rimDirection')),0)
 const grazing=float(1).sub(clamp(dot(normal,look),0,1))
 const dots=vec3(dot(axis,light('keyDirection')),dot(axis,light('fillDirection')),dot(axis,light('rimDirection')))
 const diffuse=sqrt(max(vec3(.02),float(1).sub(dots.mul(dots))))
 const ambient=mix(light('groundLight'),light('skyLight'),normal.y.mul(.5).add(.5))
 const lit=ambient.add(light('keyLight').mul(diffuse.x).mul(keyN.mul(.91).add(.09)))
  .add(light('fillLight').mul(diffuse.y).mul(fillN)).add(light('rimLight').mul(diffuse.z).mul(rimN.mul(.56)))
 const luma=dot(pigment.rgb,vec3(.2126,.7152,.0722))
 const variation=clamp(pow(luma.div(number('fiberBase')),.50),.42,1.78)
 const seed=fract(arcF.x.mul(.618034).add(floor(arcF.y.div(1024)).mul(.317)))
 const tilt=seed.mul(.067).add(.067)
 const shifted=dot(axis,normalize(light('keyDirection').add(look))).add(tilt)
 const secondary=dot(axis,normalize(light('rimDirection').add(look))).sub(.12)
 const sheen=exp(shifted.mul(shifted).mul(-19)).mul(keyN.mul(.88).add(.12))
 const edge=exp(secondary.mul(secondary).mul(-12)).mul(rimN).mul(grazing.add(.28))
 const dyed=number('hasHairDye','bool'),dye=shared('hairDye')
 let base,glint,exposure
 if(face){
  base=select(dyed,dye.mul(clamp(pow(luma.div(.13),.4),.4,1.7)),pigment.rgb)
  glint=light('keyLight').mul(sheen).mul(.047).add(light('rimLight').mul(edge).mul(.033))
  exposure=flow.w.mul(.87).add(.39)
 }else{
  const shineLimit=mix(.095,.23,smoothstep(.25,.9,radius.div(pixelSize)))
  base=select(dyed,dye.mul(variation),pigment.rgb.mul(min(1,shineLimit.div(max(luma,.001)))))
  const back=dot(axis,normalize(light('keyDirection').add(look))).sub(.20)
  const crown=smoothstep(.12,.86,normal.y)
  glint=light('keyLight').mul(sheen.mul(.108).add(sqrt(base).mul(exp(back.mul(back).mul(-11)).mul(keyN).mul(.064))))
   .add(light('rimLight').mul(edge.mul(.145).add(crown.mul(.075).add(.029).mul(rimN).mul(diffuse.z))))
  exposure=flow.w.mul(1.37).add(.12)
 }
 material.colorNode=t.varying(base.mul(lit).add(glint.mul(seed.mul(.32).add(.84))).mul(exposure))
 material.addEventListener('dispose',()=>empty.dispose())
 return material
}

export function makeGroom(key,data,dye,lights=lightUniforms()){
 const group=new THREE.Group()
 const low=new THREE.Vector3(...data.low),extent=new THREE.Vector3(...data.size)
 const bounds=new THREE.Box3(low.clone(),low.clone().add(extent)).expandByScalar(.002)
 const uniforms={
  ...lights,
  strandMotion:{value:Array.from({length:8},()=>new THREE.Vector3())},strandContact:{value:-1},
  lowCorner:{value:low},extent:{value:extent},viewportHeight:{value:720},motionScale:{value:1},
  hasHairDye:dye.hasHairDye,hairDye:dye.hairDye,
  shapeHairline:{value:false},rootOffsets:{value:null},
  headShape:{value:new THREE.Vector4(0,0,0,0)},neckLift:{value:0},
  earAxis:{value:new THREE.Vector3()},
  visibleGuides:{value:data.strands},
  lipStart:{value:data.strands},lipWidthScale:{value:1},
  groomToHead:{value:new THREE.Matrix4()},headToGroom:{value:new THREE.Matrix3()},
  fiberBase:{value:key==='hair:studio-4'?.013:.038}
 }
 const defines=key==='BeardFibers'?{FACE_FIBER:1}:{}
 const material=new THREE.ShaderMaterial({uniforms,defines,vertexShader,fragmentShader,side:THREE.DoubleSide})
 const depth=new THREE.ShaderMaterial({
  uniforms,vertexShader,defines:{...defines,GROOM_DEPTH:1},side:THREE.DoubleSide,
  fragmentShader:'void main(){gl_FragColor=vec4(1.);}'
 })
 setNodeVersion(material,{variant:mesh=>mesh.geometry.attributes.earBend?'ear':'',
  build:(kit,mesh)=>strandNodes(kit,uniforms,!!defines.FACE_FIBER,!!mesh.geometry.attributes.earBend)})
 // Only chunks with affected strands need the additional attribute.
 material.defaultAttributeValues.earBend=depth.defaultAttributeValues.earBend=[0,0]
 group.name=key
 group.userData={roots:data.roots,strands:data.strands,points:data.points}
 const size=new THREE.Vector2()
 for(const batch of data.chunks){
  const geometry=new THREE.BufferGeometry()
  geometry.setAttribute('position',new THREE.BufferAttribute(batch.positions,3,true))
  geometry.setAttribute('flow',new THREE.BufferAttribute(batch.vectors,4,true))
  if(defines.FACE_FIBER){
   geometry.setAttribute('restPosition',geometry.attributes.position)
   geometry.setAttribute('restFlow',geometry.attributes.flow.clone())
  }
  geometry.setAttribute('pigment',new THREE.BufferAttribute(batch.colors,4,true))
  geometry.setAttribute('strandArc',new THREE.BufferAttribute(batch.bindings,2))
  geometry.setIndex(new THREE.BufferAttribute(batch.indices,1))
  geometry.boundingBox=bounds
  geometry.boundingSphere=bounds.getBoundingSphere(new THREE.Sphere())
  const mesh=new THREE.Mesh(geometry,material)
  mesh.userData.motion=batch.motion
  mesh.customDepthMaterial=depth
  let normalCount
  mesh.onBeforeShadow=()=>{
   normalCount=geometry.drawRange.count
   geometry.setDrawRange(0,batch.motion)
  }
  mesh.onAfterShadow=()=>geometry.setDrawRange(0,normalCount)
  mesh.renderOrder=2
  mesh.onBeforeRender=renderer=>{uniforms.viewportHeight.value=renderer.getDrawingBufferSize(size).y}
  group.add(mesh)
 }
 // The worker's vertex buffers never change. Upload just one vector per
 // strand when editing, and bypass the texture entirely at the default.
 group.userData.setHairline=(computeOffsets,params,surface)=>{
  if(!computeOffsets){
   uniforms.shapeHairline.value=false
   return null
  }
  if(!uniforms.rootOffsets.value){
   const width=Math.min(2048,data.strands),height=Math.ceil(data.strands/width)
   const offsets=new Float32Array(width*height*4)
   uniforms.rootOffsets.value=new THREE.DataTexture(offsets,width,height,THREE.RGBAFormat,THREE.FloatType)
  }
  const texture=uniforms.rootOffsets.value
  const offsets=texture.image.data
  computeOffsets(data.roots,params,surface,offsets)
  texture.needsUpdate=true
  uniforms.shapeHairline.value=true
  return offsets
 }
 material.addEventListener('dispose',()=>{
  uniforms.rootOffsets.value?.dispose()
  depth.dispose()
 })
 // A view of one character thins only a very dense groom. A scene of
 // several characters passes `always`, since their strands add up.
 group.userData.drag=(enabled,always=false)=>{
  if(!always&&group.userData.points<1200000)return
  uniforms.motionScale.value=enabled?2.35:1
  for(const mesh of group.children)
   mesh.geometry.setDrawRange(0,enabled?mesh.userData.motion:Infinity)
 }
 return group
}

function unpack(data,signal,drape,key){
 return new Promise((resolve,reject)=>{
  signal.throwIfAborted()
  const worker=new Worker(new URL('./denseWorker.js',import.meta.url),{type:'module'})
  function finish(){
   worker.terminate()
   signal.removeEventListener('abort',stop)
  }
  function stop(){finish();reject(signal.reason)}
  signal.addEventListener('abort',stop,{once:true})
  worker.onmessage=({data})=>{
   finish()
   if(data.error)reject(new Error(data.error))
   else resolve(data.model)
  }
  worker.onerror=()=>{finish();reject(new Error('The strand decoder could not start.'))}
  worker.postMessage({buffer:data,drape,key},[data])
 })
}
let poses
async function loadDrape(pose){
 if(!pose)return null
 poses??=fetch('/studio/poses.json').then(r=>{
  if(!r.ok)throw Error('Missing body alignment data.')
  return r.json()
 }).catch(e=>{poses=null;throw e})
 const record=(await poses)[pose]
 if(!record?.drape)throw Error('Missing hair attachment for this pose.')
 return record.drape
}
export async function loadBeard(style,signal,lights,matched=false,dye=createHairDye()){
 const file=style==='full'?'beard':'beard-'+style
 const result=await fetch('/studio/'+(matched?'photo-lips/':'')+file+'.hair',{signal})
 if(!result.ok)throw Error('Missing facial fiber data.')
 const geometry=await unpack(await result.arrayBuffer(),signal,null,'beard')
 signal.throwIfAborted()
 // Independent of hair dye, hairline editing, and the Bald quick pick.
 return makeGroom('BeardFibers',geometry,dye,lights)
}
export async function loadGroom(key,signal,dye,lights,pose){
 if(!isHair(key))throw new Error('Invalid hairstyle.')
 const result=await fetch('/hair/dense/'+key.slice(5)+'.hair',{signal})
 if(!result.ok)throw new Error('Could not open the full strand data.')
 const [buffer,drape]=await Promise.all([result.arrayBuffer(),loadDrape(pose)])
 const geometry=await unpack(buffer,signal,drape,key.slice(5))
 signal.throwIfAborted()
 return makeGroom(key,geometry,dye,lights)
}
