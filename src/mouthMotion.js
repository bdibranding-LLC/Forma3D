// All distances are millimetres in the unscaled head frame.
const {abs,max,min,sign,exp}=Math
export const jawShift=3
export const jawAdvance=4.35
function smooth(a,b,v){
 const t=max(0,min(1,(v-a)/(b-a)))
 return t*t*(3-2*t)
}

// The Studio meshes have different lip contact lines, even before sculpting.
// A fixed horizontal cut through the lip pulls the moustache into the mouth.
export function lipLine(mode,a){
 if(mode==='matched')return 1585.95+.6*smooth(0,5,a)-.4*smooth(6,11,a)-4.9*smooth(10,29,a)
 if(mode==='relaxed')return 1583.1+.5*smooth(0,5,a)-.9*smooth(5,15,a)-3.2*smooth(15,24,a)
 if(mode==='previous')return 1583.35+.2*smooth(0,5,a)-6.2*smooth(5,27,a)
 return 1592+1.9*(a/24)**2+.8*exp(-((a/4)**2))
}

export const lipOffset=(x,tilt)=>.5*tilt*sign(x)*smooth(9,24,abs(x))

export function mouth(put,part,x,y,z,mode,lower,portrait=false,offset=0){
 const a=abs(x),side=x>0?'Left':'Right',dir=sign(x),dy=y-lipLine(mode,a)-offset
 const front=smooth(28,76,z),height=abs(dy)
 const beard=part.startsWith('Beard')||part.startsWith('mustache')
 const lip=front*smooth(36,18,a)*smooth(19,6,height)
 const corner=front*smooth(52,25,a)*smooth(28,4,height)*smooth(0,26,a)
 const cheek=front*smooth(14,35,a)*smooth(66,40,a)*smooth(31,4,abs(dy-20))*smooth(1644,1617,y)
 // Lift the pad of the cheek while folding the line from the nose into the
 // corner. The vermilion rolls back slightly as it stretches over the teeth.
 const fold=smooth(9,1,abs(a-(26-.51*dy)))*smooth(-6,4,dy)*smooth(26,15,dy)*front
 const lift=mode?10.1:8.35
 if(!portrait){
  put('mouthSmile'+side,dir*(4.6*corner+1.4*cheek),lift*corner+4.1*cheek,2.65*cheek-3*corner-1.45*fold)
  put('mouthFrown'+side,dir*.85*corner,-5.45*corner-.7*cheek,.85*corner)
  put('cheekSquint'+side,-dir*.55*cheek,3.6*cheek,2.5*cheek)
 }
 put('mouthStretch'+side,dir*5.5*corner,-.85*corner,-2.7*corner)
 put('mouthPucker',-.29*x*lip,.09*dy*lip,6.6*lip)
 put('mouthFunnel',-.18*x*lip,.32*dy*lip,4.2*lip)

 // The dimple pulls the corner back into the cheek. The sneer lifts the
 // wing of the nose and the skin above the upper lip on just one side.
 const dimple=front*smooth(15,1,abs(a-29))*smooth(14,2,abs(dy-1))
 const alar=front*smooth(0,8,a)*smooth(31,15,a)*smooth(0,19,dy)*smooth(1643,1620,y)
 put('mouthDimple'+side,dir*1.35*dimple,.65*dimple,-1.85*dimple)
 put('noseSneer'+side,-dir*.65*alar,2.8*alar,1.15*alar)

 // Slide the lips along the dental arch independently of the mandible.
 // Retreat on the leading side and advance slightly on the trailing side.
 put('mouthLeft',3.8*lip,0,-.06*x*lip)
 put('mouthRight',-3.8*lip,0,.06*x*lip)

 // Hinge about a point underneath the ear. Keep the lower rim with the
 // jaw at the centre but blend the corners into a common cheek movement.
 const neck=beard?1:smooth(-104,-49,dy)
 const chin=smooth(0,76,z)*smooth(74,43,a)*neck
 const aperture=max(0,1-(a/24)**2)**.72
 const sheet=part==='Lips'
 const bottom=sheet?Number(lower):smooth(.85,-.85,dy)
 const opening=aperture*bottom+(1-aperture)*smooth(9,-19,dy)
 const hinge=chin*opening
 const depth=z-(mode?26:9)
 // The lower lip rides on the incisors as the jaw drops. Blend this
 // support out through the mental fold, leaving the chin on the hinge.
 const support=portrait?3.8*smooth(19,6,a)*smooth(15,3,height):0
 const drop=-.245*depth-.03*(y-1611)+support
 const retreat=.245*(y-1611)-.03*depth+1.65
 put('jawOpen',-x*.024*hinge,drop*hinge,retreat*hinge)
 // The lower teeth and chin move together. Blend across the contact line
 // so the two lip sheets still meet during closed-mouth side movements.
 const slide=chin*smooth(8,-8,dy)
 const lateral=jawShift*slide
 put('jawLeft',lateral,0,0)
 put('jawRight',-lateral,0,0)
 if(portrait)put('jawForward',0,0,jawAdvance*slide)

 // Upper and lower lips can articulate separately from the mandible.
 // Crossfade the two sides at the philtrum so speech has no centre split.
 const band=aperture*lip,weight=smooth(-11,11,x)
 if(band){
  const high=band*(1-bottom)*(portrait?6.8+.55*smooth(0,8,a):4.5+1.6*smooth(0,9,a))
  const low=band*bottom*(4+1.1*smooth(0,9,a))
  // Rolls turn the coloured lip inward, presses compress it toward the
  // seam and slightly out. Both keep the lip contact line at dy = 0.
  const roll=band*exp(-((dy/6)**2)),upper=smooth(-1.8,1.8,dy)
  put('mouthRollUpper',0,-.38*dy*roll*upper,-1.75*roll*upper)
  put('mouthRollLower',0,-.38*dy*roll*(1-upper),-1.75*roll*(1-upper))
  for(const [name,mix] of [['Left',weight],['Right',1-weight]]){
   put('mouthUpperUp'+name,0,mix*high,-.27*mix*high)
   put('mouthLowerDown'+name,0,-mix*low,-.18*mix*low)
   put('mouthPress'+name,0,-.26*dy*mix*band,.85*mix*band)
  }
  put('mouthClose',0,(bottom-.21)*19*band,2.4*band)
 }
 // Each generated face has a continuous outer surface. Pull only the hidden
 // seam behind the teeth as the lips part, independently of the jaw angle.
 if(part==='Creases'&&height<2&&a<25){
  put('lipAperture',0,0,-(3+26*smooth(24,20,a)))
  return
 }
 if(!band||beard)return
 let recess=0
 if(part==='Skin'){
  const rim=2.15+(dy>0?1.05:1.9)*aperture
  recess=29*smooth(rim,1.5,height)*smooth(23,16,a)
  if(portrait){
   // The skin sheet continues behind the oral cavity. Tuck it around
   // the curved arch all the way to the lip corners, even in profile.
   const width=smooth(24,16.75,a)
   recess=26*width*smooth(.85+2.3*width,.34,height)
  }
 }
 if(mode&&part.endsWith('Head'))recess=26*smooth(2.45,1.05,height)*smooth(24,17,a)
 if(mode&&part.endsWith('Mouth'))recess=28*smooth(14,6,height)
 put('lipAperture',0,0,-recess*front)
}

export function lipAperture(face){
 const rise=((face.mouthUpperUpLeft??0)+(face.mouthUpperUpRight??0))*2.5
 const fall=((face.mouthLowerDownLeft??0)+(face.mouthLowerDownRight??0))*2
 const gap=21*(face.jawOpen??0)-19*(face.mouthClose??0)+rise+fall
 return smooth(.05,2.7,gap)
}
