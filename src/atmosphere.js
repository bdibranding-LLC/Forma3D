import * as T from 'three'
import {atmosphereAt} from './atmosphereSettings.js'
import {setNodeVersion} from './nodeEdits.js'

// No simulation clock or random-number state is shared across frames.
// The cloud field and precipitation are sampled at absolute scene time.
const skyVertex=`
varying vec3 ray;
void main(){
 ray=position;
 vec4 p=projectionMatrix*mat4(mat3(viewMatrix))*vec4(position,1.);
 gl_Position=p.xyww;
}`
const skyFragment=`
varying vec3 ray;
uniform float clock,coverage;
uniform vec3 sun,zenith,horizon,disk;
float hash(vec2 p){
 vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
 q+=dot(q,q.yzx+33.33);
 return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
 vec2 f=fract(p),i=floor(p);
 f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1.,0.)),f.x),mix(hash(i+vec2(0.,1.)),hash(i+1.),f.x),f.y);
}
void main(){
 vec3 n=normalize(ray);
 float h=max(0.,n.y),halo=max(0.,dot(n,sun));
 vec3 c=mix(horizon,zenith,sqrt(h));
 c+=disk*(.48*pow(halo,12.)+1.8*pow(halo,140.)+6.*smoothstep(.99958,.9998,halo));
 if(h>.004&&coverage>.0){
  vec2 uv=n.xz/(h+.09)*2.1+vec2(clock*.08,clock*.023);
  float f=.55*noise(uv)+.27*noise(2.13*uv)+.13*noise(4.12*uv)+.05*noise(9.*uv);
  float a=smoothstep(.94-.84*coverage,1.12-.84*coverage,f)*smoothstep(.0,.16,h);
  c=mix(c,mix(zenith,horizon,.79)*(.83+.6*f),a);
 }
 gl_FragColor=vec4(c,1.);
 #include <tonemapping_fragment>
 #include <colorspace_fragment>
}`
// The same sky as nodes, for WebGPU. Keep the numbers in step with the shader above.
function skyNodes({t,MeshBasicNodeMaterial},u){
 const {vec2,vec3,float,dot,fract,floor,mix,max,smoothstep}=t
 const number=name=>t.reference('value','float',u[name]),shared=name=>t.uniform(u[name].value)
 const hash=p=>{
  const q0=fract(vec3(p.x,p.y,p.x).mul(vec3(.1031,.103,.0973)))
  const q=q0.add(dot(q0,q0.yzx.add(33.33)))
  return fract(q.x.add(q.y).mul(q.z))
 }
 const noise=p=>{
  const i=floor(p),f0=fract(p),f=f0.mul(f0).mul(float(3).sub(f0.mul(2)))
  return mix(mix(hash(i),hash(i.add(vec2(1,0))),f.x),mix(hash(i.add(vec2(0,1))),hash(i.add(1)),f.x),f.y)
 }
 const material=new MeshBasicNodeMaterial({side:T.BackSide,depthWrite:false,depthTest:true,fog:false})
 // The sphere turns with the camera but never moves, and sits at the far plane.
 const view=t.cameraViewMatrix
 const turned=t.mat3(view.element(0).xyz,view.element(1).xyz,view.element(2).xyz).mul(t.positionLocal)
 const clip=t.cameraProjectionMatrix.mul(t.vec4(turned,1))
 material.vertexNode=t.vec4(clip.x,clip.y,clip.w,clip.w)
 const n=t.varying(t.positionLocal).normalize()
 const sun=shared('sun'),zenith=shared('zenith'),horizon=shared('horizon'),disk=shared('disk')
 const clock=number('clock'),coverage=number('coverage')
 const h=max(0,n.y),halo=max(0,dot(n,sun))
 const clear=mix(horizon,zenith,h.sqrt()).add(disk.mul(
  halo.pow(12).mul(.48).add(halo.pow(140).mul(1.8)).add(smoothstep(.99958,.9998,halo).mul(6))))
 const uv=n.xz.div(h.add(.09)).mul(2.1).add(vec2(clock.mul(.08),clock.mul(.023)))
 const f=noise(uv).mul(.55).add(noise(uv.mul(2.13)).mul(.27)).add(noise(uv.mul(4.12)).mul(.13)).add(noise(uv.mul(9)).mul(.05))
 const lift=coverage.mul(.84)
 const cloudy=h.greaterThan(.004).and(coverage.greaterThan(0))
 const a=t.select(cloudy,smoothstep(float(.94).sub(lift),float(1.12).sub(lift),f).mul(smoothstep(0,.16,h)),0)
 material.colorNode=mix(clear,mix(zenith,horizon,.79).mul(f.mul(.6).add(.83)),a)
 return material
}
function precipitation(){
 let seed=624
 const random=()=>((seed=Math.imul(1664525,seed)+1013904223)>>>0)/4294967296
 const points=new Float32Array(3600*6)
 const origins=Array.from({length:3600},()=>[random(),random(),random()])
 const geom=new T.BufferGeometry()
 geom.setAttribute('position',new T.BufferAttribute(points,3))
 const group=new T.Group()
 const snow=new T.Points(geom,new T.PointsMaterial({size:.028,color:0xf3f9ff,transparent:true,opacity:.84,depthWrite:false}))
 const rain=new T.LineSegments(geom,new T.LineBasicMaterial({color:0xb1cef4,transparent:true,opacity:.38,depthWrite:false}))
 snow.frustumCulled=rain.frustumCulled=false
 group.add(rain,snow)
 const wrap=v=>v-Math.floor(v)
 function update(p,t,camera){
  const wet=p.weather==='rain'
  group.visible=p.weather!=='clear'&&p.amount>0
  if(!group.visible)return
  snow.visible=!wet;rain.visible=wet
  const count=Math.ceil(p.amount*origins.length)
  const c=camera.position
  for(let i=0;i<count;i++){
   const [a,b,d]=origins[i],j=i*(wet?6:3)
   const x=c.x+(wrap(a+(wet?t*.064:Math.sin(6*a+t)*.03)-c.x/18)-.5)*18
   const y=c.y+(wrap(b-t*(wet?1.2:.115)-c.y/10)-.5)*10
   const z=c.z+(wrap(d-c.z/18)-.5)*18
   points[j]=x;points[j+1]=y;points[j+2]=z
   if(wet){points[j+3]=x+.023;points[j+4]=y-.24;points[j+5]=z}
  }
  geom.setDrawRange(0,count*(wet?2:1))
  geom.attributes.position.needsUpdate=true
 }
 return {group,update,dispose(){geom.dispose();snow.material.dispose();rain.material.dispose()}}
}
export function atmosphere(scene,draw,renderer,focus){
 const root=new T.Group(),sun=new T.DirectionalLight(),fog=new T.FogExp2()
 const anchor=new T.Vector3(),direction=new T.Vector3()
 sun.shadow.mapSize.set(1024,1024)
 Object.assign(sun.shadow.camera,{left:-10,right:10,top:10,bottom:-10,near:.25,far:72})
 sun.shadow.camera.updateProjectionMatrix()
 sun.shadow.normalBias=.012
 sun.shadow.bias=-.0003
 const uniforms={clock:{value:0},coverage:{value:0},sun:{value:new T.Vector3()},zenith:{value:new T.Color()},
  horizon:{value:new T.Color()},disk:{value:new T.Color()}}
 const sky=new T.Mesh(new T.SphereGeometry(1,32,16),new T.ShaderMaterial({side:T.BackSide,depthWrite:false,
  depthTest:true,uniforms,vertexShader:skyVertex,fragmentShader:skyFragment}))
 setNodeVersion(sky.material,{build:kit=>skyNodes(kit,uniforms)})
 sky.frustumCulled=false
 sky.renderOrder=900
 const particles=precipitation(),lights=[]
 const studio=scene.children.filter(n=>n.isLight).map(light=>({light,base:light.intensity}))
 root.add(sun,sun.target,sky,particles.group)
 root.visible=false
 scene.add(root)
 let image,prior,disposed=false,revision=0
 function clear(){
  if(!prior)return
  Object.assign(scene,{fog:prior.fog,environment:prior.map,environmentIntensity:prior.intensity,background:prior.background})
  scene.environmentRotation.copy(prior.rotation)
  scene.backgroundRotation.copy(prior.bgRotation)
  scene.backgroundIntensity=prior.brightness
  for(const entry of studio)entry.light.intensity=entry.base
  prior=null;root.visible=false
 }
 function sample(p,t,camera){
  if(!p?.enabled){clear();return}
  if(!prior){
   prior={fog:scene.fog,map:scene.environment,intensity:scene.environmentIntensity,rotation:scene.environmentRotation.clone(),
    background:scene.background,bgRotation:scene.backgroundRotation.clone(),brightness:scene.backgroundIntensity}
   for(const entry of studio)entry.base=entry.light.intensity
  }
  const state=atmosphereAt(p,t),{day,angle}=state
  root.visible=true
  sky.visible=p.sky&&!image
  for(const {light,base} of studio)light.intensity=base*(p.sky?.095+.35*day:1)
  while(lights.length<state.lights.length){
   const bulb=new T.PointLight()
   lights.push(bulb);root.add(bulb)
  }
  for(let i=0;i<lights.length;i++){
   const a=state.lights[i],light=lights[i]
   light.visible=!!a
   if(a){light.position.fromArray(a.position);light.intensity=a.power;light.color.set(a.color)}
  }
  const amber=1-Math.min(1,Math.abs(Math.sin(angle))*2.9)
  sun.position.set(Math.cos(angle),Math.sin(angle),-.36).normalize()
  sun.intensity=p.sky?day*(3.3-p.clouds*1.6):0
  sun.color.set('#fff6db').lerp(new T.Color('#ff803e'),amber)
  uniforms.clock.value=t;uniforms.coverage.value=p.clouds
  uniforms.sun.value.copy(sun.position)
  const cast=!!(renderer?.shadowMap.enabled&&focus&&p.response&&p.sky&&day>0)
  if(cast){
   // Stabilise shadows when the camera moves by snapping the region to texels.
   sun.target.position.copy(focus).multiplyScalar(51.2).round().multiplyScalar(1/51.2)
   if(!sun.castShadow||!anchor.equals(sun.target.position)||!direction.equals(sun.position))
    renderer.shadowMap.needsUpdate=true
   anchor.copy(sun.target.position)
   direction.copy(sun.position)
   sun.position.multiplyScalar(32).add(anchor)
  }else sun.target.position.set(0,0,0)
  sun.castShadow=cast
  uniforms.disk.value.copy(sun.color).multiplyScalar(day)
  uniforms.zenith.value.set('#0a132a').lerp(new T.Color('#478cc6'),day)
  uniforms.horizon.value.set('#1f3054').lerp(new T.Color('#e6f4ff'),day).lerp(new T.Color('#ff9b63'),amber*.75)
  fog.density=p.fog
  fog.color.copy(uniforms.horizon.value)
  scene.fog=p.fog?fog:null
  if(image){
   scene.environment=image
   scene.environmentIntensity=p.hdr
   scene.environmentRotation.set(0,p.rotation*Math.PI/180,0)
   if(p.sky){
    scene.background=image
    scene.backgroundRotation.copy(scene.environmentRotation)
    scene.backgroundIntensity=p.hdr
   }
  }
  particles.update(p,t,camera)
 }
 async function link(file){
  const token=++revision
  let texture=null
  if(file){
   if(file.size>64*1024**2)throw Error('Choose a Radiance HDR file up to 64 MB.')
   const {HDRLoader}=await import('three/addons/loaders/HDRLoader.js')
   const bytes=await file.arrayBuffer()
   const header=new TextDecoder().decode(bytes.slice(0,4096)).match(/-Y\s+(\d+)\s+\+X\s+(\d+)/)
   if(!header||+header[1]*+header[2]>33554432)throw Error('Choose a Radiance .hdr up to 8192 × 4096.')
   const data=new HDRLoader().parse(bytes)
   texture=new T.DataTexture(data.data,data.width,data.height,T.RGBAFormat,data.type)
   texture.colorSpace=T.LinearSRGBColorSpace
   texture.mapping=T.EquirectangularReflectionMapping
   texture.flipY=true;texture.needsUpdate=true
  }
  if(disposed||token!==revision){texture?.dispose();return}
  clear();image?.dispose();image=texture
  draw()
 }
 return {sample,clear,link,token:()=>image?.uuid,dispose(){
  disposed=true;clear();sun.shadow.dispose();image?.dispose();scene.remove(root);particles.dispose();sky.geometry.dispose();sky.material.dispose()
 }}
}
