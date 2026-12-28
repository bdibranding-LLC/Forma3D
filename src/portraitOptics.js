import {Color} from 'three'
import {addNodeEdit,sourceMaterial} from './nodeEdits.js'

// One optical model for the editor and Unreal Custom nodes. Millimetres
// in the reference eye. The two concentric interfaces approximate the
// anterior cornea, posterior cornea and a planar iris in aqueous fluid.
const iris=`
vec2 xy=(EyeUV-0.5)*vec2(11.8,-11.8);
vec3 entry=vec3(xy,sqrt(max(0.01,7.85*7.85-dot(xy,xy))));
vec3 outerN=normalize(entry);
// Reconstruct eye-local view from corresponding surface derivatives.
// This follows skinned rotations without relying on a world-space pivot.
vec3 tx=normalize(dFdx(EyePos));
vec3 lx=normalize(dFdx(entry));
vec3 tn=normalize(cross(tx,dFdy(EyePos)));
vec3 ln=normalize(cross(lx,dFdy(entry)));
vec3 viewRay=normalize(lx*dot(EyeView,tx)+cross(ln,lx)*dot(EyeView,cross(tn,tx))+outerN*abs(dot(EyeView,tn)));
vec3 cornealRay=refract(-viewRay,outerN,1.0/1.376);
float along=dot(cornealRay,entry);
float shell=-along-sqrt(max(0.0,along*along-7.85*7.85+7.30*7.30));
vec3 back=entry+shell*cornealRay;
vec3 fluidRay=refract(cornealRay,normalize(back),1.376/1.336);
vec2 hit=back.xy+fluidRay.xy*((back.z-4.55)/max(0.08,-fluidRay.z));
vec2 samplePoint=mix(xy,hit,OpticalStrength);
float radius=length(samplePoint);
float theta=atan(samplePoint.y,samplePoint.x+0.00001);
float edge=length(xy)/5.9;
float radial=radius/5.9;
float whorl=theta+0.013*sin(theta*11.0+radial*7.0)+0.009*sin(21.0*theta-radial*2.0);
float spokes=0.17*sin(55.0*whorl+radial*4.0)+0.12*cos(97.0*whorl-radial*3.0)+0.09*sin(31.0*theta+radial*6.0);
float collarette=0.535+0.048*sin(theta*13.0)+0.028*sin(theta*25.0);
float pits=1.0-smoothstep(0.01,0.076,abs(radial-collarette));
float rim=(1.0-0.77*smoothstep(0.83,1.0,edge))*(1.0-0.65*smoothstep(0.89,1.06,radial));
float shade=1.0-0.73*smoothstep(-0.11,0.67,xy.y/5.9);
vec3 tissue=IrisTint*(0.86+spokes-0.26*pits)+vec3(0.067,0.025,0.006)*pits;
float pupil=smoothstep(2.025,2.205,radius);
return mix(vec3(0.0024,0.0016,0.0013),max(tissue,vec3(0.004,0.004,0.004))*rim*shade,pupil);
`
// A wet strip follows each moving margin. The tear lake is wider nasally.
const film=`
float lake=1.0-smoothstep(0.0,0.24,EyeUV.x);
float margin=min(EyeUV.y,(1.0-EyeUV.y)*1.6);
float wet=1.0-smoothstep(0.012,0.075+0.044*lake,margin);
return mix(DryRoughness,0.085,max(wet,0.67*lake));
`

