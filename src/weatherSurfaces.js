import {surfaceWater} from './atmosphereSettings.js'
import {addNodeEdit,removeNodeEdit} from './nodeEdits.js'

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
// The same four surfaces as nodes, for WebGPU. Keep the numbers in step with
// the shader text above.
function rainNodes(kind,weights,mapped,{wetFilm,windField,wetTime}){
 const value=(t,holder)=>t.reference('value','float',holder)
 function hash(t,v){
  let q=v.xyx.mul(t.vec3(.1031,.103,.0973)).fract()
  q=q.add(t.dot(q,q.yzx.add(33.33)))
  return q.x.add(q.y).mul(q.z).fract()
 }
 function patch(t,v){
  const q=v.floor(),s=t.smoothstep(0,1,v.fract())
  return t.mix(t.mix(hash(t,q),hash(t,q.add(t.vec2(1,0))),s.x),
   t.mix(hash(t,q.add(t.vec2(0,1))),hash(t,q.add(1)),s.x),s.y)
 }
 // Bind-space position, as surfaceForm is in the shader.
 const form=t=>t.positionGeometry
 // World up seen from the camera: viewMatrix[1].xyz.
 const up=t=>t.cameraViewMatrix.mul(t.vec4(0,1,0,0)).xyz
 // The mapped normal before this edit. Rain reads it from the colour and
 // roughness too, where normalView would already include the rain itself.
 const before=t=>mapped?t.materialNormal:t.normalViewGeometry
 if(kind==='glass'){
  function drop(t,shared){
   if(shared.drop)return shared
   const flat=t.vec2(form(t).x.add(form(t).z),form(t).y).mul(t.vec2(86,69))
   const drift=hash(t,t.vec2(flat.x.floor(),0))
   const screen=t.vec2(flat.x,flat.y.add(value(t,wetTime).mul(t.smoothstep(.82,1,drift).mul(3).add(.28))))
   const cell=screen.floor()
   shared.center=screen.fract().sub(.22).sub(t.vec2(hash(t,cell),hash(t,cell.add(7))).mul(.56))
   shared.drop=value(t,wetFilm).mul(t.smoothstep(.11,.19,shared.center.length().div(hash(t,cell.add(2)).mul(.88).add(.22))).oneMinus())
   return shared
  }
  return {stage:'surface',
   normal:(t,mapped,surface,shared)=>mapped.add(t.vec3(drop(t,shared).center.mul(drop(t,shared).drop).mul(2.7),0)).normalize(),
   roughness:(t,rough,shared)=>t.mix(rough,.035,drop(t,shared).drop),
   alpha:(t,a,shared)=>t.mix(a,.82,drop(t,shared).drop),
   color:(t,rgb,shared)=>rgb.add(drop(t,shared).drop.mul(.38))}
 }
 if(kind==='ground'){
  function pool(t,shared,normal){
   const at=form(t).xz,wet=value(t,wetFilm)
   const catchment=patch(t,at.mul(1.8)).mul(.65).add(patch(t,at.mul(6)).mul(.22)).add(patch(t,at.mul(15)).mul(.13))
   const drainage=t.smoothstep(.68,.98,t.dot(normal,up(t)).abs())
   return t.smoothstep(wet.mul(-.42).add(.75),wet.mul(-.42).add(.8),catchment).mul(wet).mul(drainage)
  }
  return {stage:'surface',
   normal(t,mapped,surface,shared){
    const at=form(t).xz,ring=at.mul(3).fract().sub(.5)
    const wave=ring.length().mul(96).sub(value(t,wetTime).mul(16)).add(hash(t,at.mul(3).floor()).mul(6)).cos()
    const waterUp=up(t).add(t.vec3(ring.mul(.052).mul(wave),0))
    return t.mix(mapped,waterUp,pool(t,shared,mapped).mul(.92)).normalize()
   },
   color:(t,rgb,shared)=>rgb.mul(value(t,wetFilm).mul(-.25).add(1).sub(pool(t,shared,before(t)).mul(.32))),
   roughness:(t,rough,shared)=>t.mix(rough.mul(value(t,wetFilm).mul(-.23).add(1)),.058,pool(t,shared,before(t)))}
 }
 if(kind==='leaf')return {stage:'surface',
  position(t,local){
   const p=t.positionGeometry,time=value(t,wetTime)
   const flex=weights?t.uv().y:p.y.mul(.32).clamp(0,1)
   const wave=time.mul(2.5).add(p.x.mul(1.2)).add(p.z.mul(1.35)).sin().add(time.mul(6).add(p.z.mul(4)).sin().mul(.28))
   const sway=t.vec2(1,.44).mul(flex).mul(wave).mul(value(t,windField)).mul(.006)
   return local.add(t.vec3(sway.x,0,sway.y))
  },
  color:(t,rgb)=>rgb.mul(value(t,wetFilm).mul(-.24).add(1)),
  roughness:(t,rough)=>rough.mul(value(t,wetFilm).mul(-.54).add(1))}
 const soak=t=>value(t,wetFilm).mul(patch(t,form(t).xy.add(form(t).z.mul(.7)).mul(9)).mul(.67).add(.33))
 return {stage:'surface',
  roughness:(t,rough)=>rough.mul(soak(t).mul(-.48).add(1)),
  color:(t,rgb)=>rgb.mul(soak(t).mul(-.52).add(1))}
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
  const nodes=addNodeEdit(m,rainNodes(kind,weights,!!m.normalMap,{wetFilm,windField,wetTime}))
  m.needsUpdate=true
  tracked.set(m,()=>{removeNodeEdit(m,nodes);m.onBeforeCompile=original;m.customProgramCacheKey=cache;m.needsUpdate=true})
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
