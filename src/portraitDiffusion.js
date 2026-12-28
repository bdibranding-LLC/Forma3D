import {BufferAttribute,DoubleSide} from 'three'
import {lidSection} from './eyeMotion.js'
import {addNodeEdit} from './nodeEdits.js'

const {abs,exp,min,max}=Math
const bell=(d,width)=>exp(-((d/width)**2))

// Measure the undeformed surface in the reference head's millimetres.
// These are relative diffusion strengths, not geometric thicknesses. Keep
// pigment, opacity and roughness independent, including on the moving lids.
function mask(name,x,y,z,hasHair,row){
 const a=abs(x)
 if(name.endsWith(' ear'))return .78+.19*bell(y-1658,24)
 const eyelid=name.endsWith(' eyelid')
 if(name.endsWith(' lip'))return .72+.11*bell(x,16)
 if(name!=='Head sculpt'&&!eyelid)return .35
 const front=min(1,max(0,(z-24)/41))
 const cheek=bell(a-39,23)*bell(y-1631,23)
 const tip=bell(x,15)*bell(y-1622,11)
 const lid=bell(a-33,17)*bell(y-1659,9)
 const mouth=bell(x,24)*bell(y-1593,12)
 const brow=bell(a-28,29)*bell(y-1679,10)
 const chin=bell(x,25)*bell(y-1561,12)
 const weight=.42+front*(.31*cheek+.41*tip+.21*lid+.22*mouth-.095*brow-.06*chin)
 if(eyelid){
  // The outer lid rests on the head. Fade to the local skin response
  // before it meets the cheek and brow, retaining a thin, warm margin.
  return weight+(.69+.11*bell(y-1659,5)-weight)*bell(row,4.3)
 }
 if(!hasHair)return weight
 // Fade diffusion under the fringe before the thin strands begin. Follow
 // the two temple recesses and descend behind the ears toward the nape.
 // Keep some scatter at the roots and preserve the full exposed forehead.
 const temple=bell(a-50,16)
 const crown=1648+min(1,max(0,(z+23)/91))*(57+8*temple)
 const t=min(1,max(0,(y-crown)/16))
 return weight*(1-.86*t*t*(3-2*t))
}

// Cycles scatters light through each animated sheet independently. At
// a thin join that gives two layers of diffusion and a dark outline.
// Taper the path on both surfaces near contact, keeping the scattering
// through the cheek, nose tip and fleshy rims.
function contact(name,x,y,z,row,features){
 if(z<30)return 1
 const a=abs(x)
 if(name.endsWith(' eyelid'))return .11+.71*bell(row,5.7)
 if(name.endsWith(' lip'))return .15+.6*bell(row,4.9)
 if(name!=='Head sculpt')return 1
 if(a<52&&a>12&&y>1637&&y<1681){
  const u=min(1,max(0,(a-17)/30))
  const {axis,span,top,bottom}=lidSection(u,Math.sign(x),features)
  const upper=y>axis
  const rim=axis+(upper?top:bottom)+(upper?7.3:-7.7)*span
  const strip=bell(y-rim,2.45)*min(1,(a-12)/5,(52-a)/5)
  return 1-.85*strip
 }
 if(a<29&&y>1576&&y<1608){
  const h=1592+1.9*(x/24)**2
  const ring=(y>h?6.4+2.36*(features?.upper??0):7.9+2.84*(features?.lower??0))*(1-.72*(a/24)**2)
  return 1-.79*bell(abs(h-y)-ring,2.82)*min(1,(29-a)/6)
 }
 return 1
}

