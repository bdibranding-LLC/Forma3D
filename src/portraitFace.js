import {BufferGeometry,Float32BufferAttribute,Uint8BufferAttribute,DoubleSide,Color} from 'three'
import {noseShade} from './noseMesh.js'
import {lipOffset} from './mouthMotion.js'
import {lidSection,irisCenter,limbus,eyeHeight,globeDepth} from './eyeMotion.js'

const {sin,cos,exp,abs,max,min,PI}=Math
const mix=(a,b,t)=>a+(b-a)*t
const limit=t=>min(1,max(0,t))
const ease=(a,b,x)=>{const t=limit((x-a)/(b-a));return t*t*(3-2*t)}
const g=(x,width)=>exp(-((x/width)**2))
const noise=n=>{const t=sin(n*127.1+311.7)*43758.5453;return t-Math.floor(t)}
const byte=v=>Math.round(255*limit(v))

// Asymmetry and shape factors, with arch and skull offsets in mm.
// A face keeps its own landmarks
// when recoloured, resized, re-rigged or exported. A higher brow needn't
// be on the same side as the fuller cheek or the turn of the nose.
export const portraitTraits={
 oval:{brow:1,nose:1,cheek:1,jaw:-.9,bridge:1,alar:1,orbit:1,chin:1,cheekPad:1,arch:6.85,forehead:-1.2,occiput:2},
 square:{brow:-.72,nose:.64,cheek:-.88,jaw:1,bridge:1.09,alar:1.05,orbit:1.36,chin:1.13,cheekPad:.92,arch:8.45,forehead:-4,occiput:2.8},
 round:{brow:.82,nose:-.9,cheek:-.71,jaw:-.76,bridge:.83,alar:1.048,orbit:.74,chin:.76,cheekPad:1.1,arch:6.35,forehead:2.25,occiput:-1.8},
 tapered:{brow:-.94,nose:-.7,cheek:.85,jaw:.63,bridge:1.04,alar:.94,orbit:.87,chin:.92,cheekPad:.84,arch:6.85,forehead:.6,occiput:3.5}
}

// Mirror the existing person's offsets together. Keep the lip tilt in its
// calibrated range so the jaw and mouth-interior solver see the same seam.
export function filmTraits(source,film){
 const {definition:d,asymmetry:a}=film
 return {...source,film,brow:source.brow*a*1.7,nose:source.nose*a*1.84,
  cheek:source.cheek*a,jaw:source.jaw*a*1.82,
  arch:source.arch*(.57+.23*d),bridge:source.bridge*(.86+.15*d),orbit:source.orbit*(.68+.21*d)}
}

function filmRelief(a,y,traits,pad){
 const {definition:d,maturity:m}=traits.film
 const b=(x,h,w,r)=>g(a-x,w)*g(y-h,r)
 // Vary the plane below the cheekbone and the angle at the jaw. The
 // mouth corners stay free to contract independently on the live rig.
 const softTissue=(1.64+.46*pad)*b(33,1587,17,13)-1.92*b(39,1621,21,19)
  -1.52*b(57,1683,16,23)+1.13*b(34,1646,13,4.1)-.92*b(28,1642,15,2.9)
 const planes=(1.46+.45*pad)*b(47,1589,16,16)-2.22*b(50,1610,16,15)
  +1.02*b(15,1634,9,12)-.87*b(0,1563,3.8,5.2)+.65*b(7,1564,5.7,6.8)
 const groove=a-20-9*ease(1625,1594,y)-.62*pad
 const nasolabial=(1.7*g(groove-5,5.5)-1.35*g(groove,2.5))*g(y-1606,14)
 const corner=(a-49)*.53+1659-y
 const crease=g(a-54,8)*(.71*g(corner,1.24)+.52*g(corner-4,1.1)+.31*g(corner+3.1,1))
 const philtrum=.63*b(5,1606,2.6,6)-.35*b(0,1606,2.3,4)
 return m*(softTissue+nasolabial-crease)+d*(planes+philtrum)
}

// Smooth density for both the roots and the soft skin shadow underneath
// them. Curve the border around the mouth and feather the upper cheeks.
function facialGrowth(a,y,style){
 if(style==='none')return 0
 const arc=1.7*g(a-6,4.7)-1.6*ease(10,22,a)
 const lip=ease(1599+arc,1602.7+arc,y)*ease(1614.1-.27*a,1609.8-.34*a,y)
 const upper=lip*ease(26,15,a)*(.37+.63*ease(.1,4.1,a))
 if(style==='moustache')return upper
 const lateral=ease(19.5,32,a)
 const chin=ease(1551,1561,y)*ease(1587-6*g(a-15,8),1579-7*g(a-15,8),y)
 const line=1585+.65*a+5.2*g(a-31,8)+3.6*sin(a*.125)
 const cheek=ease(line+6,line-4,y)*ease(1557,1572,y)
 const soul=g(a,10.5)*g(y-1580.5,4.2)
 const link=g(a-23,6.5)*g(y-1599,7.8)*ease(18,24,a)
 return max(upper,mix(chin,cheek,lateral),.58*soul,.62*link)
}

