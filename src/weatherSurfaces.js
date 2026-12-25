import {surfaceWater} from './atmosphereSettings.js'

// Use bind-space coordinates so the wet patches don't slide over an animated coat.
export function weatherClass(name){
 if(/glass|window|windscreen|windshield/i.test(name))return 'glass'
 if(/grasses|leaves|firs|foliage|ferns|canopy/i.test(name))return 'leaf'
 if(/meadow|granite|gravel|mud|rock|concrete|ground|asphalt|soil|pavement|road/i.test(name))return 'ground'
 if(/pants|trouser|cloth|denim|shirt|hoodie|jacket|leather|dress|fabric|jersey|sleeves/i.test(name))return 'cloth'
}
const header=`
 varying vec3 surfaceForm;
 uniform float wetFilm,windField,wetTime;
`
const fn=`
 float rainHash(vec2 v){vec3 q=fract(v.xyx*vec3(.1031,.103,.0973));q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
 float rainPatch(vec2 v){
  vec2 q=floor(v),s=smoothstep(0.,1.,fract(v));
  return mix(mix(rainHash(q),rainHash(q+vec2(1.,0.)),s.x),
    mix(rainHash(q+vec2(0.,1.)),rainHash(q+1.),s.x),s.y);
 }
`
const wet={
 glass:`
  vec2 screenUV=vec2(surfaceForm.x+surfaceForm.z,surfaceForm.y)*vec2(86.,69.);
  float drift=rainHash(vec2(floor(screenUV.x),0.));
  screenUV.y+=wetTime*(.28+3.*smoothstep(.82,1.,drift));
  vec2 cell=floor(screenUV);
  vec2 center=fract(screenUV)-.22-.56*vec2(rainHash(cell),rainHash(cell+7.));
  float drop=wetFilm*(1.-smoothstep(.11,.19,length(center)/(.22+.88*rainHash(cell+2.))));
  normal=normalize(normal+vec3(2.7*drop*center,0.));
  roughnessFactor=mix(roughnessFactor,.035,drop);
  diffuseColor.a=mix(diffuseColor.a,.82,drop);
  diffuseColor.rgb+=vec3(.38*drop);
 `,
 ground:`
  vec2 at=surfaceForm.xz;
  float catchment=.65*rainPatch(at*1.8)+.22*rainPatch(at*6.)+.13*rainPatch(at*15.);
  float drainage=smoothstep(.68,.98,abs(dot(normal,viewMatrix[1].xyz)));
  float pooling=smoothstep(.75-.42*wetFilm,.8-.42*wetFilm,catchment)*wetFilm*drainage;
  float radius=length(fract(at*3.)-.5);
  float wave=cos(96.*radius-wetTime*16.+6.*rainHash(floor(at*3.)));
  vec3 waterUp=viewMatrix[1].xyz+vec3((fract(at*3.)-.5)*.052*wave,0.);
  normal=normalize(mix(normal,waterUp,.92*pooling));
  diffuseColor.rgb*=1.-.25*wetFilm-.32*pooling;
  roughnessFactor=mix(roughnessFactor*(1.-.23*wetFilm),.058,pooling);
 `,
 leaf:`
  diffuseColor.rgb*=1.-wetFilm*.24;
  roughnessFactor*=1.-wetFilm*.54;
 `,
 cloth:`
  float soak=wetFilm*(.33+.67*rainPatch((surfaceForm.xy+surfaceForm.z*.7)*9.));
  roughnessFactor*=1.-.48*soak;
  diffuseColor.rgb*=1.-.52*soak;
 `
}
export function surfaceWeather(){
 const tracked=new Map(),wetFilm={value:0},wetTime={value:0},windField={value:0}
 function attach(m,kind,weights){
  const original=m.onBeforeCompile,cache=m.customProgramCacheKey,signature=cache.call(m)
  m.customProgramCacheKey=()=>signature+' / forma rain '+kind+weights
  m.onBeforeCompile=function(shader,renderer){
   original.call(this,shader,renderer)
   Object.assign(shader.uniforms,{wetFilm,windField,wetTime})
   shader.vertexShader=header+shader.vertexShader.replace('#include <project_vertex>',`
    surfaceForm=position;
    ${kind==='leaf'?`
      float flex=clamp(position.y*.32,0.,1.);
      ${weights?'flex=uv.y;':''}
      float wave=sin(wetTime*2.5+position.x*1.2+position.z*1.35)+.28*sin(wetTime*6.+position.z*4.);
      transformed.xz+=vec2(1.,.44)*flex*wave*windField*.006;
    `:''}
    #include <project_vertex>`)
   shader.fragmentShader=header+fn+shader.fragmentShader.replace('#include <normal_fragment_maps>',
    '#include <normal_fragment_maps>\n'+wet[kind])
  }
  m.needsUpdate=true
  tracked.set(m,()=>{m.onBeforeCompile=original;m.customProgramCacheKey=cache;m.needsUpdate=true})
 }
 function clear(){for(const undo of tracked.values())undo();tracked.clear()}
 function update(root,a,t){
  if(!a?.enabled||!a.response){if(tracked.size)clear();return}
  wetTime.value=t;wetFilm.value=surfaceWater(a,t);windField.value=a.breeze
  const alive=new Set()
  root.traverseVisible(mesh=>{
   if(!mesh.isMesh)return
   for(const m of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
    if(!m?.isMeshStandardMaterial)continue
    alive.add(m)
    if(tracked.has(m))continue
    const kind=weatherClass(m.name)||weatherClass(mesh.name)
    if(kind)attach(m,kind,!!mesh.geometry.attributes.uv)
   }
  })
  for(const [m,undo] of tracked)if(!alive.has(m)){undo();tracked.delete(m)}
 }
 return {update,clear}
}