// Three writes this custom scalar as _FORMA_SSS in glTF. Generic PBR
// viewers can ignore it. The rig carries the values through poses and walks.
export function bindSkinDiffusion(root,scale,meshes=root.children){
 const features=root.getObjectByName('Upper lip')?.material.userData.formaFeatures
 const hasHair=!!root.getObjectByName('Hair')
 for(const {geometry,material,name} of meshes){
  if(!['skin-v1','lip-v1'].includes(material?.userData.formaPortrait))continue
  const p=geometry.attributes.position,values=new Float32Array(p.count)
  for(let i=0;i<p.count;i++)values[i]=mask(name,p.getX(i)/scale,p.getY(i)/scale,p.getZ(i)/scale,hasHair,Math.floor(i/37))
  if(material.userData.formaSkinDetail||material.userData.formaLipSurface){
   const stride=name.endsWith(' lip')?61:37
   if(name==='Head sculpt'||name.endsWith(' lip')||name.endsWith(' eyelid'))
    for(let i=0;i<p.count;i++)values[i]*=contact(name,p.getX(i)/scale,p.getY(i)/scale,p.getZ(i)/scale,Math.floor(i/stride),features)
  }
  geometry.setAttribute('_forma_sss',new BufferAttribute(values,1))
 }
}

// The editor approximates scattering with a per-channel average of diffuse
// illumination around the surface normal. Integrating max(0, N.L + x) for
// x in [-r,r] gives a quadratic shoulder at the light terminator. Normalize
// by 1 + r²/3 to keep total energy stable under uniform illumination.
// Keep Three's shadowed light, Fresnel and full-resolution specular lobe.
const lighting=`
#include <lights_physical_pars_fragment>
void formaSkinLight(const in IncidentLight source, const in vec3 point,
  const in vec3 n, const in vec3 eye, const in vec3 coat,
  const in PhysicalMaterial surface, inout ReflectedLight reflected,
  const in vec3 smoothNormal) {
  RE_Direct_Physical(source, point, n, eye, coat, surface, reflected);
  float tissue = clamp(vFormaScatter, 0.0, 1.0);
  float nl = dot(n, source.direction);
  float roll = mix(nl, dot(smoothNormal, source.direction), 0.65);
  vec3 r = vec3(0.68, 0.34, 0.20);
  vec3 t = clamp((roll + r) / (2.0 * r), 0.0, 1.0);
  vec3 diffuse = (max(vec3(roll) - r, vec3(0.0)) + r*t*t) / (1.0 + r*r/3.0);
  float through = smoothstep(0.72, 0.98, tissue) * pow(max(-roll, 0.0), 2.0);
  diffuse += through * vec3(0.22, 0.048, 0.018);
  reflected.directDiffuse += (diffuse - max(nl, 0.0)) * tissue
    * source.color * surface.diffuseColor * (0.94 * RECIPROCAL_PI);
}
#undef RE_Direct
#define RE_Direct(l,p,n,v,c,m,f) formaSkinLight(l,p,n,v,c,m,f,nonPerturbedNormal)
`

