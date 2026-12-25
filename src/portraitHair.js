import {BufferGeometry,DoubleSide,Float32BufferAttribute,Uint8BufferAttribute,Vector3} from 'three'

const {sin,cos,PI,min,max}=Math
const tau=2*PI

// Tapered ribbons survive ordinary glTF export, skinning and playback.
// All sampling is deterministic in the sculpt's millimetre coordinate system.
export function portraitHair(cut,hair,{mesh,skull,ease,mix,bump,film}){
 let seed=42717
 const random=()=>((seed=(Math.imul(1664525,seed)+1013904223)>>>0)/4294967296)
 const jitter=()=>random()*2-1
 const crop=cut==='crop',sweep=cut==='sweep',bob=cut==='bob',bun=cut==='bun',curls=cut==='curls'
 const positions=[],normals=[],colors=[],indices=[]
 hair.roughness=bun ? .59 : curls ? .70 : .64
 hair.side=DoubleSide
 hair.vertexColors=true
 hair.userData.formaHair='locks-v2'
 function vertex(p,n,value){
  positions.push(p.x,p.y,p.z)
  normals.push(n.x,n.y,n.z)
  const light=Math.round(255*min(1,max(.08,value)))
  colors.push(light,light,light)
 }
 function strip(a,b){
  indices.push(a,a+1,b,b,a+1,b+1)
 }
 // A few short hairs grow in front of the main temporal recesses. Keep the
 // sideburn in front of the ear and expose the helix all the way to the nape.
 function hairline(a){
  const f=cos(a),x=sin(a),asym=sin(7*a+.35)+.9*sin(13*a+1)+.48*sin(23*a)
  if(bob&&film){
   // The parted front opens into layered sides, with longer locks at
   // the jaw. Use the same boundary for the scalp, guides and flyaways.
   const part=cos(a-.21),fringe=1722-16*x*x+4*sin(5*a)
   return mix(1542-22*f+9*sin(5*a)+4*sin(11*a),fringe,ease(.52,.84,part))+asym
  }
  if(bob)return mix(1558-15*f+5*sin(6*a),1704-9*x+5*sin(5*a),ease(.43,.77,f))+asym
  const forehead=1717+9*bump(f-.76,.14)-3.5*bump(x+.052,.15)
  // A rounded patch of shorter hair in front of the ear. Let the fine
  // ends establish the lower edge, rather than a single pointed peak.
  const temple=(f-.322-.005*x)/.081
  const edge=1675-31*bump(f-.31,.088)+3*bump(f,.11)
  const side=crop?mix(edge,1677-(21+1.6*x)*Math.exp(-(temple**4))+2*bump(f,.11),
    ease(.03,.18,f)*ease(.61,.45,f)):edge
  return mix(1609+7*sin(2*a)**2,mix(side,forehead,ease(.32,.70,f)),ease(-.87,-.15,f))+asym
 }
 // Two nested scales of clumping. Compress the spacing between nearby
 // roots and let their tips converge a little further along a shared lock.
 // Use a continuous periodic field so neither the cut nor the part has
 // a seam where the angle passes through zero.
 function clump(a){
  const group=42*a+1.7*sin(11*a+.8)+.88*sin(19*a)
  return .009*sin(group)+.0039*sin(109*a+.9*cos(group)+1.26*sin(17*a))
 }
 function flow(a,t,front,top){
  const crest=.37+.14*sin(3*a+1.2)
  const wave=.068*sin(6*a+.7-4*t)+.033*sin(14*a+1.5*t)
  const part=ease(0,.24,t)*ease(.95,.53,t)
  // A short crop turns around the crown and falls into small, changing
  // waves at the forehead. Longer cuts follow the direction of the part.
  if(crop)return crest*top**4+part*(.042*front+wave*(.36+.64*front))
  if(curls)return .33*wave*part+.14*top**4
  return wave*part*(sweep?1.4:.9)+.14*top**4
 }
 // Map each lock to a continuous scalp path. The asymmetrical sweep opens
 // at a part and rolls back towards the left temple without covering the brow.
 function sample(a,t,depth=1,extra=0,base=hairline(a),cap=false){
  const y=mix(base,1775,t*(2-t)),top=ease(1700,1775,y)
  const f=cos(a),s=sin(a),front=ease(.05,.85,f),part=s-.53
  const turn=sweep ? -.91*ease(1713,1767,y)*(.18+.82*front*ease(.58,-.05,s)):
   bun ? .53*s*top : bob ? .035*sin(3*a+5*t) : curls ? .052*s*top : .13*top+.068*s*ease(0,.32,t)
  // Guide roots converge at the part and spread out as they fall.
  const arc=film&&bob?-.35*sin(2*(a-.21))*ease(1670,1762,y)+.055*sin(y*.047+2*a):0
  const angle=a+turn+arc+(cap?0:flow(a,t,front,top)),[x,,z]=skull(angle,bob?max(1665,y):y)
  const lift=ease(1688,1775,y),radial=cos(lift*PI/2),up=sin(lift*PI/2)
  const n=new Vector3(sin(angle)*radial,up,cos(angle)*radial)
  const wave=(sin(29*a+4*t+.89*cos(13*a))+.56*sin(47*a+9*t)+.47*sin(11*a-6*t))*ease(1,.68,t)
  let volume
  if(crop)volume=2.1+4.5*top+1.7*front+.61*wave
  else if(sweep){
   const rise=ease(1685,1746,y)*ease(1775,1754,y)
   const roll=front*rise*(15-4*s-12*bump(part,.095))
   volume=4+14*top+roll+1.24*wave
  }else if(curls)volume=7+12*ease(1630,1737,y)+1.7*wave
  else if(bob)volume=9+9*ease(1560,1645,y)-6*ease(1710,1775,y)+1.5*wave-7*front*ease(1740,1698,y)
  else volume=4+5*top+.8*wave
  if(bob&&film){
   volume+=4.2*sin(5*a+.04*y)*ease(1730,1620,y)+5*ease(1670,1735,y)
    +front*ease(1700,1732,y)*(6-12*bump(s-.21,.12))*ease(1775,1753,y)
   volume*=mix(1,ease(0,18,y-base),ease(.84,.94,cos(a-.21)))
  }
  const onset=bob?1:ease(-.012,crop ? .058 : .12,t)
  const anchor=bob ? .6 : mix(-.35,.6,ease(-.01,.025,t))
  const p=new Vector3(x,y,z).addScaledVector(n,(anchor+volume*onset)*depth+extra)
  if(sweep)p.x-=9*top
  // Draw the back towards the knot while keeping the frontal roots
  // outside the skull, including the portion swept over the forehead.
  if(bun)p.z-=8*top*mix(ease(.86,-.5,f),1,ease(1750,1775,y))
  return {p,n}
 }

 // Keep the same scalp topology for both rendering and groom binding.
 // Bury the frontal rings under the skin so short hairs can
 // emerge in front of the dense locks without exposing the cap's rim.
 const columns=246,rows=17,crown=new Vector3()
 const fringeRows=crop?[-7,-.5,4.5,7.6,11,16,21,26]:[-6.5,.7,5.8,9.8,14,18,22,26]
 for(let j=0;j<=rows;j++)for(let i=0;i<columns;i++){
  const a=tau*i/columns,t=mix((bob ? .037 : .033)+.008*sin(51*a)+.006*jitter(),1,j/rows)
  // Keep the binding surface smooth across the part and crown. Following
  // the flow of individual locks here would fold the projected scalp.
  const {p,n}=sample(a,t,crop ? .42 : curls ? .49 : .68,0,hairline(a),true)
  if(film&&bob&&j<5){
   const fade=ease(.81,.94,cos(a-.21))*ease(5,1,j)
   // Keep the solid backing under the forehead so the short roots
   // define its visible outline instead of the bottom of the cap.
   const y=hairline(a)+[.5,5,9,15,22][j]+.64*sin(62*a)
   const base=new Vector3(...skull(a,y)).addScaledVector(n,[-2.5,-1.7,-.38,.4,1.6][j])
   p.lerp(base,fade)
  }
  if(!bob&&j<fringeRows.length&&cos(a)>.57){
   const offset=j<3?mix(4+2*j,fringeRows[j],ease(.69,.78,cos(a))):fringeRows[j]
   const y=hairline(a)+offset+.7*sin(51*a)+.6*sin(83*a)
   // Bring the backing forward a few mm under the denser crop roots to
   // avoid isolated slits of illuminated forehead behind the strands.
   const lift=crop&&j===2 ? .085+.17*sin(59*a)+.075*sin(103*a+.9) :
    j<3 ? -.32 : j===3 ? .06+.17*cos(101*a) : .35
   const root=new Vector3(...skull(a,y)).addScaledVector(n,lift)
   const onset=crop?3:4
   // At the temple this boundary is almost vertical. Retain the full
   // depth there to avoid opening a gap over the top of the sideburn.
   p.lerp(root,ease(.57,.73,cos(a))*ease(onset+3,onset,j))
  }
  if(crop&&j<3){
   // The cap near the sideburn should appear gradually through the
   // short hairs. Roll the rim into the head along the local contour.
   const fade=ease(.14,.25,cos(a))*ease(.63,.44,cos(a))
   const y=hairline(a)+[-3,4.5,12][j]+.87*sin(44*a)+.58*cos(66*a)
   const root=new Vector3(...skull(a,y)).addScaledVector(n,[-.38,.19,.52][j])
   p.lerp(root,fade*ease(3,1,j))
  }
  if(j===rows)crown.add(p)
  const streak=(sin(a*86+1.8*sin(23*a)+4*t)+.38*jitter())*ease(1,.48,t)
  n.x+=.19*cos(a)*streak
  n.z-=.19*sin(a)*streak
  vertex(p,n.normalize(),.34+.12*random()+.14*streak)
  if(j){
   const id=j*columns+i,next=j*columns+(i+1)%columns
   indices.push(id-columns,next-columns,id,id,next-columns,next)
  }
 }
 const cap=positions.length/3
 vertex(crown.divideScalar(columns),new Vector3(0,1,0),.45)
 for(let i=0;i<columns;i++)indices.push(rows*columns+i,rows*columns+(i+1)%columns,cap)

 // Construct the strip across the local flow. Tilting normals at its two
 // edges gives a cylindrical highlight without a tube's vertex cost.
 const tangent=new Vector3(),across=new Vector3(),tip=new Vector3(),normal=new Vector3()
 // Store each guide only for a film cut. Its continuous root-to-tip
 // coordinate drives both the anisotropic highlight and the motion mask.
 const guides=film?[]:null
 function strand(steps,width,value,path,tuck=0,loose=false){
  const points=[]
  for(let i=0;i<=steps;i++)points.push(path(i/steps))
  if(guides){
   let distance=0
   for(let i=1;i<=steps;i++)distance+=points[i].p.distanceTo(points[i-1].p)
   const reach=(bob?.61:crop?.12:bun?.105:curls?.225:.315)*ease(1.5,bob?66:32,distance)
   guides.push({start:positions.length/3,steps,width,reach:reach*(loose?1.34:.86)})
  }
  const bend=.12+random()*.24
  for(let i=0;i<=steps;i++){
   const {p,n,taper=1}=points[i],t=i/steps
   tangent.subVectors(points[min(i+1,steps)].p,points[max(i-1,0)].p).normalize()
   across.crossVectors(tangent,n).normalize()
   const r=.5*width*taper*(.14+.86*ease(0,.25,t))*(1-.952*t**2.5)
   const pigment=value*(.66+.34*ease(0,.4,t))
   const index=positions.length/3
   for(const side of [-1,1]){
    tip.copy(p).addScaledVector(across,side*r)
    // Sink the root edge without twisting the rest of the lock. Derive
    // its width and shading from the original tangent above the surface.
    if(!i&&tuck)tip.addScaledVector(n,-tuck)
    normal.copy(n).addScaledVector(across,side*bend).normalize()
    vertex(tip,normal,pigment*(1+side*.095))
   }
   if(i)strip(index-2,index)
  }
 }

 // The shortest hairs originate on the forehead and curve away from a
 // slightly off-center part. Their roots follow the actual head shape.
 function hairlineStrand(a,steps,width,variation,phase){
  a+=.85*clump(a)
  const side=sin(a+.08),front=ease(.32,.76,cos(a))
  const growth=(crop?6.8:10.5)+7*variation+1.45*sin(phase)
  const y=hairline(a)+3.75-6.45*variation**2+(crop?1.4*cos(phase)-1.1*variation**3-1.3*front:0)
  const bend=side*(.086-.056*front)+.038*sin(phase)+.024*sin(3*a)+.044*sin(14*a+.8)
  strand(steps,.073+.30*width,.83+.16*sin(phase),t=>{
   const roll=sweep ? .099*t*t*front*ease(.61,-.12,side) : 0
   const angle=a+t*bend+.034*sin(PI*t)*cos(phase)-roll+(crop ? .028*t*t : 0)
   const h=y+t*growth*(1-.21*t)
   const n=new Vector3(sin(angle),.25,cos(angle)).normalize()
   const lift=-.09+.55*t+(.42+.51*variation)*sin(PI*t)
   const p=new Vector3(...skull(angle,h)).addScaledVector(n,lift)
   return {p,n}
  })
 }

 // A few fine locks slope forwards and down at the temples. Sample the
 // edge once per lock so the steep sideburn contour never hooks a tip.
 function sideburn(a,t,phase,variation){
  const temple=ease(.33,.62,cos(a))
  const angle=a-Math.sign(sin(a))*t*(.018+.058*temple+.023*sin(phase))+.012*sin(PI*t)*cos(phase)
  const y=hairline(a)+4.4-8.9*variation+(1-t)*(8+4*variation)
  const n=new Vector3(sin(angle),.1,cos(angle)).normalize()
  const p=new Vector3(...skull(angle,y)).addScaledVector(n,.09+.64*sin(PI*t)+.35*variation*t)
  return {p,n}
 }

 // Stagger lock origins, then mix in narrow independent wisps that escape
 // from the surface. Shorter hairs soften the boundary against exposed skin.
 const count=crop?8900:sweep?3760:bob?(film?3420:2410):bun?3250:1350
 const steps=crop?4:sweep?9:bob?14:bun?8:4
 for(let i=0;i<count;i++){
  const a=tau*(i+random())/count,f=cos(a)
  const border=random()<(film&&bob?.42:.21),slender=random()<(film&&bob?.67:.42)
  const length=(crop||curls ? .095 : sweep ? .31 : bun ? .33 : .48)*(.68+.76*random())
  let start=border?(bob ? .028 : .016)*jitter():(1-random()**.73)*(1-.58*length)
  const down=bob||!bun&&f<.55
  const drift=(crop ? .021 : .043)*jitter()+(crop ? .022 : .018)*sin(a*3)
  const width=slender ? .16+.27*random() : crop ? .56+random()*.76 : .88+random()*1.48
  const lift=(slender ? .95 : .8)+.23*random(),escape=slender?random()**5*(crop?5.5:8):0
  const curl=jitter()*(crop ? .011 : .021),phase=tau*random(),value=.55+.45*random()
  const frontal=bob?(film?ease(.82,.94,cos(a-.21)):0):ease(.31,.55,f)
  // Longer cuts have fewer ribbons. Reallocate some from the back to the
  // first centimetre of the hairline without growing the geometry budget.
  if(!bob&&!crop&&f<0&&value<.63){
   hairlineStrand(2*(a-PI)/PI,steps,min(.99,width),(.63-value)/.08,phase)
   continue
  }
  if(frontal>.75&&(slender||curls)&&start<.072){
   hairlineStrand(a,steps,min(.43,width),(value-.55)/.45,phase)
   continue
  }
  if(border)start+=frontal*(.026+.039*(.5+.5*cos(phase)))
  const end=min(1,start+length)
  // Evaluate the edge only once. Varying the hairline along a single strand
  // produces hooked tips at the narrow bend over each ear.
  const cluster=clump(a)*(.55+.45*frontal),origin=a+cluster
  const base=hairline(origin+(down?drift:0)+curl*sin(PI*(down?1:0)+phase))
   -(film&&bob?(5+16*ease(.95,.25,f))*sin(phase)**4-8*frontal:0)
  const arc=sin(a*20+1.7*sin(8*a)-4*start)
  const loose=escape*cos(phase)*.012
  const short=crop&&slender&&f>.23&&f<.71&&(border||value<.81)
  strand(steps,width,value*(.94+.13*arc),t=>{
   const u=mix(start,end,down?1-t:t)
   const angle=origin+t*(drift+.45*cluster)+curl*sin(PI*t+phase)+.014*arc*sin(PI*t)+loose*t*t
   const depth=lift-(.38+.36*frontal)*ease(.26,0,t)
   const blend=ease(-.013,.06,u)
   const pt=short?sideburn(a,t,phase,.5+.5*cos(4*phase)):
    sample(angle,u,depth,(escape*t*t+(.68+.45*arc)*sin(PI*t))*blend,base)
   pt.taper=(.15+.85*blend)*mix(1,.46+.54*ease(.015,.125,u),frontal)
   return pt
  },short ? .5 : crop ? 3.2*frontal : 0)
 }

 if(curls){
  // Neighbouring hairs turn in the same direction around a common axis.
  const side=new Vector3(),rise=new Vector3()
  for(let i=0;i<1280;i++){
   // Reserve shorter curls for the steep run between the temples and
   // sideburns, where the full-length curls otherwise leave the cap bare.
   const temple=i%5===0,sector=i*.618034%1
   const root=temple?(i%2?1:-1)*(.78+1.45*sector):tau*sector
   // Place the main curls in equal-height bands, offset by the golden
   // angle. Undo the ease-out in sample() to avoid piling up at the top.
   const a=root+clump(root),row=random()
   const v=temple ? .008+.32*row**1.5 : .016+.95*(1-Math.sqrt(1-(i+row)/1280))
   const {p,n}=sample(a,v,.91)
   side.set(cos(a),0,-sin(a))
   rise.crossVectors(n,side).normalize()
   const angle=tau*random(),dir=random()<.5?-1:1,radius=(temple ? .85 : 1)*(3.1+4.2*random())
   const stretch=.72+.46*random(),reach=temple?5+3*random():7+4*random()
   for(let k=0;k<3;k++){
    const phase=angle+jitter()*.54,r=radius+jitter()*.97
    // The finer curls share their larger neighbour's turn, but part
    // slightly from its centre instead of lying flat on the same helix.
    const spread=phase+k*2.1
    const center=p.clone().addScaledVector(side,k*2.35*cos(spread)).addScaledVector(rise,k*2.35*sin(spread))
    strand(9,k===0?1.96:k===1?.89:.31,.56+.44*random(),t=>{
     const roll=phase+dir*6.2*t
     const axis=side.clone().multiplyScalar(sin(roll)).addScaledVector(rise,cos(roll)*stretch)
     const point=center.clone().addScaledVector(axis,r*(.79+.21*t)).addScaledVector(n,-10+(reach+3)*t+3*sin(PI*t))
     point.addScaledVector(rise,-5.8*t*ease(.6,.15,v))
     // Tuck the loose ends up over the helix, retaining the longer
     // sideburn in front of the ear and the drop behind it.
     point.y+=11*bump(point.z-1,16)*ease(1690,1670,point.y)
     return {p:point,n:n.clone().addScaledVector(axis,.52).normalize()}
    })
   }
  }
 }
 if(bun){
  // Overlapping loops around an oblique axis form a loose knot at the back.
  for(let i=0;i<570;i++){
   const root=tau*i/570,a=root+clump(root),phase=tau*random(),lift=20+3*jitter()+1.8*sin(a*13)
   strand(16,i%4===0 ? .52 : 3.8,.5+.49*random(),t=>{
    const u=a+1.75*t,v=phase+t*5.9,r=28+lift*cos(v)
    const p=new Vector3(r*sin(u),1763+.89*r*cos(u)+.46*lift*sin(v),-94+.46*r*cos(u)-.89*lift*sin(v))
    const n=new Vector3(cos(v)*sin(u),.89*cos(v)*cos(u)+.46*sin(v),.46*cos(v)*cos(u)-.89*sin(v))
    return {p,n}
   })
  }
 }
 // A second generation of fine, short hairs breaks up the margin. Sample
 // after the main locks so these don't change the layout of an existing cut.
 // Each narrow strip yields one strand bound to the same scalp in Unreal.
 if(bob&&film){
  for(let i=0;i<630;i++){
   const angle=.21+jitter()*.65
   hairlineStrand(angle,6,.18+.27*random(),random(),tau*random())
  }
 }
 const wisps=bob?0:crop?520:curls?140:320
 for(let i=0;i<wisps;i++){
  const a=2.32*((i+random())/wisps-.5),root=a+.51*clump(a)
  const phase=tau*random(),temple=ease(.62,1.08,Math.abs(a))
  const y=hairline(root)+1.5+1.15*sin(33*a)-5.8*random()**1.8
  const run=2.8+4.4*random(),curl=.013*jitter()+.008*sin(21*a)
  const lean=.024*sin(14*a+.8)+.032*sin(a)+.016*jitter()
  strand(4,.047+.064*random(),.72+.27*random(),t=>{
   const angle=root+t*lean+curl*sin(PI*t)
   const h=y+run*t*(1-.65*temple)+.52*sin(PI*t)*sin(phase)
   const n=new Vector3(sin(angle),.22,cos(angle)).normalize()
   const lift=-.055+.36*t+(.46+.21*cos(phase))*sin(PI*t)
   return {p:new Vector3(...skull(angle,h)).addScaledVector(n,lift),n}
  })
 }
 const g=new BufferGeometry()
 if(film){
  // Subdivide the visual mass of each lock into fine individual strands.
  // Derive their centreline, normal and sideways vector from that lock
  // instead of resampling an ellipsoid which would lose curls or a part.
  // Append in the original strip format consumed by the Alembic exporter.
  const guideCount=guides.length
  const fine=Math.round(film.strands*min(4300,guideCount))
  const loose=Math.round(film.flyaways*620)
  const l=new Vector3(),r=new Vector3(),nl=new Vector3(),nr=new Vector3()
  for(let i=0;i<fine+loose;i++){
   const escaped=i>=fine,source=guides[Math.floor(guideCount*random())]
   const {start,steps,width}=source
   const phase=tau*random(),lane=.43*jitter(),splay=jitter()
   const lift=escaped?1.4+(crop?4.5:10.5)*random():.21+.86*random()
   const diameter=.056+.062*random()
   // Smoothly fan out from the root. Width changes in concert with the
   // guide taper, but a flyaway continues out beyond the outer surface.
   strand(steps,diameter,.54+.46*random(),t=>{
    const k=3*start+6*Math.round(t*steps)
    l.fromArray(positions,k);r.fromArray(positions,k+3)
    nl.fromArray(normals,k);nr.fromArray(normals,k+3)
    const p=l.clone().lerp(r,.5+lane),n=nl.add(nr).normalize()
    const side=r.sub(l).normalize()
    const arc=sin(t*PI),wave=sin(phase+5*t)
    const spread=width*(.42*lane+.064*wave)*arc+splay*lift*t*t*.55
    p.addScaledVector(n,-.13*(1-t)+lift*(t*t+.42*arc)+wave*.13*arc)
     .addScaledVector(side,spread)
    return {p,n:n.clone().addScaledVector(side,.19*wave).normalize()}
   },0,escaped)
  }
  const flex=new Float32Array(positions.length/3),uv=new Float32Array(2*flex.length)
  // The cap and both vertices at every root are pinned. Motion is a
  // property of distance along the fibre, even on upswept hair.
  for(let i=0;i<cap;i++){
   uv[2*i]=Math.floor(i/columns)/rows
   uv[2*i+1]=(i%columns)/columns
  }
  uv[2*cap]=1
  for(const {start,steps,reach} of guides){
   for(let i=0;i<=steps;i++){
    const k=start+2*i,t=i/steps
    flex[k]=flex[k+1]=reach*t*t
    uv[2*k]=uv[2*k+2]=t
    uv[2*k+3]=1
   }
  }
  hair.userData.formaFilmFiber=1
  hair.roughness-=.075
  g.setAttribute('_forma_flex',new Float32BufferAttribute(flex,1))
  g.setAttribute('uv',new Float32BufferAttribute(uv,2))
 }
 g.setAttribute('position',new Float32BufferAttribute(positions,3))
 g.setAttribute('normal',new Float32BufferAttribute(normals,3))
 g.setAttribute('color',new Uint8BufferAttribute(colors,3,true))
 g.setIndex(indices)
 mesh('Hair',g,hair)
}