// The whole mandibular section shifts together. Use this same centre
// when fitting the lip sheets, so the outline and surface stay in sync.
export const jawCenter=(y,traits)=>traits.jaw*(1.54*g(y-1556,23)-.62*g(y-1591,22))*ease(1618,1596,y)
export const lipTilt=(x,traits)=>lipOffset(x,traits.cheek)
const browHeight=(x,traits)=>traits.brow*Math.sign(x)*ease(3,15,abs(x))*(.32+.72*g(abs(x)-36,15))
 +(traits.features?.arch??0)*(2.63*g(abs(x)-39,14)+.3*g(abs(x)-27,24))
const foldAt=(u,side,traits)=>.53+.085*sin(PI*u)-.09*u-.042*side*traits.brow
 +(traits.features?.fold??0)*(.119+.048*sin(PI*u))

// Bend from the bridge towards the tip and vary alar height. The recessed
// nostrils and their pigmentation must use the same nasal coordinates.
function nasalPoint(x,y,traits){
 const turn=traits.nose*(.96*g(y-1626,13)-.31*g(y-1652,13))
 const local=x-turn
 const width=1+(traits.alar-1)*g(y-1620,18)
 return [abs(local)/width,y-.4*traits.nose*local/12*g(abs(local)-12,9)*g(y-1620,11)]
}

// Use the generator's millimetre frame for both the sculpt and its colors.
// A portable GLB stores linear multipliers so the chosen skin and eye colors
// remain editable. No photo, external texture, or camera-facing decal.
function tint(obj,fn){
 const {geometry,material}=obj
 const p=geometry.attributes.position,colors=new Uint8Array(p.count*3)
 for(let i=0;i<p.count;i++){
  const [r,g,b]=fn(i,p)
  colors[3*i]=byte(r);colors[3*i+1]=byte(g);colors[3*i+2]=byte(b)
 }
 geometry.setAttribute('color',new Uint8BufferAttribute(colors,3,true))
 material.vertexColors=true
}

function nostril(a,y){
 const u=a-8.8
 return g(u,4.28)*g(y-1617.3-u*.32+.04*u*u,1.92)
}

// The alae wrap around recessed nares on each side of the columella.
// Let the bridge fade before the base so the tip rounds under in profile.
function nose(x,height,traits){
 if(traits.nasal)return traits.nasal(x,height)?.depth??0
 const [a,y]=nasalPoint(x,height,traits)
 const b=(cx,cy,w,h)=>g(a-cx,w)*g(y-cy,h)
 // The bony dorsum narrows at the root and spreads onto the maxilla.
 // Keep the softer tip and wings independent of bridge projection.
 const span=9.3+3.1*ease(1656,1631,y)
 const bridge=traits.bridge*(12.9*b(0,1640,span,28)+3.6*b(0,1638,6.8,19))*ease(1609,1634,y)
  -2.1*b(0,1661,10,9)+1.25*b(10,1637,7.5,15)
 const tip=11.55*b(0,1625.8,9.8,8.5)+3.75*b(4.1,1624.6,4.5,5.8)
 const column=6.45*b(0,1617.4,4.3,6.4)
 if(traits.film){
  // Round the lateral cartilage into the cheek. The top of the wing
  // blends into the bridge, while the nostril stays below the tip.
  const d=traits.film.definition
  const bulb=(11.7+1.5*d)*b(0,1625,10.1,8.2)+2.1*b(4,1623.8,5.8,5.8)
  const wing=(6.9+1.35*d)*b(12.6,1621.1,6.5,6.4)+2.15*b(11.8,1618.6,8.1,3.5)
   -1.16*b(18.9,1620.1,2.9,5.1)-1.42*b(12,1614.4,5.1,2.8)
  return .93*bridge+bulb+.91*column+wing-3.56*nostril(a,y)+1.4*b(7.5,1625,7,7)
 }
 const radius=((a-13.5)/6)**2+((y-1620.8)/7.8)**2
 const wing=12.9*exp(-radius*(.5+.49*radius))-2.65*b(19.5,1621,2.5,6.6)
  -2.3*b(13,1614.1,5.4,2.4)-1.27*b(12,1627.9,4.6,3.1)
 return bridge+tip+column+wing-4.35*nostril(a,y)
}

