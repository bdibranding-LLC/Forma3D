import * as THREE from 'three'
import {createHairDye,isHair} from './strandColor.js'
import {lightUniforms} from './studioLighting.js'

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
 group.userData.drag=enabled=>{
  if(group.userData.points<1200000)return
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
