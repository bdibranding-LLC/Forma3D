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

export function localEyes(put,part,x,y){
 const a=abs(x),side=x>0?'Left':'Right'
 const globe=part==='Sclera'||part==='Iris'||part==='Pupil'
 if(!globe){
  brows(put,x,y-1677)
  cheek(put,side,a-32,y-1659)
 }
 if(a<16||a>48)return
 // Match the open rims of bodyModel's two lid sheets. Move each rim
 // as a unit and feather the motion into the skin beyond the crease.
 const u=max(0,min(1,(a-17)/30)),arch=.018+.982*sin(PI*u)**.78
 const v=y-1658-2*u
 // The lash line and eyebrows share the Brows material.
 if(abs(v)>14||part==='Brows'&&v>8)return
 const upper=v>0||part==='Brows'
 const rim=(upper?5.6:-4)*arch
 if(globe){
  // The iris and pupil are separate decals. Keep their round shape
  // while the lids cover them and sink the layers behind the skin.
  put('eyeBlink'+side,0,-.6*arch,-4.15*arch-.3)
  if(part==='Sclera')put('eyeWide'+side,0,.3*v,-.08*v)
  else put('eyeWide'+side,0,0,.08)
  return
 }
 // The continuous head underneath the separate eyelid sheets must
 // stay behind the iris. Only move the lid grid and its attached lash.
 const column=u*36
 const height=(upper?6:5)*(.06+.94*sin(PI*u)**.6)
 const edge=abs(v)-abs(rim)
 if(part==='Skin'&&(abs(column-Math.round(column))>.002||edge<-.002)){
  put('eyeBlink'+side,0,0,-1.25*arch*smooth(8,3,abs(v)))
  return
 }
 const lid=arch*(part==='Brows'?1:smooth(height,0,edge))
 put('eyeBlink'+side,0,(upper?-7.55:2.15)*lid,(upper?3.25:.35)*lid)
 put('eyeWide'+side,0,(upper?1.68:-1.2)*lid,(upper?-.38:.45)*lid)
 put('eyeSquint'+side,0,(upper?-1.6:2.1)*lid,(upper?.55:.9)*lid)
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