// Displacement from the head ellipsoid. Preserve the existing eyelid and
// mouth landmarks so a clip can animate the same head that was previewed.
export function portraitRelief(x,y,traits=portraitTraits.oval){
 const a=abs(x),b=(cx,cy,w,h)=>g(a-cx,w)*g(y-cy,h)
 const side=Math.sign(x)*ease(0,15,a)
 const pad=traits.cheek*side,archHeight=browHeight(x,traits)
 const fold=19.5+9*ease(1624,1592,y)+.62*pad
 // The lateral cheekbone rises towards the ear. The medial pad sits lower
 // beside the nose, with a shallow oblique hollow ahead of the masseter.
 const zygoma=1634+.32*(a-39)+1.12*pad
 const malar=(traits.arch+.85*pad)*b(47,zygoma,23,16.5)
  +traits.cheekPad*(3.85*b(33,1623+.2*(a-33),17,21)+1.7*b(32,1605,11,15))
  -(3.15+.48*pad)*b(46,1601+.53*(a-45),15,19)+2.1*b(57,1590,11,21)
  -1.45*b(15,1645,6,11)-3.3*b(62,1676,12,20)
 const eye=-(6.55+.52*archHeight)*b(32,1660,21,12)+(4.3+2.2*traits.orbit)*b(25,1675+archHeight,24,8)+2.8*b(0,1672,13,11)
  +4.25*b(35,1653,16,6.7)*ease(1659,1654,y)-1.8*b(18,1659,6,6)+4.4*b(48,1658,8,9)
  +1.9*b(34,1666,14,5.5)*ease(1660,1665,y)+2.35*b(47,1660,5.5,5)
  +.86*b(33,1651.8,11,4.2)*ease(1655,1652,y)
 const archPad=traits.features?
  1.19*b(22,1684,41,28)+.72*b(29,1673.5+archHeight,26,7.5)
  -1.38*b(30,1669.7-.01*(a-31)**2+.39*archHeight,20,3.08)
  +1.47*b(40,1644+.17*(a-35),17,11.2)
  -.71*b(27,1649+.024*(a-34)**2,13.7,3.75)
  +1.95*b(10,1601,14.62,10.9)
  -1.26*b(23.2,1593.9+lipTilt(x,traits),3.25,3.1)
  -1.03*b(19.1,1615.6,3.35,4.47):0
 const philtrum=archPad+1.38*b(4.5-.135*(y-1603),1605,2.5,7.6)-.9*b(0,1607,2.8,7)
 const mouth=6.8*b(0,1595,25,12.5)+(traits.features?.volume??0)*2.64*b(0,1594,21,10.8)-(1.24+.17*pad)*b(23.7,1593+lipTilt(x,traits),4.2,2.7)
  -(.85+.2*pad)*b(fold,1608,3.2,14)-2.1*b(0,1579,16,4.4)+2.9*g(x-jawCenter(y,traits),18)*g(y-1565,10)
  -1.4*b(20,1576,7,8)
 const mandible=traits.chin*(3.6*b(0,1563,19,11)+1.9*b(12,1563,9,9))
  -1.65*b(21,1570,7,10)-1.35*b(0,1578,15,4.6)-.72*b(0,1561,3.7,6.2)
 const tearTrough=1653-.46*(a-18)+.016*(a-18)**2+.54*pad
 const arch=-.95*b(27,tearTrough,15,3.1)+.9*b(32,tearTrough+3,15,3.2)
  -.92*b(28,1669-.013*(a-32)**2+.55*archHeight,13,1.7)
 const forehead=y+.0017*x*x+.4*sin(.26*x)+.25*sin(.48*x+.3)
 const lines=-.24*g(a,33)*(g(forehead-1693,1.1)+.74*g(forehead-1700,1.25))
  -.32*b(42,1647+.022*(a-35)**2,10,1.1)-.22*b(51,1658-.45*(a-48),7,.98)
 const sculpt=traits.film?filmRelief(a,y,traits,pad)+lines*1.26*traits.film.maturity:0
 if(traits.film){
  // A continuous cheek pad rounds the transition from the zygoma into
  // the jaw. Keep the lid rims and mouth seam on the same surface.
  const d=traits.film.definition
  const tissue=(2.9-1.4*d)*b(47,1609,21,26)+1.4*b(61,1677,17,27)
   +1.1*b(31,1643,22,14)-1.45*b(34,1651,17,6)-1.3*b(26,1675,28,9)
  return malar*.77+eye+nose(x,y,traits)+philtrum*.65+mouth*.82+mandible*.48+
   .69*arch+.52*lines+.36*pad*b(34,1643,19,20)+.53*sculpt+tissue
 }
 return malar+eye+nose(x,y,traits)+philtrum+mouth+mandible+arch+lines+.48*pad*b(34,1643,19,20)+sculpt
}