// The packed red channel is ambient visibility. Reuse the same lookup
// for direct sources on the recessed walls as these are too small for
// the editor's full-body shadow map. Standalone glTF viewers also read AO.
const cavityLight=`
#include <aomap_fragment>
#ifdef USE_ROUGHNESSMAP
 float nasalLight = texelRoughness.r;
 reflectedLight.directDiffuse *= nasalLight;
 reflectedLight.directSpecular *= nasalLight * nasalLight;
 #ifndef USE_AOMAP
  reflectedLight.indirectDiffuse *= nasalLight;
 #endif
 reflectedLight.indirectSpecular *= nasalLight;
#endif
`
// The same two changes for WebGPU, made on three's lighting model for nodes.
// Keep the numbers in step with the shader text above.
function skinNodes(material,tissueName,scan,cavities){
 return {stage:'map',
  ...(scan&&{roughness:t=>t.attribute('_forma_roughness','float').clamp(.1,1)}),
  lighting(t,model,own,sampled){
   const direct=model.direct
   model.direct=function(input,builder){
    direct.call(this,input,builder)
    const {lightDirection,lightColor,reflectedLight}=input
    const tissue=t.attribute(tissueName,'float').mul(scan?.32:1).clamp(0,1)
    // The surface normal before the normal map, facing the viewer.
    const smooth=material.side===DoubleSide?t.normalViewGeometry.mul(t.faceDirection):t.normalViewGeometry
    const nl=t.dot(t.normalView,lightDirection)
    const roll=t.mix(nl,t.dot(smooth,lightDirection),.65)
    const r=t.vec3(.68,.34,.20)
    const shoulder=t.vec3(roll).add(r).div(r.mul(2)).clamp(0,1)
    let diffuse=t.max(t.vec3(roll).sub(r),t.vec3(0)).add(r.mul(shoulder).mul(shoulder)).div(r.mul(r).div(3).add(1))
    const through=t.smoothstep(.72,.98,tissue).mul(t.max(roll.negate(),0).pow(2))
    diffuse=diffuse.add(t.vec3(.22,.048,.018).mul(through))
    reflectedLight.directDiffuse.addAssign(diffuse.sub(t.max(nl,0)).mul(tissue)
     .mul(lightColor).mul(t.diffuseContribution).mul(.94/Math.PI))
   }
   if(!cavities||!material.roughnessMap)return
   const indirect=model.indirect
   model.indirect=function(builder){
    indirect.call(this,builder)
    const {reflectedLight}=builder.context
    // The lookup the roughness itself uses, including the close-up detail.
    const nasal=(sampled?sampled('roughnessMap'):t.materialReference('roughnessMap','texture')).r
    reflectedLight.directDiffuse.mulAssign(nasal)
    reflectedLight.directSpecular.mulAssign(nasal.mul(nasal))
    if(!material.aoMap)reflectedLight.indirectDiffuse.mulAssign(nasal)
    reflectedLight.indirectSpecular.mulAssign(nasal)
   }
  }}
}
const prepared=new WeakSet()
export function previewDiffusion(root){
 root.traverse(mesh=>{
  if(!mesh.isMesh)return
  const mat=mesh.material
  if(!mat?.isMeshStandardMaterial||prepared.has(mat))return
  const scan=mat.userData.formaPortrait==='scan-v1'
  const tissue=scan?'_forma_skin':'_forma_sss'
  const attrs=mesh.geometry.attributes
  if(attrs[tissue]?.itemSize!==1||attrs[tissue].count!==attrs.position.count)return
  if(scan){
   if(attrs._forma_roughness?.itemSize!==1||attrs._forma_roughness.count!==attrs.position.count)return
  }else if(!['skin-v1','lip-v1'].includes(mat.userData.formaPortrait))return
  const cavities=mat.userData.formaNasalCavity===1
  addNodeEdit(mat,skinNodes(mat,tissue,scan,cavities))
  const compile=mat.onBeforeCompile,key=mat.customProgramCacheKey()+(cavities?'|nasal-light-v1':'')
  mat.customProgramCacheKey=()=>key+(scan?'|portrait-scan-v1':'|portrait-diffusion-v1')
  mat.onBeforeCompile=function(shader,renderer){
   compile.call(this,shader,renderer)
   shader.vertexShader='attribute float '+tissue+'; varying float vFormaScatter;\n'+
    shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFormaScatter = '+tissue+(scan?' * .32;':';'))
   shader.fragmentShader='varying float vFormaScatter;\n'+
    shader.fragmentShader.replace('#include <lights_physical_pars_fragment>',lighting)
   if(cavities)shader.fragmentShader=shader.fragmentShader.replace('#include <aomap_fragment>',cavityLight)
   if(scan){
    shader.vertexShader='attribute float _forma_roughness; varying float vFormaRough;\n'+
     shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvFormaRough = _forma_roughness;')
    shader.fragmentShader='varying float vFormaRough;\n'+
     shader.fragmentShader.replace('#include <roughnessmap_fragment>',
      '#include <roughnessmap_fragment>\nroughnessFactor = clamp(vFormaRough, .1, 1.);')
   }
  }
  prepared.add(mat)
  mat.needsUpdate=true
 })
}
