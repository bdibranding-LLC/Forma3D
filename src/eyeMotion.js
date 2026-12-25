const {abs,max,min,sign,sin,PI}=Math
function smooth(a,b,x){
 const t=max(0,min(1,(x-a)/(b-a)))
 return t*t*(3-2*t)
}

function brows(put,x,y){
 const a=abs(x),side=x>0?'Left':'Right'
 const band=smooth(4,14,a)*smooth(66,52,a)*smooth(-12,-3,y)*smooth(24,5,y)
 if(!band)return
 const arch=smooth(12,44,a)
 const inner=band*(1-arch),outer=band*arch
 put('browInnerUp',-sign(x)*.8*inner,6.4*inner,.7*inner)
 put('browOuterUp'+side,sign(x)*.5*outer,6.7*outer,.8*outer)
 put('browDown'+side,-sign(x)*(2.1*inner+.6*outer),-4*inner-2.2*outer,1.1*band)
}

// Raise the cheek and carry the two lid margins together so a smile
// combined with a blink keeps the upper and lower edges in contact.
function cheek(put,side,u,v){
 const lift=smooth(-20,-2,u)*smooth(31,13,u)*smooth(-25,-10,v)
 const falloff=smooth(12,5,v)
 if(lift*falloff)put('cheekSquint'+side,0,1.65*lift*falloff,1.25*lift*falloff)
}

// Millimetres in the neutral head. The upper rim peaks nasally while the
// lower saddle sits farther out. Use the same section for the wet surface,
// lid geometry, lash roots and morph deltas, including both canthi.
export function lidSection(u,sign,features){
 const s=sin(PI*u),a=.018+.982*s**.76
 const axis=1657.58+2.68*u+.1*sign*s+(features?features.tilt*2.25*(u-.43):0)
 const notch=smooth(.04,.12,u)*smooth(.23,.13,u)
 const top=a*(4.88+4.6*(.5-u)+.13*sign-.84*notch
  +(features?.opening??0)*1.14+(features?.tilt??0)*.8*(.5-u))
 const bottom=-a*(3.76+3.25*(u-.5)-.56*notch+(features?.opening??0)*.56)
 return {axis,top,bottom,arch:a,span:(.08+.92*s**.59)}
}

// Sag of the two joined arcs relative to the sclera's pole, in mm.
// Use this same profile for the neutral surface and its widening target.
export const irisCenter=31.73,limbus=5.9
export const eyeHeight=side=>1659.76+.07*side
const sag=(radius,r)=>radius-Math.sqrt(radius*radius-r*r)
const bulge=sag(7.85,limbus)-sag(12.6,limbus)
export function globeDepth(x,y,side){
 const r=Math.hypot(x-irisCenter,y-eyeHeight(side))
 const sclera=-sag(12.6,min(9,r))-1.02*max(0,r-9)
 const cornea=bulge-sag(7.85,min(7,r))
 return cornea+(sclera-cornea)*smooth(limbus-.6,limbus+.6,r)
}