export function portraitSkin(root,scale,traits=portraitTraits.oval,meshes=root.children){
 const film=traits.film
 for(const obj of meshes){
  const mat=obj.material
  if(mat.name==='Lips'){
   mat.userData.formaPortrait='lip-v1'
   mat.userData.formaLipTilt=traits.cheek
   if(traits.features)mat.userData.formaFeatures=traits.features
   if(traits.complexion)mat.userData.formaLipSurface=1
   if(film){
    mat.userData.formaFilmMoisture=film.sweat
    mat.userData.formaWear=film.maturity
   }
   mat.roughness=.545-.15*(film?.sweat??0)
   const upper=obj.name==='Upper lip'
   tint(obj,i=>{
    const v=Math.floor(i/61)/8,u=(i%61)/60
    const x=u*48-24,a=abs(x),corner=ease(15,24,a)
    const fan=x*(1+.055*v)+.17*sin(x*.87+v)
    const line=g(sin(fan*1.21+sin(x*.45)),.36)
    // Darker moist tissue at contact, fine grooves through the cushions,
    // then a mottled transition back to the neighbouring skin colour.
    const edge=.92-.18*corner+.064*sin(x*.67)+.06*(noise(i%61)-.5)
    const pigment=ease(edge,upper?.42:.29,v)*(1-.59*corner)
    const shade=traits.complexion?1-.068*corner:.88-.06*noise(i)-.22*corner
    const tissue=(upper?.8:.96)*(.54+.46*ease(0,.36,v))*(1-.38*corner)
     *(1-.12*line-.033*noise(i%61)-.035*noise(i))
    const blush=film?.12*(1-film.maturity)*(film.beard==='none'?1:.26):0
    if(traits.complexion){
     // The skin atlas already contains the ambient colour at this point.
     // Fade only the local vermilion and keep the outer edge neutral.
     const dye=ease(.987,.42,v)*(.43+.57*pigment)*(1-.55*corner)
     const value=tissue*(upper?1.13:1.03)
     return [mix(shade,value*(1+blush),dye),mix(shade,value*(.49+.19*v-blush),dye),
      mix(shade,value*(.64+.19*v),dye)]
    }
    return [mix(shade,tissue*(1+blush),pigment),mix(shade*.94,tissue*(.59+.11*v-blush),pigment),
     mix(shade*.95,tissue*(.72+.12*v),pigment)]
   })
   continue
  }
  if(mat.name!=='Skin')continue
  mat.userData.formaPortrait='skin-v1'
  if(traits.complexion)mat.userData.formaSkinDetail=1
  if(film){
   mat.userData.formaFilmMoisture=film.sweat
   if(obj.name==='Head sculpt')obj.userData.formaSkin={
    maturity:film.maturity,freckles:film.freckles,vascularity:film.vascularity,sweat:film.sweat
   }
  }
  mat.roughness=.53-.11*(film?.sweat??0)
  if(obj.geometry.attributes.color)continue
  const head=obj.name==='Head sculpt',lid=obj.name.endsWith('eyelid')
  const nasal=noseShade(obj.geometry)
  if(head&&traits.complexion)obj.userData.formaComplexion=traits.complexion
  tint(obj,(i,p)=>{
   const x=p.getX(i)/scale,y=p.getY(i)/scale,z=p.getZ(i)/scale,a=abs(x)
   const fleck=traits.complexion&&(head||lid)?.031:noise(i)*.068+.025*sin(.61*x+.36*y)*sin(.49*y-.23*z)
   if(lid){
    const row=Math.floor(i/37)/12,upper=obj.name.includes('upper'),u=(i%37)/36
    const fold=foldAt(u,Math.sign(x),traits)
    const edge=g(row,.09),inner=g(a-19.7,2.4)
    const shadow=upper?.24*g(row-fold,.107)+.51*edge:.11*g(row-.39,.25)+.135*edge
    const orbit=.235*g(a-31,22)*g(y-1660,12)+.063*g(a-35,19)*g(y-1649,6)
     +.112*g(a-32,21)*g(y-1644,8.5)
    const c=.963-orbit-shadow-.49*fleck-.09*inner
    return [c+.088*edge,c*(.926-.078*edge-.12*inner),c*(.955-.061*edge-.062*inner)]
   }
   const front=ease(-5,60,z)
   const tone=.985-fleck-.033*g(y-1538,35)
   if(!head||!front){
    if(film&&a>200){
     // A faint, meandering vein on the exposed forearm, independent of
     // hand pose. Low-frequency colour variation continues to the fingers.
     const route=z-26-8*sin(.025*y)-6*sin(.041*a+.5)
     const vein=film.vascularity*(g(route,4)+.36*g(route+23,6))*g(y-998,130)
     const flush=film.sweat*(.06+.02*sin(.27*y))
     return [tone*(1-.16*vein),tone*(.98-flush-.056*vein),tone*(.97-.4*flush)]
    }
    return [tone,tone*.98,tone*.97]
   }
   const b=(cx,cy,w,h)=>g(a-cx,w)*g(y-cy,h)
   const flush=traits.complexion?0:.145*b(40,1626+.35*(a-40),25,18)+.027*b(32,1614,13,16)
    +.15*b(0,1624,14,11)+.07*b(0,1571,24,12)
   const eye=b(31,1660,22,12),cheek=b(35,1649,19,6)
   const [na,ny]=nasalPoint(x,y,traits)
   const crease=(nasal?0:g(na-19.5,3)*g(ny-1620,6))+.56*b(19.5+9*ease(1624,1592,y)+.62*traits.cheek*Math.sign(x),1607,3,12)
   const brow=b(32,1673.8+3*sin((a-12)/45*PI)-.06*(a-12)+browHeight(x,traits),21,3.6)
   let beard=ease(1622,1587,y)*ease(1550,1562,y)*(.3+.7*ease(16,37,a))
   if(film){
    const shade=film.beard==='stubble'?.94:1.76
    const density=facialGrowth(a,y,film.beard)
    beard=.11*beard+shade*density*(.82+.24*noise(i+701))
   }
   const mark=traits.complexion?0:.26*b(30,1638,30,14)*noise(i+77)**26
   // These shadows travel with the eyelid UVs through the blink.
   let lidShadow=0
   if(a>=17&&a<=47&&y>1646&&y<1673){
    const u=(a-17)/30,{axis,top,bottom,span,arch}=lidSection(u,Math.sign(x),traits.features)
    const fold=foldAt(u,Math.sign(x),traits)
    const d=y-axis-top
    const crease=traits.features?.fold??0
    lidShadow=arch*(.34*g(d,.84)+(.19+.07*crease)*g(d-9*span*fold,1.1)+.115*g(y-axis-bottom,.89))
   }
   const shade=front*(.235*eye+.063*cheek+.145*crease+.32*brow+.15*beard+mark+lidShadow*(traits.complexion?.69:1))
   const depth=(nasal?nasal[i]:1-.91*ease(.08,.82,nostril(na,ny)))-.28*b(24,1594+lipTilt(x,traits),3,2)
   const c=(tone-shade)*depth
   return [c-.04*beard,c*(1-front*(flush+.09*eye+.04*cheek)),c*(1-front*(.77*flush+.06*eye-.04*beard))]
  })
 }
}

