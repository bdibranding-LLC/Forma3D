const clamp=x=>Math.min(1,Math.max(0,x))
const ramp=(a,b,x)=>{
 const u=clamp((x-a)/(b-a))
 return u*u*(3-2*u)
}

// Sample a small patch strictly between the inner lip contours. Turn the
// patch upright first so the centroid stays in the performer's frame.
export function mouthPatch(pixels){
 let mass=0,xSum=0,ySum=0
 for(let row=0;row<12;row++)for(let col=0;col<24;col++){
  const i=(row*24+col)*4,r=pixels[i],g=pixels[i+1],b=pixels[i+2]
  const x=(col+.5)/12-1,y=(row+.5)/12
  // Ignore teeth, the dark cavity, and the corners near the lip itself.
  if(y<.12*x*x||y>1-.14*x*x)continue
  const weight=ramp(62,126,r)*ramp(.14,.38,(r-g)/(r+1))*ramp(.04,.26,(r-b)/(r+1))*
   ramp(-28,0,b-g)*ramp(250,218,g)
  mass+=weight;xSum+=weight*x;ySum+=weight*y
 }
 const visible=ramp(.12,.52,mass/(24*12))
 return {visible,side:mass?xSum/mass:0,height:mass?1-ySum/mass:0}
}

export function mouthEvidence(frame,points,ctx,tongue){
 const {width:w,height:h}=frame
 const point=id=>[points[id].x*w,points[id].y*h]
 const axis=(a,b)=>[point(b)[0]-point(a)[0],point(b)[1]-point(a)[1]]
 const [dx,dy]=axis(61,291),width=Math.hypot(dx,dy)
 const scale=Math.hypot(...axis(33,263))
 if(!(width>1&&scale>1))return null
 const [vx,vy]=axis(13,14)
 const open=Math.max(0,(dx*vy-dy*vx)/width)
 const cue={gap:open/Math.max(width,.42*scale),width:width/scale,quality:ramp(12,46,width)}
 if(!tongue||width<36||open<6)return cue
 const [x,y]=point(13),cos=dx/width,sin=dy/width
 const sx=24/(width*.48),sy=12/(open*.68)
 ctx.save()
 try{
  ctx.clearRect(0,0,24,12)
  ctx.beginPath()
  ctx.rect(0,0,24,12)
  ctx.clip()
  ctx.setTransform(sx*cos,-sy*sin,sx*sin,sy*cos,12-sx*(x*cos+y*sin),sy*(x*sin-y*cos-.16*open))
  ctx.drawImage(frame,0,0)
  Object.assign(cue,mouthPatch(ctx.getImageData(0,0,24,12).data))
 }finally{ctx.restore()}
 return cue
}

export const speechKey=/^(jaw|mouth(?!Smile|Frown|Dimple)|tongue|viseme_)/
const sides=['Left','Right']
const quiet={energy:0,voiced:0,sibilant:0,attack:0,bright:0}

// Face scores and audio features have the same source timestamp. Lip
// contact wins over loud audio, even during a voiced closed-mouth sound.
export function syncPerformance(samples,audio,{face,lipSync,tongue}){
 const widths=samples.filter(s=>s.mouth?.quality>.5).map(s=>s.mouth.width).sort((a,b)=>a-b)
 const neutral=widths[Math.floor(widths.length*.6)]||.52
 return samples.map(({face:s,mouth},i)=>{
  if(!s)return null
  const out={}
  for(const [key,value] of Object.entries(s)){
   if(key.startsWith('tongue'))continue
   if(speechKey.test(key)?lipSync:face)out[key]=value
  }
  if(!lipSync)return out
  const {quality:q=0,gap=0,width=neutral,visible=0,side=0,height=0}=mouth??{}
  const {energy,voiced,sibilant,bright,attack}=audio?.[i]??quiet
  const contact=q*ramp(.054,.012,gap)
  const release=1-contact
  const previous=samples[i-1]?.mouth?.gap??gap,next=samples[i+1]?.mouth?.gap??gap
  const opening=ramp(.012,.14,next-previous)*q
  const closing=ramp(.012,.14,previous-next)*q
  const narrow=ramp(.94,.64,width/neutral)*q
  const wide=ramp(1.04,1.27,width/neutral)*q
  const hiss=energy*sibilant
  const tone=energy*voiced
  const jaw=s.jawOpen??0
  const movement=ramp(.008,.10,Math.max(gap,jaw))
  const gate=release*movement
  const press=contact*Math.max(opening,closing,attack,.45*tone)
  const round=Math.max(s.mouthFunnel??0,s.mouthPucker??0,narrow)
  out.jawOpen=clamp(release*(jaw*(1-.28*hiss)+gate*tone*(.035+.14*(1-q))))
  out.mouthClose=clamp(Math.min(out.jawOpen,(s.mouthClose??0)*(1-.8*q)))
  out.mouthFunnel=clamp(Math.max(s.mouthFunnel??0,narrow*gate*(.46+.24*tone)))
  out.mouthPucker=clamp((s.mouthPucker??0)*(1-.35*out.mouthFunnel))
  out.mouthRollLower=clamp(Math.max(press*.22,((s.mouthRollLower??0)-.18)*q))
  out.mouthRollUpper=clamp(Math.max(press*.16,((s.mouthRollUpper??0)-.14)*q))
  for(const side of sides){
   const key='mouthPress'+side
   out[key]=clamp(Math.max(press,((s[key]??0)-.19)*q*(1-movement)))
   out['mouthStretch'+side]=clamp(Math.max(s['mouthStretch'+side]??0,gate*(.35*wide+.24*hiss)*(1-round)))
   for(const action of ['mouthUpperUp','mouthLowerDown']){
    const name=action+side
    out[name]=clamp(release*(s[name]??0)+gate*hiss*(action==='mouthUpperUp'?.21:.16))
   }
  }

  if(tongue){
   // A visible tip provides lateral and lift cues. Hidden movement is an
   // estimate from constriction, sound and transitions into open vowels.
   const visibleTip=visible*q*ramp(.12,.32,gap)
   const outAmount=visibleTip*ramp(.29,.57,out.jawOpen)*ramp(.25,.6,height)
   const travel=gate*(1-.85*outAmount)
   const lift=travel*clamp(.63*hiss+.30*energy*bright+.43*closing+.28*opening+
    .28*attack+.66*visibleTip*ramp(.32,.68,height))
   out.tongueOut=outAmount
   out.tongueUp=lift
   out.tongueDown=travel*(1-lift)*clamp(.34*out.jawOpen+.15*tone*(1-bright)+.18*visibleTip*(1-height))
   out.tongueLeft=gate*visibleTip*clamp((side-.06)*2.5)
   out.tongueRight=gate*visibleTip*clamp((-side-.06)*2.5)
  }
  // Also feed common imported rigs that expose only vowel/consonant poses.
  const vowel=gate*(1-hiss)*clamp(1.75*out.jawOpen)
  const spread=clamp(Math.max(wide,bright*energy,s.mouthSmileLeft??0,s.mouthSmileRight??0))
  out.viseme_PP=press
  out.viseme_SS=gate*hiss
  out.viseme_aa=vowel*(1-round)*(1-spread)
  out.viseme_E=vowel*(1-round)*spread
  out.viseme_O=vowel*round
  out.viseme_U=gate*round*(1-vowel)
  out.viseme_sil=clamp(1-Math.max(press,gate))
  return out
 })
}