export function localEyes(put,part,x,y,portrait=false,eyeVersion,features){
 const a=abs(x),side=x>0?'Left':'Right'
 const fitted=portrait&&eyeVersion==='cornea-v3'
 const rounded=fitted||portrait&&eyeVersion==='cornea-v2'
 const globe=part==='Sclera'||part==='Iris'||part==='Pupil'
 if(!globe){
  brows(put,x,y-1677)
  cheek(put,side,a-32,y-1659)
 }
 if(a<16||a>48)return
 // Match the open rims of bodyModel's two lid sheets. Move each rim
 // as a unit and feather the motion into the skin beyond the crease.
 const u=max(0,min(1,(a-17)/30))
 const section=fitted?lidSection(u,sign(x),features):null
 const arch=section?.arch??(.018+.982*sin(PI*u)**.78)
 const v=y-(section?.axis??(1658+2*u))
 // The lash line and eyebrows share the Brows material.
 // Curled lash tips reach 9 mm above the eye axis. Keep their entire
 // strip on the eyelid while the eyebrow hairs begin above 11 mm.
 if(abs(v)>14||part==='Brows'&&v>(rounded?10:8))return
 const upper=v>0||part==='Brows'&&!rounded
 const rim=fitted?(upper?section.top:section.bottom):(upper?5.6:-4)*arch
 const wide=fitted?(upper?.54:.49):.3
 if(globe){
  // The iris and pupil are separate decals. Keep their round shape
  // while the lids cover them and sink the layers behind the skin.
  put('eyeBlink'+side,0,-.6*arch,-(portrait?7.2:4.15)*arch-.3)
  // Retract the margins of the wet surface as they travel around the
  // convex globe. The iris beneath the lids remains round and stationary.
  if(part==='Sclera'){
   const dy=wide*v
   let dz=rounded?-.045*v*v:-.08*v
   if(fitted){
    // The lower margin starts below the corneal axis. A symmetric
    // quadratic retreat would push white through the iris on surprise.
    const s=sign(x),fall=globeDepth(a,y+dy,s)-globeDepth(a,y,s)
    const central=smooth(8,6,abs(a-irisCenter))
    // Allow for linear interpolation across the change in curvature
    // at the limbus, keeping partial expressions behind the iris too.
    dz+=central*(min(dz,fall-.14*abs(dy))-dz)
   }
   put('eyeWide'+side,0,dy,dz)
  }
  else put('eyeWide'+side,0,0,.08)
  if(rounded&&part==='Sclera'&&upper){
   // Reveal enough white to meet the upper rim as the cheek lifts it.
   // Leave the pupil and iris fixed beneath this moving boundary.
   const weight=smooth(0,rim,v)
   cheek((name,dx,dy)=>put(name,0,dy*weight,-.12*v*dy*weight),side,a-32,y-1659)
  }
  return
 }
 // The continuous head underneath the separate eyelid sheets must
 // stay behind the iris. Only move the lid grid and its attached lash.
 const column=u*36
 const height=fitted?(upper?9:9.6)*section.span:(portrait?7:upper?6:5)*(.06+.94*sin(PI*u)**.6)
 const edge=abs(v)-abs(rim)
 if(part==='Skin'&&(abs(column-Math.round(column))>.002||edge<-.002)){
  put('eyeBlink'+side,0,0,-1.25*arch*smooth(8,3,abs(v)))
  return
 }
 const weight=part==='Brows'?1:smooth(height,0,edge)
 const lid=arch*weight
 const roll=portrait?(upper?1.45:.98):(upper?3.25:.35)
 const close=fitted?(section.bottom*.52-rim+(upper?-.045:.045)*arch)*weight:(upper?-7.55:2.15)*lid
 put('eyeBlink'+side,0,close,roll*lid)
 put('eyeWide'+side,0,rim*wide*weight,(upper?-.38:.45)*lid)
 // Slide the lower lid up the corneal bulge when narrowing the eye.
 const advance=rounded?(upper?.93:1.32):(upper?.55:.9)
 put('eyeSquint'+side,0,(upper?-1.6:2.1)*lid,advance*lid)
}

export function studioEyes(put,part,x,y,z){
 const side=x>0?'Left':'Right',u=abs(x)-30.91,v=y-(x>0?1650.15:1649.98)
 const upper=part==='Upper lashes',lower=part==='Lower lashes'
 if(part==='InnerEyelids')return
 if(!upper&&!lower)brows(put,x,y-1665)
 cheek(put,side,u,v)
 if(abs(u)>16||abs(v)>17||part==='Eyebrows')return
 // Approximate the visible aperture of the fitted 12 mm globes. Slide
 // each lid over the sphere with more travel above than below, retaining
 // the thickness of the lid margins and the separate lash strips.
 const arch=max(0,1-(u/13)**2)**.8
 if(!arch)return
 const center=-.72-.064*u
 const high=center+4.55*arch,low=center-4.55*arch
 const top=upper?1:lower?0:smooth(low+arch,high-arch,v)
 const tissue=smooth(16,11,abs(u))*smooth(79,91,z)
 const lid=tissue*arch*(upper||lower?1:smooth(6,.25,v-high)*smooth(10,.5,low-v))
 const travel=(2.9-9.45*top)*lid
 const clearance=max(0,100.7-.04*u*u-z)
 const roll=min(2.8,.45+clearance)*lid
 put('eyeBlink'+side,0,travel,roll)
 put('eyeWide'+side,0,(3.05*top-1)*lid,-.4*lid)
 put('eyeSquint'+side,0,(2.05-3.5*top)*lid,.38*roll)
}