// The pinna is a closed shell facing forwards and laterally. The outer fold
// wraps around the back instead of ending in a tube hovering over the lobe.
function pinna(side,shift,tag,skin,sheet,traits){
 const n=72,m=40
 const ear=sheet(tag+'ear',skin,n,m,(u,v)=>{
  const a=u*2*PI,depth=sin(v*PI),out=cos(v*PI)
  const r=.001+.999*depth,s=r*sin(a),t=r*cos(a)
  const helix=g(r-.865,.106)*ease(-.89,-.39,t)*ease(-.8,-.35,s+t)
  const root=g(t-.14+.19*(s+.08),.08)*g(s+.32,.33)
  // The antihelix divides into two unequal branches above the concha.
  const ridge=g(s-.36+1.15*(t-.02)**2,.175)*ease(-.64,-.3,t)*ease(.71,.4,t)
  const fork=g(t-.29+.13*s,.074)*g(s+.035,.37)
  const concha=g(s+.06,.32)*g(t+.09,.33)
  const tragus=g(s+.45,.136)*g(t+.15,.17)
  const lobe=g(t+.78,.23)*g(s,.48)
  const fold=4.7*helix+2.4*root+3.3*ridge+2.3*fork-3.15*concha+4.5*tragus+2.1*lobe
  const rim=traits.film?.definition??0,age=traits.film?.maturity??0
  const upper=1.17*g(t-.45,.15)*g(s-.35,.29)-.7*g(t-.41,.15)*g(s-.13,.19)
  const lift=out>0?out*3.3+(fold+rim*(upper-.92*concha+.74*tragus))*ease(0,.29,out):out*7
  const back=s*(15.6+2.7*t)+5*t
  const tilt=side*traits.brow
  return [side*(77.2+shift+back*.46+lift*.89+.9*t-1.86*ease(-.35,-.93,t)),1640+.92*tilt+(30-.38*tilt)*t-3.7*age*ease(-.52,-1,t),3.6-back*.89+lift*.46+.8*t*tilt]
 },{ring:true,caps:true,flip:side<0})
 tint(ear,i=>{
  const t=cos(2*PI*i/n),s=sin(2*PI*i/n),r=sin(PI*Math.min(m,Math.floor(i/n))/m)
  const c=.95-.56*g(s*r+.08,.3)*g(t*r+.1,.32)-.18*g(r-.68,.11)
  return [c,c*.8,c*.8]
 })
}