// The same two functions as nodes, for WebGPU. Keep them in step with the
// text above, which also feeds the Unreal export.
function irisNodes(t,tint){
 const eyePos=t.positionView
 const eyeView=t.select(t.cameraProjectionMatrix.element(2).w.equal(0),t.vec3(0,0,1),t.positionViewDirection)
 const xy=t.uv().sub(.5).mul(t.vec2(11.8,-11.8))
 const entry=t.vec3(xy,t.max(.01,t.dot(xy,xy).negate().add(7.85*7.85)).sqrt())
 const outerN=entry.normalize()
 const tx=t.dFdx(eyePos).normalize(),lx=t.dFdx(entry).normalize()
 const tn=t.cross(tx,t.dFdy(eyePos)).normalize(),ln=t.cross(lx,t.dFdy(entry)).normalize()
 const viewRay=lx.mul(t.dot(eyeView,tx)).add(t.cross(ln,lx).mul(t.dot(eyeView,t.cross(tn,tx))))
  .add(outerN.mul(t.dot(eyeView,tn).abs())).normalize()
 const cornealRay=t.refract(viewRay.negate(),outerN,1/1.376)
 const along=t.dot(cornealRay,entry)
 const shell=along.negate().sub(t.max(0,along.mul(along).sub(7.85*7.85).add(7.30*7.30)).sqrt())
 const back=entry.add(cornealRay.mul(shell))
 const fluidRay=t.refract(cornealRay,back.normalize(),1.376/1.336)
 const point=back.xy.add(fluidRay.xy.mul(back.z.sub(4.55).div(t.max(.08,fluidRay.z.negate()))))
 const radius=point.length()
 const theta=t.atan(point.y,point.x.add(.00001))
 const edge=xy.length().div(5.9),radial=radius.div(5.9)
 const whorl=theta.add(theta.mul(11).add(radial.mul(7)).sin().mul(.013)).add(theta.mul(21).sub(radial.mul(2)).sin().mul(.009))
 const spokes=whorl.mul(55).add(radial.mul(4)).sin().mul(.17).add(whorl.mul(97).sub(radial.mul(3)).cos().mul(.12))
  .add(theta.mul(31).add(radial.mul(6)).sin().mul(.09))
 const collarette=theta.mul(13).sin().mul(.048).add(.535).add(theta.mul(25).sin().mul(.028))
 const pits=t.smoothstep(.01,.076,radial.sub(collarette).abs()).oneMinus()
 const rim=t.smoothstep(.83,1,edge).mul(.77).oneMinus().mul(t.smoothstep(.89,1.06,radial).mul(.65).oneMinus())
 const shade=t.smoothstep(-.11,.67,xy.y.div(5.9)).mul(.73).oneMinus()
 const tissue=tint.mul(spokes.add(.86).sub(pits.mul(.26))).add(t.vec3(.067,.025,.006).mul(pits))
 const pupil=t.smoothstep(2.025,2.205,radius)
 return t.mix(t.vec3(.0024,.0016,.0013),t.max(tissue,t.vec3(.004)).mul(rim).mul(shade),pupil)
}
function filmNodes(t,dry){
 const uv=t.uv()
 const lake=t.smoothstep(0,.24,uv.x).oneMinus()
 const margin=t.min(uv.y,uv.y.oneMinus().mul(1.6))
 const wet=t.smoothstep(.012,lake.mul(.044).add(.075),margin).oneMinus()
 return t.mix(dry,.085,t.max(wet,lake.mul(.67)))
}

function hlsl(source){
 return source.replaceAll('vec','float').replaceAll('dFdx','ddx').replaceAll('dFdy','ddy')
  .replaceAll('mix(','lerp(').replaceAll('atan(','atan2(')
}
export const corneaHLSL=hlsl(iris),moistureHLSL=hlsl(film)

// The pupil stays dark in ordinary GLB viewers. Its optical shader has a
// separate tint that must change in place after the program is compiled.
const prepared=new WeakMap()
export function setEyeColor(root,color){
 const tint=new Color(color)
 root?.traverse(mesh=>{
  if(!mesh.isMesh)return
  for(const m of [].concat(mesh.material)){
   if(m.name==='Iris')m.color.copy(tint)
   if(m.name==='Pupil'&&m.userData.formaOptics==='eye-v1'){
    m.userData.formaIrisTint=tint.toArray()
    prepared.get(sourceMaterial(m))?.copy(tint)
   }
  }
 })
}
export function previewOptics(root){
 root.traverse(mesh=>{
  if(!mesh.geometry?.attributes.uv)return
  for(const m of [].concat(mesh.material??[])){
   if(m.userData.formaOptics!=='eye-v1'||prepared.has(sourceMaterial(m)))continue
   const wet=m.name==='Sclera'
   const tint=m.name==='Pupil'?new Color().fromArray(m.userData.formaIrisTint):m.color
   // The iris replaces the colour outright, as the shader below does.
   addNodeEdit(m,wet?{stage:'map',roughness:(t,value)=>filmNodes(t,value)}:
    {stage:'color',color:t=>irisNodes(t,t.uniform(tint))})
   const key=m.customProgramCacheKey(),compile=m.onBeforeCompile
   m.customProgramCacheKey=()=>key+(wet?'|tear-v1':'|iris-v1')
   m.onBeforeCompile=function(shader,renderer){
    compile.call(this,shader,renderer)
    const uv='varying vec2 vOpticalUV;\n'
    shader.vertexShader=uv+shader.vertexShader.replace('#include <uv_vertex>','#include <uv_vertex>\nvOpticalUV=uv;')
    if(wet){
     shader.fragmentShader=uv+'float tearFilm(vec2 EyeUV,float DryRoughness){'+film+'}\n'+
      shader.fragmentShader.replace('#include <roughnessmap_fragment>',
       '#include <roughnessmap_fragment>\nroughnessFactor=tearFilm(vOpticalUV,roughnessFactor);')
    }else{
     shader.uniforms.formaIrisTint={value:tint}
     const fn='uniform vec3 formaIrisTint;\nvec3 seeIris(vec2 EyeUV,vec3 EyeView,vec3 EyePos,vec3 IrisTint,float OpticalStrength){'
     shader.fragmentShader=uv+fn+iris+'}\n'+shader.fragmentShader.replace('#include <color_fragment>',
      'diffuseColor.rgb=seeIris(vOpticalUV,isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition),-vViewPosition,formaIrisTint,1.);')
    }
   }
   prepared.set(m,tint)
   m.needsUpdate=true
  }
 })
}