// Eyebrows and both rows of lashes share the rig's Brows material and follow its
// expression targets. Each tapered strip has its own arch, width and shade.
function fibers(tag,side,face,margin,brow,mesh,traits,skin,beard,head){
 const film=traits.film
 const points=[],colors=[],indices=[],uv=[]
 const strand=(point,r,value,steps=4)=>{
  const start=points.length/3
  for(let j=0;j<=steps;j++){
   const t=j/steps,half=r*(1-.91*t**1.55)
   const [x,y,z]=point(t),[xx,yy]=point(t+.005)
   const l=Math.hypot(xx-x,yy-y)||1
   for(const d of [-half,half]){
    points.push(x+d*(yy-y)/l,y-d*(xx-x)/l,z)
    if(film)uv.push(t,d<0?0:1)
    const shade=byte(value*(.79+.25*t))
    colors.push(shade,shade,shade)
   }
   const a=start+2*j
   if(j)indices.push(a-2,a-1,a,a,a-1,a+1)
  }
 }
 function emit(name,material){
  const geometry=new BufferGeometry()
  geometry.setAttribute('position',new Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new Uint8BufferAttribute(colors,3,true))
  if(film&&material!==skin){
   geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
   material.userData.formaFilmFiber=1
   material.roughness=.59
  }
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  mesh(tag+name,geometry,material)
  points.length=colors.length=indices.length=uv.length=0
 }
 const brows=film?Math.round(235+490*film.lashes):385
 for(let i=0;i<brows;i++){
  const u=noise(i+side*720),x=10.5+43*u+(noise(i+371)-.5)*4.4
  const tilt=side*traits.brow
  const dy=6.4*(noise(i+82)-.5)*(1-.59*u+.09*tilt*g(u-.57,.27))
  // Inner hairs grow upwards. Opposing fans meet along the ridge, then
  // sweep outwards into a tapered tail. Vary the bend within each fan.
  const rise=2.6-4.1*u+3.25*(noise(i+110)-.46)-.29*dy-.73*tilt*ease(.53,1,u)
  const shift=.6+4.2*ease(.02,.62,u)+2.65*noise(i+44)
  const fine=noise(i+side*1651)<.19+.27*ease(.61,.95,u)
  const reach=fine?.53+.29*noise(i+330):1
  strand(t=>{
   t*=reach
   const a=x+shift*t
   const y=1673.55+3.27*sin(PI*(a-15)/45)-.023*(a-12)+dy+rise*t+(.23+.72*noise(i+74))*sin(t*PI)+browHeight(side*a,traits)
   return [side*a,y,face(side*a,y)-.028+t*(.15+.18*noise(i+399))+.46*sin(t*PI)]
  },(fine?.027+.024*noise(i):.052+.052*noise(i+60))*(.64+.36*sin(PI*u)),.42+.56*noise(i+159))
 }
 const top=film?Math.round(55+85*film.lashes):77,bottom=film?Math.round(22+47*film.lashes):28
 for(let i=0;i<top+bottom;i++){
  const upper=i<top
  const id=i+side*240,phase=(upper?i:i-top)+.82*noise(id)
  const cluster=sin(phase*1.71+.75*sin(.81*phase+.5*side))
  const u=.135+.79*(phase+(traits.features?.41:.27)*cluster)/(upper?top:bottom)
  const [x,y,z]=margin(u,upper)
  const length=(2.3+4.9*sin(PI*u)**.65)*(.62+.51*noise(id+275))*(upper?1:.48)
   *(traits.features?(.79+.24*sin(u*PI))*(.89+.19*(film?.lashes??.56)):1)
  const curl=upper?.30+.23*noise(id+173):-.14-.17*noise(id+173)
  const fan=(u-.36)*.82+(traits.features?.236:.14)*(noise(id+351)-.5)
  strand(t=>[x+side*(fan*t*length-.29*cluster*t*t),y+length*t*(upper?.9*t-curl:curl-.37*t),z+length*t*(1-.26*t)],
   ((upper?.064:.031)+.035*noise(id+161))*(traits.features?(upper?.85:.62):1),upper?.39:.75)
 }
 brow.side=DoubleSide
 brow.vertexColors=true
 emit('brow',brow)

 if(beard){
  // Grow each short fibre on the same deformed surface as the face.
  // Keep the sides clear of the silhouette and the centre off the lips.
  const short=film.beard==='short',moustache=film.beard==='moustache'
  const count=moustache?845:short?6120:2130
  for(let i=0;i<count;i++){
   const id=i+side*3917,u=noise(id),v=noise(id+53)
   const upper=i<(moustache?count:short?650:340)
   const y=upper?1599.8+v*(14-5*u):1554+74*v
   const width=head(y)[1]-3
   const x=upper?.03+23.4*u:width*u
   const density=facialGrowth(x,y,film.beard)
   if(!density||(!upper&&x<23&&y>1590)||noise(id+6)>density**.68)continue
   const origin=side*x+jawCenter(y,traits),z=face(origin,y)
   if(z<26)continue
   const length=(film.beard==='stubble'?1.28:upper?5.2:7.4)*(.43+1.05*noise(id+723))*(.48+.52*density)
   const flow=upper?.58-.22*u:.27-u*.58+.13*sin(.24*x+.15*y)
   const lean=side*length*(flow+.32*(noise(id+404)-.5))
   const fall=length*(upper?.7:.89),lift=length*(.33+.38*noise(id+450))
   const end=face(origin+lean,y-fall)
   const drop=max(-.43*length,min(.73*length,end-z))
   const curl=(noise(id+132)-.5)*.6
   strand(t=>{
    const a=origin+lean*t+curl*sin(PI*t),h=y-fall*t
    return [a,h,z-.08+(lift+drop)*t+lift*.4*sin(PI*t)]
   },.067+.073*noise(id+117),.44+.55*noise(id+147),short||moustache?4:2)
  }
  beard.side=DoubleSide
  beard.vertexColors=true
  emit('beard',beard)
 }

 // Short, low-contrast facial down follows the skin's cheek and jaw
 // targets. Keep it out of the eyelash and lip controls, even on a smile.
 // The finer cheek hairs follow the outward sweep toward the jawline.
 for(let i=0;i<480;i++){
  const id=i+side*960,chin=i<120
  const y=chin?1562+16*noise(id):1583+54*noise(id)
  const x=chin?27*noise(id+537):32+(13+16*ease(1584,1622,y))*noise(id+537)
  const down=chin?.32+.36*noise(id+50):.47+.62*noise(id+50)
  const lean=down*(.36*sin(.15*x+.08*y)+.54*noise(id+209))
  const lift=.12+.21*noise(id+105)
  // Shorten the projected sweep where the cheek turns away in profile.
  const dz=face(side*(x+lean),y-down)-face(side*x,y)
  const reach=min(1,1.32/Math.hypot(lean,down,dz))
  strand(t=>{
   const a=side*(x+lean*t*reach),h=y-t*down*reach
   return [a,h,face(a,h)-.035+lift*t+.076*sin(PI*t)]
  },.016+.015*noise(id+321),(chin?.46:.72)+.24*noise(id+409),2)
 }
 emit('facial down',skin)
}

export const portraitBrowColor=hairColor=>new Color(hairColor).lerp(new Color('#51352a'),.31)

export function portraitFeatures({side,tag,face,earShift,skin,brow,white,iris,lash,eyes,hairColor,sheet,mesh,traits,beard,head}){
 pinna(side,earShift,tag,skin,sheet,traits)
 for(const mat of [skin,brow,white,iris,lash])mat.userData.formaEye='cornea-v3'
 brow.color.copy(portraitBrowColor(hairColor))
 white.color.set('#9a9996')
 white.roughness=.222
 iris.roughness=.118
 lash.roughness=.112
 for(const m of [iris,lash,white])m.userData.formaOptics='eye-v1'
 // Generic viewers use the dark pupil. The optical pass shades both
 // disks with the same refracted lookup so the pupil can move across it.
 lash.userData.formaIrisTint=iris.color.set(eyes).toArray()
 lash.color.set('#100e0d')
 const arch=u=>lidSection(u,side,traits.features).arch
 const lid=(u,v)=>{
  const {axis,top,bottom}=lidSection(u,side,traits.features)
  return axis+mix(bottom,top,v)
 }
 // Two spherical arcs meet at the limbus. Continue the sclera along
 // its tangent into the corners, where the lid opening exceeds the globe.
 const cx=irisCenter,cy=eyeHeight(side),center=face(side*cx,1659.4)+8.82
 const globe=(u,y,d=0)=>{
  const x=17+30*u,skinDepth=face(side*x,y)
  const dy=y-cy,surface=center+globeDepth(x,y,side)
  // The small pink caruncle sits in the wet recess beside the nose.
  const duct=center-2.85+.13*(x-24)-.031*dy*dy+.59*g(x-20,1.35)*g(dy+1.4,1.1)-.26*g(x-21.6,.56)
  const rim=mix(duct,surface,ease(20.5,25,x))
  const z=mix(skinDepth+.12,max(skinDepth+.41,rim),ease(0,.45,arch(u)))
  return [side*x,y,z+d]
 }
 const eye=(u,v,d)=>globe(u,lid(u,v),d)
 // The blink rolls the upper rim 0.47 mm further forward than the lower
 // rim at the iris. Fit both depths to the same contact line when shut.
 const margin=(u,upper)=>{
  const [x,top,zu]=eye(u,1),[,bottom,zl]=eye(u,0)
  const delta=.47*arch(u)
  const depth=max(zu+delta,zl)+.16+.36*arch(u)
  return [x,upper?top:bottom,upper?depth-delta:depth]
 }
 // Concentrate rows along the lid margins. The meniscus has real
 // curvature, so the narrow glint follows scene lights in an opaque GLB.
 const aperture=v=>v-.093*sin(2*PI*v)
 const sclera=sheet(tag+'eye',white,72,22,(u,v)=>{
  const t=aperture(v),wet=(.285+.1*g(u-.21,.12)+.018*sin(31*u))*g(t,.024)+.13*g(1-t,.029)
  return eye(u,t,wet*arch(u))
 },{flip:side<0})
 const tearUV=new Float32Array(73*23*2)
 for(let i=0;i<73*23;i++)tearUV.set([i%73/72,aperture(Math.floor(i/73)/22)],i*2)
 sclera.geometry.setAttribute('uv',new Float32BufferAttribute(tearUV,2))
 tint(sclera,i=>{
  const u=i%73/72,v=aperture(Math.floor(i/73)/22)
  const edge=.44*g(u,.24)+.47*g(1-u,.27)
  const tear=ease(.173,.091,u+.024*sin(v*PI))+.34*ease(.84,.99,u)
  const rim=.43*g(v,.041)+.42*g(1-v,.09)
  const path=16*v+8*u+.63*sin(29*u+side)
  const vessel=edge*(.64*g(sin(path),.27)+.3*g(sin(path+7*u),.18))
  const distance=Math.hypot(17+30*u-cx,lid(u,v)-cy)
  const c=.83-edge-.48*g(1-v,.39)-.14*g(v,.15)-.32*g(distance-limbus,.84)
   +(traits.film?.12*g(v-.55,.44):0)
  return [c+edge*.40+.09*rim+.12*vessel,c*(1-.56*tear-rim-vessel),c*(1-.53*tear-.73*rim-.8*vessel)]
 })
 function disk(mat,label,r,d,n,m){
  // Continue the round iris beneath both lids. A wide eye reveals the
  // hidden part without stretching the pupil or cutting off the limbus.
  const obj=sheet(tag+label,mat,n,m,(u,v)=>{
   const t=r*(.002+.998*v)
   return globe((cx-17+t*sin(2*PI*u))/30,cy+t*cos(2*PI*u),d)
  },{ring:true,flip:side<0})
  // Project both disks into one signed, planar 11.8 mm aperture. The
  // viewer reconstructs the optical axis in the animated eye's frame.
  const uv=new Float32Array(n*(m+1)*2)
  for(let i=0;i<n*(m+1);i++){
   const t=r*(.002+.998*Math.floor(i/n)/m)/(2*limbus),theta=2*PI*(i%n)/n
   uv[2*i]=.5+side*t*sin(theta)
   uv[2*i+1]=.5-t*cos(theta)
  }
  obj.geometry.setAttribute('uv',new Float32BufferAttribute(uv,2))
  if(mat===iris)tint(obj,i=>{
   const theta=2*PI*(i%n)/n,v=Math.floor(i/n)/m
   const ray=noise(i%n+side*800)
   const fiber=.43*ray+.13*noise(i+side*100)+.11*sin(18*theta+v*6)+.08*cos(39*theta-4*v)
   const fold=.54+.045*sin(12*theta)+.055*ray
   const crypt=g(v-fold,.073)*ease(.4,.95,ray)
   const limbal=.85+.023*sin(16*theta)+.034*ray
   const ring=(1-.74*ease(limbal-.06,1,v))*(.24+.76*ease(.39,.52,v))
   const lidShade=1-.72*ease(-.19,.73,cos(theta)*v)
   const light=(.42+fiber)*ring*lidShade*(1-.64*crypt)
   const amber=g(v-fold+.054,.079)*(.12+.29*ray)*lidShade
   if(traits.features){
    const inner=ease(.26,.49,v)*ease(.9,.57,v)
    const cloud=sin(6*theta+1.4*v)*cos(14*theta-2.6*v)
    const streak=sin(57*theta+.63*sin(theta*13+v*9)+3*v)
    const mottled=light*(1+.19*cloud+.21*streak+.21*inner*ray)
    const spot=amber*(.58+.72*noise(i%n+18))
    return [mottled+spot,mottled*(.94+.054*inner)+.17*spot,mottled*(1-.18*inner)-.16*spot]
   }
   return [light+amber,light*.94+.1*amber,light-.2*amber]
  })
 }
 disk(iris,'iris',limbus,.064,144,24)
 disk(lash,'pupil',2.39,.12,72,8)
 for(const upper of [0,1]){
  sheet(tag+(upper?'upper':'lower')+' eyelid',skin,36,12,(u,v)=>{
   const [x,y,z]=margin(u,upper)
   const yy=y+(upper?9:-9.6)*v*lidSection(u,side,traits.features).span
   const inner=face(x,yy)
   // Vary lid fullness and the fold, preserving the shared contact rim
   // and all 37 columns used by the blink and cheek targets.
   const tilt=side*traits.brow
   const fold=foldAt(u,side,traits)
   const crease=traits.features?.fold??0
   const ridge=upper?(.75-.13*tilt+.15*crease)*g(v-.25,.18)-(.52+.26*crease)*g(v-fold,.092)+(.57+.22*crease)*g(v-fold-.13,.13)
    :(.42+.09*tilt)*g(v-.18,.19)+.25*g(v-.49,.23)
   // A rolled lip at the lashes fades into the orbital surface. Using
   // the same local depth on both sides of the fold avoids a second rim.
   const blend=ease(.04,.92,v)
   const rim=mix(z,inner,blend)+(.57*upper+.18)*sin(PI*min(1,6*v))*arch(u)
   const outer=traits.features?(.27+.17*crease)*g(u-.73,.29)*g(v-.55,.25):0
   const pad=arch(u)*(ridge+outer)*ease(0,.12,v)*ease(.95,.74,v)
   let surface=max(rim+pad,inner+.13*ease(.87,.54,v))-.12*ease(.73,1,v)
   if(traits.features){
    // Close the tiny free edge at either canthus. Let the lash margin
    // stay forward of the globe as the rest of the lid turns into skin.
    const ends=1-ease(0,.142,min(u,1-u))
    surface=mix(surface,inner-.17,ends*ease(.02,.54,v))
    const edge=upper?g(v-.23,.18):g(v-.145,.145)
    surface+=arch(u)*(.31*edge-.12*g(v-.59,.2))*ease(0,.11,v)*ease(.8,.54,v)
   }
   return [x,yy,surface]
  },{flip:(upper?1:-1)!==side})
 }
 fibers(tag,side,face,margin,brow,mesh,traits,skin,beard,head)
}
